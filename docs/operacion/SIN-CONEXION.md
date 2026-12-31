# TPV sin conexión

Especificación viva del **TPV sin conexión** (área **operación**, con la capa técnica en `src/plataforma/dispositivo/`, ver `ARQUITECTURA.md` §4 regla 7 y §6). Complementa a `CONTEXT.MD`, `docs/operacion/POS.md`, `docs/operacion/CAJA.md`, `docs/gestion/INVENTARIO.md` y `docs/equipo/ENTORNOS.md`: léelos antes.

**Cómo se usa** (igual que `POS.md` y `CAJA.md`):

- Las decisiones van en la sección 11, con estado 🟡 Pendiente, 🟢 Decidida o ⚪ Pospuesta.
- No se programa ninguna fase hasta que estén 🟢 las decisiones de las que depende.
- Cada fase: plan de archivos → aprobación → código → PR a `staging` → prueba en PRUEBAS. **Se para al final de cada fase** para que el dueño pruebe.
- **Nada de esto va a producción por fases** (SC-D13): el cobro sin conexión se publica solo cuando estén F5 y F6.

Última actualización: 2026-12-30 · Estado: **F0 en `staging` (#121). F1 (app instalable que abre sin red) programada, pendiente de probar en PRUEBAS.** F2–F6 sin empezar.

---

## 1. El problema

Si se cae Internet en el bar, hoy el TPV deja de cobrar: todas las acciones (abrir mesa, añadir, cobrar) son llamadas a Supabase. Si además se recarga la página, ni siquiera abre.

**Objetivo:** que el TPV **siga funcionando cuando se caiga Internet** y que **se sincronice solo** al volver la conexión, sin perder ni duplicar ninguna venta.

- El TPV se usa en **un solo ordenador con Windows**.
- Es una **PWA instalable** desde Edge o Chrome, con **el mismo código que la web**. No hay un segundo programa (de momento, ver §4).
- El modo sin conexión es **solo un respaldo para las caídas**. La web y los demás módulos siguen funcionando con Internet, como ahora.
- **VERI\*FACTU queda fuera** de este trabajo. Se hará más adelante.

## 2. Qué funciona sin conexión y qué no

| Sin conexión **sí** | Sin conexión **no** (botón desactivado con aviso) |
|---|---|
| Venta rápida | Pedidos de socios desde el móvil (aceptarlos) |
| Abrir mesas y puestos de barra | Tickets del club (canjear) |
| Añadir y anular líneas, servir | Membresías |
| Imprimir la cuenta y el justificante | Eventos (sus cuentas y plazos) |
| Cobrar una cuenta entera o por separado | Gastos, «Pagar un gasto», el panel |
| Iniciar la caja (SC-D1) | Cerrar la jornada (§8) |

El aviso dice siempre lo mismo: «Necesita Internet. Vuelve a intentarlo cuando vuelva la conexión».

## 3. Cómo está hoy (comprobado en el código, 2026-12-30)

- **No hay manifest ni service worker.** `public/` solo tiene `catalogo.json` (la copia de respaldo de la carta que se genera al publicar, `POS.md` D11) y las imágenes. Sin red, la app no abre al recargar.
- **El TPV ya guarda una copia de la carta** en `localStorage` (`nucleo/catalogo/catalog.ts`, clave `alameda-catalogo-v1` con el entorno delante) y avisa de que «los cobros no funcionarán».
- **Ya se pueden repetir sin duplicar**, porque reciben `p_client_request_id`:
  - `pos_venta_barra` (por `orders.client_request_id`);
  - `pos_anadir_lineas` y `_socio_pedir_ronda` (por la tabla `pos_solicitudes`);
  - `pos_cobrar_parte` (por `sales.client_request_id`).
- **No reciben id:**
  - `pos_abrir_mesa`: el id de la cuenta lo crea el servidor. Si la mesa ya tiene una cuenta abierta, devuelve esa, así que repetirla no duplica; pero sin conexión el TPV no puede saber el id.
  - `pos_cobrar_cuenta`: si la cuenta ya está pagada, devuelve la misma venta, así que tampoco cobra dos veces; pero no distingue «la cobré yo» de «la cobró otro».
- **La jornada** sale de `_jornada_fecha()` con la hora del servidor. La función ya acepta una hora (`p_at`), pero todos la llaman sin ella: una venta enviada al día siguiente caería en otra jornada.
- **La caja:** los disparadores `sales_exige_caja`, `orders_exige_caja` y `order_items_aceptar_exige_caja` (función `_caja_exigir_abierta`) miran la caja de la jornada **actual**. Una venta atrasada fallaría con `CAJA_NO_ABIERTA` si hoy aún no se ha iniciado la caja.
- **El precio** lo pone la base de datos al recibir la venta, y rechaza los productos agotados (`PRODUCTO_AGOTADO`) o inactivos.
- **El número de venta** (`sales.numero`) es único para todo el bar y lo da la base de datos: sin conexión no se puede saber.
- **El inventario** resta una sola vez por línea al cobrar (disparador `order_items_inventario_al_cobrar`, INV4a) y nunca bloquea el cobro.
- **Las mesas** se actualizan en tiempo real (`plataforma/lib/realtime.ts`). Al volver la red hay que pedir otra vez el estado.
- **La sesión:** Supabase la guarda en `localStorage` con el proyecto en el nombre, así que PRUEBAS y producción ya no se mezclan. Sin red la sesión sigue en el ordenador; el token se renueva al volver la red.
- **PRUEBAS y producción comparten dominio** (GitHub Pages): producción en `/Laalameda/` y PRUEBAS en `/Laalameda-pruebas/`. El service worker se separa solo por la ruta, pero **IndexedDB y Cache Storage son del dominio**: llevarán el entorno en el nombre, como `storageKey()` (`plataforma/lib/entorno.ts`).
- **Imprimir:** todo pasa por `plataforma/lib/imprimir.ts`, salvo dos `window.print()` directos (la hoja de QR del panel y `#/qr`), que F0 pasa al mismo archivo.
- **No había herramienta de pruebas** en el proyecto: Vitest llega con F3 (`npm test`).

## 4. Stack y evolución futura

#### Lo que se usa en esta etapa

| Pieza | Para qué | Versión comprobada |
|---|---|---|
| React, Vite, TypeScript, Supabase | Lo que ya hay | Vite 5.4, React 18.3, TS 5.6 |
| `vite-plugin-pwa` | App instalable que abre sin red (manifest y service worker con Workbox) | 2.0 (admite Vite 3–8; pide Workbox 7.4) |
| Dexie | Datos y cola en IndexedDB, con transacciones, índices y versiones del esquema | 4.4 (no depende de nada) |
| Vitest | Pruebas de las reglas de la cola, sin navegador | 3.2 (admite Vite 5) |

- **La impresión sigue saliendo del navegador**, como ahora (`imprimir.ts`, ticket de 80 mm).
- **Por qué Dexie y no IndexedDB a mano o `idb`:** las tres funcionan, pero Dexie ya trae transacciones entre varias tablas, índices y migraciones del esquema; a mano habría que escribirlo y probarlo.
- Se instala cada pieza en la fase que la usa: `vite-plugin-pwa` en F1, Dexie y Vitest en F3.

#### Decisión (SC-D2, 2026-12-30)

- **Ahora: PWA.** Mismo código que la web, sin instalar nada aparte, y se publica igual que la web.
- **Más adelante: una aplicación de escritorio para Windows solo con el TPV** (Tauri o Electron, por decidir), con un guardado local más seguro (no depende de que el navegador no borre sus datos) e impresión directa en la ticketera, sin el diálogo de imprimir.
- **El resto del software** (panel, informes, club, gastos, inventario) **seguirá necesitando Internet.** No se hará sin conexión.
- **Motivo:** la PWA resuelve las caídas con lo que ya hay y sin un segundo programa que mantener. El escritorio solo compensa si la PWA se queda corta (borrado de datos del navegador, impresión), y pasar a él tiene que costar poco: por eso la capa de §5 existe desde el primer día.

#### Lo que esto exige desde el primer día

- El **guardado local, la cola, la sincronización y la impresión** van detrás de una capa propia (`src/plataforma/dispositivo/`), con interfaces claras (§5).
- **Las pantallas nunca usan directamente** Dexie, IndexedDB, el service worker, Cache Storage ni `window.print`: siempre pasan por esa capa. **`npm run lint` lo vigila** (§5.3).
- **Al pasar a escritorio solo cambia la implementación de la capa.** Las pantallas, las reglas de venta y la base de datos se mantienen.
- **Las reglas de la cola** (orden, reintentos, sin duplicados) no dependen del navegador y tienen sus propias pruebas (Vitest).
- **No se programa ahora nada de Tauri ni Electron.** Solo se deja el camino preparado.

## 5. La capa `plataforma/dispositivo`

### 5.1 Carpetas

```
src/plataforma/dispositivo/
  tipos.ts        las interfaces (abajo); no importa nada
  cola/           reglas de la cola en TypeScript puro: orden, reintentos, dependencias, sin duplicados
                  (con sus pruebas *.test.ts en Vitest; no usa el navegador)
  navegador/      la implementación de hoy: Dexie, service worker, navigator.locks, storage.persist(),
                  window.print. Lo ÚNICO que puede importar dexie, workbox-* y virtual:pwa-register
  index.ts        la puerta: tipos y el dispositivo ya montado
```

`plataforma/app` (el cableado) elige la implementación: hoy `navegador/`; con escritorio, otra carpeta (`escritorio/`) con las mismas interfaces.

### 5.2 Interfaces (borrador del diseño; las definitivas, desde F3, están en `src/plataforma/dispositivo/tipos.ts`)

```ts
/** Una operación del TPV guardada en el ordenador antes de confirmarla en pantalla. */
interface Operacion {
  id: string;                 // uuid creado en el ordenador: el mismo en cada reintento
  tipo: TipoOperacion;        // 'abrir_caja' | 'venta_rapida' | 'abrir_mesa' | 'anadir' | 'anular' | 'servir'
                              // | 'cuenta_impresa' | 'cobrar_cuenta' | 'cobrar_parte'
  datos: unknown;             // lo que necesita la función de la base de datos
  hechaAt: string;            // hora real del ordenador (ISO)
  camareroId: string;         // quién la hizo
  mostrado: unknown;          // nombres y precios que vio el camarero (para revisar diferencias)
  dependeDe?: string[];       // p. ej. cobrar una cuenta abierta sin conexión depende de 'abrir_mesa'
  referenciaLocal?: string;   // «SC-0012» en el justificante (SC-D9)
}

type EstadoOperacion = 'pendiente' | 'enviando' | 'aplicada' | 'por_revisar' | 'rechazada';

interface AlmacenLocal {
  leer<T>(clave: ClaveCopia): Promise<T | null>;      // carta, mesas, cuentas abiertas, caja
  guardar<T>(clave: ClaveCopia, valor: T): Promise<void>;
  persistente(): Promise<boolean>;                    // pide almacenamiento persistente
}

interface ColaOperaciones {
  encolar(op: Operacion): Promise<void>;             // falla si no se puede guardar: la venta NO se da por hecha
  pendientes(): Promise<OperacionGuardada[]>;
  marcar(id: string, estado: EstadoOperacion, resultado?: unknown): Promise<void>;
  exportar(): Promise<Blob>;                         // copia de seguridad (JSON)
  alCambiar(fn: () => void): () => void;
}

interface Conexion {
  estado(): 'en_linea' | 'sin_conexion' | 'comprobando';
  comprobar(): Promise<boolean>;                     // ping corto a Supabase, no navigator.onLine
  alCambiar(fn: () => void): () => void;
}

interface Sincronizador {
  arrancar(enviar: (op: Operacion) => Promise<RespuestaServidor>): void;  // solo sincroniza una pestaña
  reintentar(id?: string): void;
  estado(): { pendientes: number; porRevisar: number; enviando: boolean };
}

interface Impresora {
  ticket(elemento: HTMLElement): void;               // justificante y cuenta (80 mm)
  hoja(): void;                                      // cierre, evento, hoja de QR
}

interface Aplicacion {
  hayVersionNueva(): boolean;
  actualizarCuandoSePueda(): void;                   // nunca a mitad de una venta ni con pendientes
  instalable(): boolean;
  instalar(): Promise<void>;
}
```

**Quién usa qué:**
- **`operacion/tpv`** decide qué función de la base de datos llama cada `tipo` (el «enviar» del sincronizador) y crea las operaciones. Las reglas de venta se quedan en operación.
- **La capa** no sabe nada del bar: guarda, ordena, reintenta, imprime.
- **`nucleo/catalogo`** guarda su copia de la carta por `AlmacenLocal` desde F3 (hoy usa `localStorage`).

### 5.3 Lo que vigila `lint` (desde F0)

En `eslint.config.js`:

- **Importar `dexie`, `workbox-*` o `virtual:pwa-register`** da error en todo `src/` salvo en `src/plataforma/dispositivo/navegador/`.
- **Usar `window.print`, `indexedDB`, `navigator.serviceWorker` o `caches`** da error en `src/areas/**`, `src/panel/**` y `src/nucleo/**`.
- **Desde F1, importar `@/plataforma/lib/imprimir`** también da error fuera de la capa: las pantallas imprimen con `dispositivo().impresora` (`area()` para la hoja `.print-area`, `pagina()` para la página entera).

### 5.4 Qué cambiaría al pasar a escritorio

| Pieza | PWA (hoy) | Escritorio (más adelante) |
|---|---|---|
| Guardado local y cola | Dexie (IndexedDB) | Archivo o SQLite del programa |
| Abrir sin red | Service worker | El programa ya trae el código |
| Una sola pestaña | `navigator.locks` | No hace falta (una ventana) |
| Imprimir | `window.print` con la hoja de 80 mm | Directo a la ticketera, sin diálogo |
| Versiones nuevas | El service worker avisa | El instalador del programa |
| **No cambia** | Pantallas, reglas de venta, `cola/` y sus pruebas, base de datos | |

## 6. La cola de operaciones

1. **Cuándo va por la cola** (SC-D3, cambiada en el plan de F3): con red y sin nada pendiente, el TPV cobra **como siempre** (las funciones de hoy, con el precio de la carta). Va a la cola si no hay red, si hay operaciones por enviar (para no adelantarlas) o si el cobro se corta a mitad (con el mismo id, §7).
2. **Guardar antes de confirmar.** La operación se guarda en IndexedDB (con id, hora real, camarero y lo que se mostró) **antes** de la pantalla verde. Si no se puede guardar, avisa «No se ha podido guardar en este ordenador» y la venta **no** se da por hecha.
3. **En orden.** Se envían en el orden en que se hicieron. Una operación que depende de otra (cobrar una mesa abierta sin conexión) espera a que la otra esté aplicada.
4. **Reintentos** con espera creciente (2 s, 4 s, 8 s… hasta 60 s). **Solo sale de la cola cuando el servidor confirma.**
5. **Mismo id en cada reintento.** Si se corta la red a mitad de un cobro, el reintento usa el mismo id y la base de datos devuelve lo que ya hizo (§7).
6. **Errores:** un error de red o de sesión → se reintenta. Un error de negocio (p. ej. «la mesa ya está cobrada») → la operación queda «por revisar» y **no bloquea** las que no dependen de ella.
7. **Conexión real:** `navigator.onLine` no basta. Se hace un ping corto a Supabase (con tiempo máximo) al arrancar, cada cierto tiempo sin conexión y antes de enviar.
8. **Una sola pestaña sincroniza** (`navigator.locks`). Las demás ven el mismo estado.
9. **Almacenamiento persistente:** se pide al navegador (`navigator.storage.persist()`). Si lo niega, sale un aviso en «Pendientes».
10. **Sesión:** si el token caduca sin red, el camarero sigue trabajando con la sesión guardada. Al volver la red se renueva; si no se puede (contraseña cambiada, sesión cerrada), la cola espera y el TPV pide volver a entrar. **Nunca se guardan contraseñas.**
11. **Quién la hizo** (SC-D8): cada operación lleva el camarero que la hizo; si la envía otro (porque entró otro al volver la red), la base de datos guarda los dos.

## 7. Base de datos (F2)

Solo migraciones nuevas (`…_operacion_tpv_sin_conexion…sql`). **Se añade antes de quitar:** las funciones de hoy siguen igual para el TPV publicado.

- **Tabla `pos_operaciones`:** id (el del ordenador), tipo, camarero que la hizo, quién la envió, hora real, hora de llegada, jornada, estado (`aplicada` o `por_revisar`), avisos, resultado y motivo. **Cualquier operación repetida devuelve el mismo resultado sin hacer nada.**
- **Función de entrada `pos_sincronizar(p_operacion jsonb)`:** solo camarero o admin. Reparte cada operación a la lógica de siempre, pero con **la hora y la jornada del cobro**, y le dice a los disparadores de caja **qué jornada comprobar** (la de la operación, no la de hoy).
- **Abrir mesa con el id del ordenador** y **cobrar cuenta con su id** (versiones nuevas).
- **Precio cobrado sin conexión** (SC-D4): se respeta el que vio el camarero; en `order_items` se guarda también el de la carta y se marca «precio distinto». Igual con «agotado o inactivo al recibirlo». Solo para camareros y admins.
- **Límites a la hora** (SC-D5): se aceptan hasta 72 h atrás y 5 min adelante de la hora del servidor. Fuera de eso se registra con la hora de llegada y se marca «hora sospechosa».
- **Una venta cobrada nunca se pierde:** si no se puede registrar de forma normal, queda en `pos_operaciones` como `por_revisar`, con todos sus datos, para el admin.
- **La venta** guarda su hora real y la de llegada.
- **El inventario** no cambia: resta una vez por línea al poner la venta y nunca bloquea el cobro (INV4a).
- **Pruebas** en el Postgres local con todas las migraciones reales (como INV9).

## 8. Caja

- **Iniciar la caja sin Internet** (SC-D1): se permite. Es la primera operación de la cola, con su hora real; llega antes que las ventas, así que la caja de esa jornada ya existe cuando llegan.
- **No se puede cerrar la jornada desde el TPV con operaciones pendientes:** «Cerrar jornada» se desactiva con «Hay N operaciones por enviar».
- **Si un admin cierra desde otro dispositivo** con operaciones pendientes en el TPV (SC-D6): se deja, y el TPV avisa. Lo que llega después se trata como abajo.
- **Una venta que llega a una jornada ya cerrada** (SC-D7): se registra en su jornada; **el cierre guardado no cambia** (los cierres son inmutables) y aparece en «Por revisar» y en el cierre como «+X € llegaron después del cierre». Si hace falta, el admin cierra otra vez.

## 9. Mesas y conflictos (SC-D10)

**Nunca se cobra ni se borra nada automáticamente para resolver un conflicto.**

- **El TPV abre sin conexión una mesa que en el servidor ya tiene cuenta** (p. ej. la abrió un socio pidiendo desde el móvil): las líneas del TPV se juntan con esa cuenta y la cuenta local pasa a apuntar a la del servidor.
- **El TPV cobra entera sin conexión una cuenta que en el servidor tiene más líneas** (una ronda del socio que el TPV no veía): se cobran **solo las líneas que veía el TPV** (como un cobro por separado), el resto queda abierto y la mesa sale en «Por revisar».
- **La cuenta ya estaba cobrada o cancelada en el servidor:** la operación queda «por revisar» con su importe; no se cobra dos veces.
- **Anular o servir una línea que ya no existe:** «por revisar», sin bloquear lo demás.

## 10. Pantalla

- **Indicador siempre visible** en el TPV: «En línea», «Sin conexión · 3 por enviar», «Sincronizando…» o «1 por revisar».
- **«Pendientes»:** lista de operaciones con su estado y motivo, botón «Reintentar» y «Exportar copia» (archivo JSON para guardar en un USB si algo va mal).
- **Cerrar sesión con operaciones por enviar:** aviso antes («Hay N operaciones sin enviar. Si cierras sesión, se enviarán cuando vuelva a entrar alguien en este ordenador»).
- **Justificante sin conexión:** lleva la referencia local «SC-0012» (SC-D9). El número definitivo se ve después en Ventas.
- **Panel → Ventas → «Por revisar»** (admin): precios distintos, horas sospechosas, ventas después del cierre y conflictos de mesas, con «Revisado».
- **Versión nueva:** «Hay una versión nueva · Actualizar». Solo se aplica cuando no hay una venta a medias ni operaciones por enviar.

## 11. Decisiones

| Id | Decisión | Estado |
|---|---|---|
| SC-D1 | Se puede iniciar la caja sin Internet; va la primera en la cola | 🟢 2026-12-30 |
| SC-D2 | PWA ahora; escritorio (Tauri o Electron) más adelante solo para el TPV; el resto siempre con Internet (§4) | 🟢 2026-12-30 |
| SC-D3 | Con red y sin pendientes, el TPV cobra como siempre; la cola, sin red, con pendientes o si el cobro se corta a mitad (cambiada en el plan de F3; antes «todo por la cola, también con red») | 🟢 2026-12-30 |
| SC-D4 | Se respeta el precio cobrado sin conexión (y el producto agotado o inactivo), marcado para revisar | 🟢 2026-12-30 |
| SC-D5 | Hora del ordenador aceptada entre 72 h atrás y 5 min adelante; fuera, hora de llegada y «hora sospechosa» | 🟢 2026-12-30 |
| SC-D6 | Si el admin cierra desde otro dispositivo con pendientes en el TPV, se deja con aviso | 🟢 2026-12-30 |
| SC-D7 | Venta que llega a una jornada cerrada: se registra en su jornada, el cierre no cambia, «Por revisar» y «+X € después del cierre» | 🟢 2026-12-30 |
| SC-D8 | La venta queda a nombre de quien la hizo; se guarda también quién la envió | 🟢 2026-12-30 |
| SC-D9 | Referencia local del justificante: «SC-0012» (correlativo del ordenador) | 🟢 2026-12-30 |
| SC-D10 | Conflictos de mesas según §9: juntar con la cuenta del servidor; cobrar solo lo que veía el TPV; nunca cobrar ni borrar solo | 🟢 2026-12-30 |
| SC-D11 | Pruebas de la cola con Vitest y `npm test` en la comprobación de GitHub, desde F3 | 🟢 2026-12-30 |
| SC-D12 | `lint` vigila la capa en todas las pantallas (`areas`, `panel` y `nucleo`), no solo el TPV | 🟢 2026-12-30 |
| SC-D13 | Todo solo a `staging` hasta F6, incluida F1 | 🟢 2026-12-30 |
| SC-D14 | Escritorio: Tauri o Electron | ⚪ Pospuesta |
| SC-D15 | Las operaciones ya aplicadas sin avisos se guardan 30 días en el ordenador y después se borran solas; las pendientes, por revisar y rechazadas no se borran nunca | 🟢 2026-12-30 |
| SC-D16 | Cobro con tarjeta sin conexión: depende de si el datáfono funciona sin Internet | 🟡 Pendiente (comprobar en el bar) |

## 12. Riesgos

- **El datáfono.** Si también necesita Internet, sin conexión solo se podrá cobrar en efectivo (SC-D16).
- **Borrado de los datos del navegador** (limpieza de Edge, «borrar historial»): se perdería lo pendiente. Mitigación: almacenamiento persistente, «Exportar copia» y la guía del camarero. Es la razón principal para pasar a escritorio algún día.
- **La sesión no se puede renovar** al volver la red: la cola espera hasta que alguien vuelva a entrar.
- **Hora del ordenador mal puesta:** límites de SC-D5 y marca «hora sospechosa».
- **Precio o carta cambiados durante el corte:** se respeta lo cobrado y se marca (SC-D4).
- **Dos pestañas o dos ventanas** del TPV: solo una sincroniza (`navigator.locks`).
- **Una versión nueva a mitad de servicio:** solo se aplica sin venta a medias ni pendientes.
- **PRUEBAS y producción en el mismo dominio:** IndexedDB y cachés con el entorno en el nombre; el service worker, separado por la ruta.

## 13. Casos de prueba

**Pruebas mínimas (del encargo):**
1. Cortar la red **antes, durante y después** de cobrar: siempre queda **una sola venta**.
2. Cerrar la app y **reiniciar el ordenador** con ventas pendientes: siguen ahí y se envían.
3. Vender a las **23:00 sin red** y sincronizar **al día siguiente**: hora, jornada, precio y caja correctos.
4. **Cambiar un precio o agotar un producto** durante el corte.
5. **Abrir una mesa, añadir, cobrar una parte y luego el resto**, todo sin red.
6. Una operación **rechazada no bloquea** las ventas que no dependen de ella.
7. **Repetir toda la cola dos veces:** no se duplica nada, tampoco el inventario.

**Además:**
- Iniciar la caja sin red y vender: al volver la red, la caja y las ventas caen en la misma jornada.
- Venta que llega a una jornada ya cerrada desde otro dispositivo: sale en «Por revisar» y en el cierre.
- Socio que pide desde el móvil en una mesa que el TPV abrió o cobró sin red (§9).
- Dos pestañas abiertas: una sola sincroniza y no hay duplicados.
- Recargar sin red: abre el TPV con la carta guardada.
- Versión nueva publicada con ventas pendientes: no recarga ni borra nada.
- PRUEBAS y producción en el mismo navegador: no se ven las colas la una a la otra.
- Hora del ordenador adelantada un día: «hora sospechosa».
- `npm run lint` falla si una pantalla usa `window.print` o importa `dexie`.

## 14. Fases

| Fase | Qué | Archivos principales |
|---|---|---|
| **F0** ✅ | Este documento; reglas de `lint` de la capa; los dos `window.print()` directos pasan a `imprimir.ts` | `docs/operacion/SIN-CONEXION.md`, `ARQUITECTURA.md`, `eslint.config.js`, `plataforma/lib/imprimir.ts` |
| **F1** ✅ | App instalable que abre sin red (todavía no cobra sin conexión): manifest, iconos, service worker con todo el código (también lo de carga diferida), cachés por entorno, versión nueva sin recargar a mitad de venta; `Impresora` y `Aplicacion` | `vite.config.ts`, `plataforma/dispositivo/{tipos,index}.ts`, `dispositivo/navegador/{aplicacion,impresora}.ts`, `plataforma/app` |
| **F2** ✅ | Base de datos preparada para operaciones atrasadas (§7) | `supabase/migrations/20261231180000_operacion_tpv_sin_conexion.sql` |
| **F3** ✅ | Cola local y venta rápida sin conexión; iniciar caja sin red; justificante «SC-»; indicador y «Pendientes» | `dispositivo/cola/reglas.ts` (+ pruebas), `dispositivo/navegador/{cola,conexion}.ts`, `plataforma/lib/sincronizar.ts`, `operacion/tpv/{ventaSinConexion,IndicadorConexion}`, `operacion/caja/{cajaSinConexion,jornadaLocal}.ts`, `package.json` (Dexie, Vitest) |
| **F4** ✅ | Mesas y puestos de barra sin conexión; botones que necesitan Internet desactivados | `operacion/mesas/sinConexion/{proyeccion,acciones,cargar}.ts` (+ pruebas), `operacion/mesas/{MesasPanel,components/CuentaView,components/AddLinesModal}`, `dispositivo/navegador/{baseDatos,copias}.ts`, `supabase/migrations/20261231200000_operacion_tpv_sin_conexion_partes.sql` |
| **F5** 🟡 | Caja (no cerrar con pendientes, aviso de otro TPV, lo que llega después del cierre), «Por revisar» en el panel, «Actualizar» espera con pendientes; logo del bar como icono | `supabase/migrations/20261231210000_operacion_tpv_sin_conexion_revision.sql`, `operacion/caja/{cierre.ts,CierreJornada.tsx}`, `gestion/informes/{porRevisar.ts,admin/PorRevisarView.tsx,admin/VentasSection.tsx,admin/CierresView.tsx}`, `dispositivo/cola/reglas.ts`, `dispositivo/navegador/{cola,index}.ts`, `plataforma/lib/sincronizar.ts`, `public/iconos/`, `public/favicon.ico` |
| F6 | Prueba completa en PRUEBAS y guía corta para el camarero | Guía del camarero, este documento |

**No se publica en producción cobrar sin conexión hasta terminar F5 y F6** (SC-D13).

### F1 hecha (2026-12-30)

- **App instalable** «TPV La Alameda» (en PRUEBAS, «[PRUEBAS] TPV La Alameda»; en local, «[LOCAL]…») con `vite-plugin-pwa` 2.0 y `workbox-window`. Se abre en `#/pos`, en su propia ventana. Icono **provisional** «LA» en marfil sobre vino (`public/iconos/`), hasta tener el logo del bar (cambiado en F5). El favicon deja de pedir `/vite.svg` (no existía).
- **Solo para el ordenador del TPV:** el service worker y el manifest los pone la capa al abrir `#/pos` (`App.tsx` → `dispositivo().aplicacion.arrancar(path === '/pos')`); en el resto de páginas, solo si ese navegador ya tenía la app. El manifest no va en `index.html` (plugin `manifestSoloEnTpv` en `vite.config.ts`), así Chrome no ofrece instalarla a los clientes.
- **Lo que se guarda:** todo el código (75 archivos, también las páginas de carga diferida), los iconos y el manifest. **No** las fotos de `public/images`. `catalogo.json`: primero la red y, sin red, la última guardada. Google Fonts, al primer uso (el diseño cambiará más adelante; por ahora se guardan). Cachés con el entorno en el nombre (`alameda-pruebas-…`).
- **Versión nueva:** se descarga sola y se comprueba cada 30 min; sale «Hay una versión nueva · Actualizar» (`plataforma/ui/AvisoVersion.tsx`). **Nunca recarga sola**, y el botón espera mientras hay algo a medias: un carrito de venta rápida o cualquier ventana abierta (`useOcupada`, también desde `useScrollLock`).
- **Sin red y con el token caducado:** `AuthProvider` usa la sesión guardada (`sesionSinConexion()` en `plataforma/lib/supabase.ts`, solo si el error es de red) y el último rol conocido de ese usuario (`alameda-rol-v1` con el entorno delante: id y si es admin o camarero). No da permisos: la base de datos lo comprueba todo. Al volver la red, Supabase renueva la sesión sola.
- **TPV:** aviso «Sin conexión a Internet. Puedes ver la carta, pero abrir mesas y cobrar no funcionará hasta que vuelva» (cobrar sin red llega en F3 y F4).
- **Impresión** por la capa (`dispositivo().impresora`): justificante, cuenta, cierre (TPV y panel), hoja del evento y hojas de QR. Imprimen igual que antes.
- **Comprobado:** `typecheck`, `lint` y `build`; con la build servida en local y Chrome: el TPV registra el service worker, se guarda el código, y **con el servidor apagado la app abre** (también una página de carga diferida).

### F2 hecha (2026-12-30)

Migración `20261231180000_operacion_tpv_sin_conexion.sql`. **El TPV de hoy no cambia** (sigue llamando a las funciones de siempre); la usa la cola a partir de F3.

- **Hora y jornada del cobro.** Nueva `_pos_ahora()`: devuelve la hora real de la operación mientras se sincroniza y `now()` el resto del tiempo. La usan `_jornada_fecha()` y, por defecto, `sales.cobrado_at`, `orders.created_at`, `order_items.created_at`, `pos_events.at` y `caja_aperturas.abierta_at`. Así la venta, su caja y el movimiento de inventario quedan con la hora y la jornada del cobro, sin tocar cada función.
- **Caja.** Fuera de la sincronización, sin caja se sigue bloqueando (`CAJA_NO_ABIERTA`). Al sincronizar, una venta de una jornada sin caja **se registra igual** con el aviso `sin_caja` (el dinero ya se cobró).
- **Entrada única: `pos_sincronizar(p_operacion)`**, solo camarero o admin. Recibe `{id, tipo, hecha_at, hecha_por, datos, mostrado}`; `hecha_por` tiene que ser personal (la venta queda a su nombre y se guarda también quién la envió, SC-D8). Una operación por llamada.

  | Tipo | `datos` |
  |---|---|
  | `abrir_caja` | `efectivo_centimos`, `desglose`, `notas` (por defecto «Iniciada sin conexión»). Si ya había caja, se queda la que había (aviso `caja_ya_iniciada`) |
  | `venta_rapida` | `order_id` (del ordenador), `metodo`, `items` |
  | `abrir_cuenta` | `order_id` (del ordenador), `mesa_id`. Si la mesa ya tiene cuenta en el servidor, el id local pasa a apuntar a ella (`pos_cuentas_alias`, aviso `mesa_ya_abierta`) |
  | `anadir` | `order_id`, `items` |
  | `anular` | `item_id`, `motivo` |
  | `servir` | `item_ids` |
  | `cuenta_impresa` | `order_id` |
  | `cobrar` | `order_id`, `item_ids`, `metodo`, `entera`. Cobra **solo esas líneas**; si era «entera» y quedan otras (las que el TPV no veía), avisa `quedan_lineas_sin_cobrar` y la cuenta sigue abierta |

  Cada línea de `items` lleva su `id` (del ordenador), `product_id` o `promo_id`, `cantidad`, `precio_centimos` (el que vio el camarero), `refresco_id` y `notas`.
- **Sin duplicados.** Una operación con un id ya recibido devuelve el resultado guardado (`repetida: true`) y no hace nada. Las cuentas y las líneas llevan el id del ordenador, así que tampoco se duplican aunque llegaran por otro camino. Unas líneas ya cobradas no se cobran otra vez (`CUENTA_YA_COBRADA`).
- **Precio y agotados** (SC-D4): se cobra el precio que vio el camarero. Si no coincide con la carta, la línea guarda también `precio_carta_centimos` (aviso `precio_distinto`); un producto agotado o inactivo se registra igual (aviso `producto_no_disponible`). Las promos del club no se aceptan sin conexión (necesitan comprobar el ticket): `PROMO_CLUB_SIN_CONEXION`.
- **Hora** (SC-D5): de 72 h atrás a 5 min adelante. Fuera de eso se usa la hora de llegada, con el aviso `hora_sospechosa`.
- **Jornada ya cerrada** (SC-D7): se registra en su jornada con el aviso `despues_del_cierre`; el cierre guardado no cambia.
- **Nada se pierde.** Si una operación no se puede aplicar, no queda nada a medias y la operación se guarda en `pos_operaciones` como `por_revisar`, con su motivo y todos sus datos; la siguiente se aplica con normalidad. Los errores de permisos o de la propia base de datos (caída, bloqueo) no se guardan: la cola los reintenta.
- **Para el admin:** `admin_pos_operaciones(p_solo_revisar, p_desde)` (las que tienen avisos o están por revisar, con el nombre de quién la hizo y quién la envió) y `admin_pos_operacion_revisada(p_id, p_nota)`. La pantalla llega en F5.
- **Inventario:** sin cambios; resta una vez por línea, con la hora del cobro, y nunca bloquea (INV4a).
- **Comprobado** en el Postgres local con **todas las migraciones reales**: 63 comprobaciones (la venta de ayer enviada hoy con su hora, jornada, caja e inventario; repetir toda la cola dos veces sin duplicar nada; mesa entera sin red con cobro en dos partes; precio cambiado y agotado; una rechazada no bloquea la siguiente; mesa abierta antes en el servidor; jornada cerrada; jornada sin caja; horas fuera de límite; permisos; y el TPV de siempre igual que antes). Las de INV9 siguen pasando.

### F3 hecha (2026-12-30)

- **Cola en el ordenador** (`dispositivo/navegador/cola.ts`, Dexie): base de datos `alameda-tpv` con el entorno en el nombre (`alameda-pruebas-tpv` en PRUEBAS). Cada operación se guarda **antes** de la pantalla verde, con su id, hora real, camarero, lo que se vio (nombres y precios) y una referencia «SC-0001» correlativa de ese ordenador. Si no se puede guardar, sale un error y la venta **no** se da por hecha.
- **Envío** en orden, una operación por llamada a `pos_sincronizar` (`plataforma/lib/sincronizar.ts`, con 20 s de tiempo máximo). Solo sale de la cola cuando el servidor responde. Fallo de red, de sesión o del servidor: se reintenta (2 s, 4 s… hasta 1 min) sin adelantar a las demás. «Por revisar» no bloquea lo siguiente. Mal formada (`OPERACION_INVALIDA`): queda «rechazada» en el ordenador para exportarla.
- **Reglas sin navegador** en `dispositivo/cola/reglas.ts` (orden, reintentos, qué error se reintenta, limpieza a los 30 días, recuento), con 12 pruebas en Vitest (`npm test`, también en la comprobación de GitHub).
- **Una sola pestaña envía** (`navigator.locks`); las demás ven el mismo estado (Dexie `liveQuery`). Al cerrar la que enviaba, otra toma el relevo. En una pestaña en segundo plano Chrome espacia los temporizadores, así que envía algo más despacio.
- **Conexión real:** el TPV está «en línea» si el ordenador tiene red **y** Supabase responde (`/auth/v1/health`, cada 30 s; sin respuesta, cada 10 s).
- **Almacenamiento persistente:** se pide al abrir el TPV; si el navegador no lo garantiza, «Pendientes» lo avisa.
- **Venta rápida** (`operacion/tpv/ventaSinConexion.ts` y `PosPage`): con red y nada pendiente, como siempre. Sin red, con pendientes o si el cobro se corta a mitad, a la cola, con el precio que se vio. La pantalla verde y el justificante enseñan «Ref. SC-0012 · sin conexión». Las promos del club no se pueden añadir sin red (necesitan el ticket).
- **Corte a mitad del cobro:** la cola usa el mismo id que el cobro con red. Migración `20261231190000_operacion_tpv_sin_conexion_venta.sql`: si aquel cobro sí llegó, el servidor lo reconoce (`repetida`) y no crea otra venta.
- **Caja sin red** (SC-D1, adelantado de F5): con red se guarda el estado de la caja y la hora de cierre en el ordenador. Sin red, si la caja de la jornada ya estaba iniciada se vende sin preguntar; si no, «Iniciar caja» la guarda en la cola (`abrir_caja`), y llega al servidor antes que las ventas. La jornada se calcula igual que `_jornada_fecha()` (`operacion/caja/jornadaLocal.ts`, con 5 pruebas).
- **Indicador** en la cabecera del TPV: «En línea», «Sin conexión · 3 por enviar», «Sincronizando…», «2 por enviar» o «1 por revisar». Al tocarlo, **«Pendientes»**: las operaciones del ordenador con su estado, avisos y motivo, «Reintentar ahora», «Exportar copia» (JSON) y «Entendido».
- **Cerrar sesión** («Mi perfil») con operaciones por enviar: pide confirmación.
- **Todavía no:** mesas, puestos de barra y eventos sin red (F4); no cerrar la jornada con pendientes y «Por revisar» en el panel (F5).
- **Comprobado:** `typecheck`, `lint`, `build` y `npm test` (17 pruebas). La cola, en Chrome con un servidor falso, tres veces seguidas: sin red guarda y da «SC-»; el mismo id no se duplica; al recargar la app siguen ahí; al volver la red llegan en orden; una «por revisar» no bloquea; corte después de llegar sin duplicar; solo envía una pestaña y, al cerrarla, envía la otra; exportar. La migración nueva, en el Postgres local con todas las migraciones (65 comprobaciones de F2 y F3).

### F4 hecha (2026-12-30)

- **Copia de mesas y cuentas** en el ordenador (`dispositivo/navegador/copias.ts`, tabla `copias` nueva en la misma base `alameda-tpv`, versión 2 de Dexie). Cada vez que el TPV lee las mesas y las cuentas abiertas con red, guarda una copia. Las ventas que quedaron pendientes de F3 se conservan al pasar de versión.
- **Lo que se ve sin red** (`operacion/mesas/sinConexion/cargar.ts` y `proyeccion.ts`): la última copia más las operaciones de la cola que todavía no están en ella (abrir, añadir, servir, anular, cuenta entregada y cobrar, entera o por partes). Arriba de las mesas: «Sin conexión · datos de las 21:42». Con red también se suman las pendientes, así que lo hecho sin red no «desaparece» mientras se envía. Las reglas no dependen del navegador: 7 pruebas en Vitest.
- **Las acciones de la cuenta** (`operacion/mesas/sinConexion/acciones.ts`): con red y nada pendiente, las funciones de siempre. Sin red o con pendientes, a la cola en orden, con ids del ordenador para la cuenta, las líneas y las partes cobradas, y con el nombre y el precio que vio el camarero. Si la red se corta a mitad, la cola usa el mismo id y el servidor no duplica.
- **Cobrar por separado unidades sueltas sin red** (pregunta 1 del plan): migración `20261231200000_operacion_tpv_sin_conexion_partes.sql`. `cobrar` acepta `partes` (línea, cantidad y el id de la línea nueva), parte la línea igual que `pos_cobrar_parte` y, repetida, no cobra dos veces. `anadir` reconoce también unas líneas que sí llegaron con red antes del corte (`pos_solicitudes`).
- **Necesitan Internet**, desactivados con aviso: aceptar o rechazar rondas de socios (se ven, pero no se aceptan), la parte del socio, cambiar de mesa, cancelar la cuenta, las promos del club y la pestaña Eventos («Eventos necesita Internet»). La cuenta de un evento siempre va por el camino con red.
- **Sin red solo se ven los cambios de este ordenador** (pregunta 3): el tiempo real vuelve con la red.
- **Todavía no:** no cerrar la jornada con pendientes, conflictos y «Por revisar» en el panel (F5).
- **Comprobado:** `typecheck`, `lint`, `build` y `npm test` (24 pruebas). En el Postgres local con todas las migraciones, 77 comprobaciones (F2, F3 y F4): cobrar 2 de 3 cañas y luego la otra sin red da dos ventas, la línea nueva conserva el id del ordenador, el inventario resta una vez y repetir la cola no añade nada. En Chrome: la copia sigue después de recargar, y una base de F3 con una venta pendiente pasa a la de F4 sin perderla.

### F5 hecha (2026-12-31)

- **No se cierra la jornada con operaciones pendientes en este ordenador:** «Cerrar jornada» (TPV y panel) se bloquea con «Hay N operaciones por enviar… cierra después».
- **El TPV informa al servidor** de lo que tiene por enviar (`pos_informar_pendientes`, tabla `pos_dispositivos`): con un id fijo del ordenador, cada vez que algo cambia y, si no, cada 2 min mientras tiene red. Solo informa; no bloquea nada.
- **Cerrar desde otro dispositivo** (SC-D6) se deja, con aviso: «El TPV tenía 3 operaciones por enviar (desde la jornada…) la última vez que se conectó, a las 21:40», o «El TPV no se conecta desde las 21:40» si lleva más de 10 min sin hablar con el servidor (en las últimas 24 h). `pos_pendientes_tpv` lo puede leer cualquiera del personal.
- **Lo que llega después del cierre** (SC-D7): el cierre guardado no cambia. En Panel → Ventas → Cierres, la jornada sale con «+12,50 € llegaron después del cierre (2 ventas sin conexión). Vuelve a cerrar la jornada para actualizarlo» (`admin_pos_despues_cierre`, solo admin). Al volver a cerrar (versión nueva) el aviso desaparece. La ventana de cierre ya avisaba de los cambios después del cierre (`pos_estado_jornada`). En el TPV, «Pendientes» enseña el aviso «Llegó después del cierre de la jornada» en la operación.
- **Panel → Ventas → «Por revisar»** (pestaña nueva, con el número de las que faltan): lo que llegó sin conexión con algún aviso o que no se pudo registrar, en lenguaje claro (los mismos textos que «Pendientes», `operacion/tpv/avisosSinConexion.ts`), con el importe, quién la hizo y quién la envió, la hora real, la usada y la de llegada, y «Revisado» con nota opcional. «Ver también las revisadas». Lo que entró sin problemas no sale.
- **«Actualizar» espera** también si hay operaciones por enviar: «Hay una versión nueva. Se podrá actualizar cuando se envíe lo pendiente».
- **Logo del bar** como icono de la app instalable (192, 512, «maskable» sobre fondo crema y el de Apple, sacados del PNG del dueño) y su `favicon.ico` como icono de la pestaña. Se quita el SVG provisional.
- **Comprobado:** `typecheck`, `lint`, `build` y `npm test` (26 pruebas; 2 nuevas de cuándo se informa). En el Postgres local con todas las migraciones, 86 comprobaciones (F2 a F5): la venta tardía sale en «después del cierre» con su importe, al volver a cerrar (versión 2) ya no sale, el camarero no lo ve, el TPV informa y se ve al cerrar, un socio no puede informar. En Chrome con el servidor falso: la cola informa con siempre el mismo id y termina en 0 pendientes.

## 15. Pospuesto

- **Aplicación de escritorio** (Tauri o Electron, SC-D14), con guardado local más seguro e impresión directa en la ticketera.
- **VERI\*FACTU.**
- **El resto del software sin conexión** (panel, informes, club, gastos, inventario, eventos): no se hará.
- **Pedidos de socios sin conexión:** el móvil del socio necesita Internet siempre.

---

## Historial

- **2026-12-30** — **F0.** Encargo del dueño (TPV sin conexión y el stack con capa propia) revisado contra el código (§3): confirmado que no hay service worker, qué funciones ya reciben id, la jornada y la caja con la hora del servidor, el precio y los agotados, y que PRUEBAS y producción comparten dominio (con IndexedDB y cachés del dominio). Plan de F0–F6 y decisiones SC-D1 a SC-D13 aprobados con las recomendaciones. Documento creado; reglas de `lint` de la capa (§5.3) en `eslint.config.js`; los dos `window.print()` directos pasan a `imprimirPagina()` de `plataforma/lib/imprimir.ts`. Rama `tpv-sin-conexion`, PR a `staging`.
- **2026-12-30** — F0 mezclada (#121). Plan de F1 aprobado con las recomendaciones (icono provisional, service worker solo desde el TPV, «Actualizar» siempre con botón, sesión guardada sin red; Google Fonts guardadas por ahora porque el diseño cambiará). **F1 programada** en `tpv-sin-conexion-f1` (§14, «F1 hecha»). Pendiente de probar en PRUEBAS.
- **2026-12-30** — F1 mezclada (#122). Plan de F2 aprobado con las recomendaciones (venta de una jornada sin caja: se registra con aviso; caja ya iniciada: se queda la que había; una operación por llamada; `pos_operaciones` se guarda siempre). **F2 programada** en `tpv-sin-conexion-f2` (§14, «F2 hecha»).
- **2026-12-30** — F2 mezclada (#123). Plan de F3 aprobado con las recomendaciones: iniciar la caja sin red ya en F3; efectivo, tarjeta y otro sin red; SC-D15 (30 días); «SC-» correlativo del ordenador; una lista «Pendientes» sencilla ya en F3. SC-D3 cambia: con red y sin pendientes se cobra como siempre. **F3 programada** en `tpv-sin-conexion-f3` (§14, «F3 hecha»).
- **2026-12-30** — F3 mezclada (#124) y probada por el dueño en PRUEBAS. Plan de F4 aprobado con las recomendaciones: cobrar por separado unidades sueltas sin red (con una migración pequeña); las rondas de socios se ven pero no se aceptan sin red; sin red solo se ven los cambios de este ordenador; la pestaña Eventos, desactivada sin red. **F4 programada** en `tpv-sin-conexion-f4` (§14, «F4 hecha»).
- **2026-12-31** — F4 mezclada (#125). Plan de F5 aprobado con las recomendaciones: el TPV informa al servidor de sus pendientes; cerrar desde el panel con el TPV con pendientes se avisa y se deja; «Por revisar» solo enseña lo que tiene aviso o no se pudo registrar; el logo nuevo va en este PR, solo a `staging` (el `favicon.ico` irá a producción con todo lo demás). **F5 programada** en `tpv-sin-conexion-f5` (§14, «F5 hecha»).
