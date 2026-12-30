# Arquitectura del código

Este documento define **cómo se organiza el código** de La Alameda, que ya no es solo una web: es un sistema de hostelería completo (web, club de clientes, TPV, caja, eventos, rentabilidad y, más adelante, inventario, gastos y comandas de cocina). Complementa a `CONTEXT.MD`, `ENTORNOS.md` y a los documentos de cada fase.

**Cómo se usa este documento** (igual que `POS.md` y `ENTORNOS.md`):

- Las decisiones van en el **«Registro de decisiones»**, cada una con su estado: 🟡 Pendiente, 🟢 Decidida o ⚪ Pospuesta.
- La reorganización se hace por fases (sección 8). Antes de cada fase se propone el plan de archivos y se espera aprobación.
- **Toda fase nueva** (inventario, gastos, comandas…) empieza mirando la sección 6, «Dónde va cada cosa».

Última actualización: 2026-12-02 · Estado: **reorganización terminada y en producción (A0–A5).** A0–A3e publicadas con el PR #53 y A4–A5 con el PR #62 (2026-11-30). Desde entonces, las fases nuevas ya nacen en su carpeta (Caja C1 en `areas/operacion/caja`, Informes en `areas/gestion/informes`) y `npm run lint` vigila las reglas de la sección 4.

---

## 1. Diagnóstico: cómo está hoy

Revisión de `staging` (2026-11-30): 119 archivos y unas 23.500 líneas en `src/`, organizadas **por tipo de archivo** (`components/`, `lib/`, `pages/`, `auth/`, `data/`).

| Problema | Ejemplo |
|---|---|
| **Cada módulo está repartido en 3 o 4 carpetas** | Eventos está en `lib/eventos.ts`, `components/admin/EventosSection.tsx`, `components/admin/eventos/*` y `components/pos/EventosPanel.tsx` |
| **`src/lib/` mezcla base técnica y negocio** (33 archivos) | `supabase.ts`, `router.ts` y `csv.ts` conviven con `pos.ts`, `tickets.ts` y `rentabilidad.ts` |
| **Piezas comunes guardadas dentro de un módulo** | `components/club/Modal.tsx` y `club/FormControls.tsx` se usan en unos 50 archivos (panel, TPV y páginas); `formatEuros` vive en `lib/pos.ts` y lo usan 21 archivos |
| **Datos compartidos atrapados en un módulo** | Los ingredientes y las recetas están en Rentabilidad, pero Inventario los va a necesitar |
| **Archivos demasiado grandes** | `PromosSection.tsx` (1.129 líneas), `MesasPanel.tsx` (1.116), `CartaSection.tsx` (824) |
| **Todo se descarga a la vez** | No hay carga diferida (`lazy`): el móvil del cliente descarga también el TPV y el panel (un solo archivo de 880 kB; resuelto en A1b) |

**Lo que ya está bien y se mantiene:**

- El alias `@/` (`@/foo` = `src/foo`) está configurado y se usa en todo el código, sin `../../`. Mover archivos es sobre todo cambiar rutas de import.
- La base de datos está ordenada con migraciones (`supabase/migrations/`) y el flujo de `ENTORNOS.md`.
- La lógica importante está en la base de datos (RPC, RLS, triggers), no en el navegador.
- Las «Comprobaciones» (`ci.yml`) ya pasan `typecheck`, `lint` y `build`: cualquier import roto al mover archivos hace fallar el PR.

**Rutas fijas fuera de `src/`** (hay que actualizarlas si se mueven): `index.html` carga `/src/plataforma/app/main.tsx` y `vite.config.ts` importa `./src/plataforma/lib/entornoReglas` (actualizadas en A1).

---

## 2. La idea: dos niveles, áreas y módulos

El código se organiza como el negocio, **igual que ya se organizan los documentos**:

- **Área:** una parte grande del sistema, definida por **quién la usa y cuándo** (web, club, operación, gestión).
- **Módulo:** una funcionalidad concreta dentro de un área (TPV, caja, inventario, anuncio…).

Así una fase grande (Inventario, Comandas) es un módulo nuevo con su carpeta y su documento, y un cambio pequeño (un navbar, un anuncio) cae dentro del módulo que corresponda sin crear estructura nueva.

---

## 3. Las áreas

| Área | Quién la usa | Módulos (✅ existe · 🔜 previsto) |
|---|---|---|
| **web** | Cualquier visitante | ✅ portada, navbar, footer, anuncio, carta pública, reservas, QR · lo pequeño de la web |
| **club** | El cliente con cuenta | ✅ cuenta (login, perfil, privacidad), tickets, café gratis, socios (lista del panel) |
| **operación** (el POS) | El personal durante el servicio | ✅ TPV, mesas y barra, pedidos desde la mesa, caja (cierre), eventos · 🔜 caja (apertura y arqueo), **comandas de cocina** |
| **gestión** | El dueño o el admin, fuera del servicio | ✅ ventas e informes, rentabilidad · 🟡 **gastos** (G1 y G1b en PRUEBAS) · 🟡 **inventario** (INV1–INV7 en PRUEBAS, `docs/gestion/INVENTARIO.md`) · 🔜 compras |
| **catálogo** (núcleo) | Todas las áreas | ✅ productos, categorías, promos, ingredientes y recetas, ajustes de la jornada: **datos y cálculos, sin pantallas del panel** (A-D11) |
| **plataforma** | Base técnica | ✅ arranque, router, Supabase, **sesión** (quién ha iniciado sesión y su rol), entornos, formatos, piezas de interfaz comunes |

**Por qué el catálogo es núcleo y no un área más:** los productos los usan la web (carta), el TPV (vender), las comandas (cocina) y la rentabilidad (márgenes). Los ingredientes y las recetas los usan rentabilidad (coste) e inventario (existencias). Si estuvieran dentro de un área, las demás dependerían de ella y se formaría una maraña.

**Por qué las pantallas de editar la carta no están en el núcleo** (A-D11): la pestaña Carta muestra el margen y la receta de cada producto, y Promos su rentabilidad. Son «el admin administrando» (gestión) y usan Rentabilidad; si estuvieran en el núcleo, el núcleo dependería de gestión. Por eso el núcleo guarda los datos y los cálculos, y las pantallas del panel (Carta, Promos, Ingredientes, Recetas) van a `gestion`.

**Por qué la sesión es plataforma y no club** (A-D8): la usan todas las áreas. El navbar de la web muestra si hay sesión, el TPV y el panel comprueban el rol, y el club la usa para el perfil. Lo que sí es del club son sus pantallas (login, registro, perfil, privacidad).

---

## 4. Reglas de dependencia

```
   web        gestión ──► operación
     \           │           /
      \          ▼          /
       └──────► club ◄─────┘
                 │
                 ▼
             catálogo  ◄── (todas las áreas)
                 │
                 ▼
            plataforma   (todos la usan; ella no usa a nadie)
```

El club queda por debajo de las otras tres áreas (A-D13): web, operación y gestión pueden usar su puerta; el club nunca importa de ellas (salvo el marco de la web, regla 5).

1. **Las flechas no se invierten nunca.** Lo que sí está permitido:
   - **web → club:** la portada usa la puerta del club para lo que se hace con cuenta (las promos con ticket, el «Mi cuenta» del navbar).
   - **operación → club:** el TPV canjea tickets (buscar, escanear, canjear) y el cierre y los eventos saben quién es quién (`AdminUser`) (A-D13).
   - **gestión → operación y club:** gestión lee lo que generan y reutiliza sus piezas de solo lectura (el justificante, el origen de una venta, los métodos de pago, los estados de un evento, las estadísticas de los tickets).
   - **todos → catálogo y plataforma.**

   Lo que nunca: operación no importa nada de gestión; la web no importa nada de operación ni de gestión; el club no importa nada de operación ni de gestión; nadie importa de la web salvo su marco (regla 5); y plataforma no importa nada de nadie (salvo `plataforma/app`, regla 6).
2. **Las acciones entre áreas van por la base de datos, no por el código.** Ejemplo: al vender, el descuento de existencias lo hace una función de Supabase (RPC o trigger) que vive en una migración de inventario. El TPV no sabe que Inventario existe. La regla 1 permite **leer y mostrar** con el código de otra área; **hacer algo** en otra área siempre va por la base de datos.
3. **Gestión no escribe en lo de las demás:** lee lo que generan (ventas, cierres, tickets) y lo analiza o administra con sus propias RPC.
4. **Entre módulos, solo por la puerta:** un módulo importa de otro únicamente lo que exporta su `index.ts` (`@/areas/club/tickets`, nunca `@/areas/club/tickets/admin/TicketsSection`).
   - **La puerta es ligera:** `index.ts` exporta llamadas a Supabase, tipos, cálculos y piezas pequeñas. **Nunca** una pestaña del panel ni una página entera, porque arrastraría código pesado a quien solo quiere un tipo y rompería la carga diferida.
   - **Única excepción:** el router (`plataforma/app`) y el panel (`panel/`) cargan las páginas (`pages/`) y las pestañas (`admin/`) de cada módulo directamente, siempre con `lazy()`.
5. **Todas las áreas pueden usar el marco de la web** (`areas/web/marco`: `Navbar`, `Footer` y `PageShell`, el header y el footer de cada página), y **nada más de la web** (A-D12). Lo usan el club, el TPV, la mesa, el panel y canjear.
**Las vigila ESLint (A5b):** `eslint.config.js` tiene un bloque `no-restricted-imports` por módulo, con estas reglas. `npm run lint` (y las «Comprobaciones» de cada PR) falla si alguien importa lo que no debe, con un mensaje que cita esta sección. Los módulos se leen de las carpetas: uno nuevo queda vigilado sin tocar la configuración. No vigila los `import()` dinámicos (solo los usan el router y el panel).

6. **`plataforma/app` es el cableado:** `main.tsx`, `App.tsx` y el router pueden importar de todas las áreas para montarlas (proveedor de sesión, rutas protegidas, páginas con `lazy()`). Es la única pieza de plataforma con esa excepción.
7. **Las pantallas no se saltan la capa del dispositivo** (A-D14, `docs/operacion/SIN-CONEXION.md` §5). El guardado local (IndexedDB, Dexie), la cola de operaciones, el service worker, Cache Storage y la impresión van detrás de `plataforma/dispositivo` (y, para imprimir, `plataforma/lib/imprimir.ts`).
   - Solo `plataforma/dispositivo/navegador/` puede importar `dexie`, `workbox-*` o `virtual:pwa-register`.
   - En `areas/`, `panel/` y `nucleo/` no se usa `window.print`, `indexedDB`, `caches` ni `navigator.serviceWorker`.
   - Así, si el TPV pasa a ser una aplicación de escritorio, solo cambia la implementación de esa capa: las pantallas, las reglas de venta y la base de datos se quedan igual.
   - **Lo vigila `npm run lint`** (`NO_DISPOSITIVO_DIRECTO` y `sinAccesoDirecto` en `eslint.config.js`).

---

## 5. Estructura de carpetas

```
src/
  plataforma/
    app/            main.tsx, App.tsx, router, rutas (con carga diferida por área)
    sesion/         AuthContext: useAuth y los tipos de la sesión (A-D8)
    ui/             Modal, FormControls, Reveal, Placeholder, Watermark, Entorno…
    lib/            supabase, entorno, realtime, csv, xlsx, feedback, useScrollLock, formato (euros y fechas), sitio (datos fijos del bar y rutas públicas), imprimir
    dispositivo/    capa del TPV sin conexión (desde F1: aplicación instalable e impresión): tipos.ts (interfaces), cola/ (reglas puras, con pruebas), navegador/ (Dexie, service worker, impresión); regla 7
  nucleo/
    catalogo/       catalog, adminCatalog (productos y categorías), promos, costes (ingredientes), recetas, ajustes; index.ts (la puerta)
  areas/
    web/
      portada/  navbar/  footer/  anuncio/  carta/  reservas/  qr/
    club/
      cuenta/  tickets/  cafe-gratis/  socios/
    operacion/
      tpv/  mesas/  pedidos/  caja/  eventos/  comandas/ (🔜)
    gestion/
      carta/  informes/  rentabilidad/  inventario/ (🟡)  gastos/
  panel/
    PanelPage.tsx   solo el menú del panel; carga con lazy() la pestaña admin/ de cada módulo
```

### Forma de cada módulo

Todos los módulos repiten la misma forma (solo se crean las carpetas que hagan falta):

```
areas/operacion/eventos/
  api.ts          llamadas a Supabase y RPC
  types.ts        tipos del módulo
  logica.ts       cálculos sin interfaz (si los hay)
  components/     piezas internas del módulo
  pages/          rutas propias (#/...), las carga el router
  admin/          su pestaña del panel, la carga el panel
  pos/            su parte dentro del TPV (si la tiene)
  index.ts        la puerta (ligera, regla 4): lo único que pueden importar los demás módulos
  README.md       una línea: «Especificación en docs/operacion/EVENTOS.md»
```

**Módulos pequeños** (A3a): si un módulo tiene pocos archivos, van directamente en su carpeta (`areas/web/carta/MenuSection.tsx`); las subcarpetas (`components/`, `pages/`, `admin/`) solo se crean cuando hacen falta. Un módulo que nadie usa desde fuera no necesita `index.ts` (por ejemplo `portada`, que solo carga el router).

### Carga diferida por área

El router carga cada área con `lazy()`. Quien abre la web desde el móvil solo descarga web y club; el TPV, el panel y gestión se descargan solo al entrar en ellos. Para que funcione, las puertas tienen que ser ligeras (regla 4).

---

## 6. Dónde va cada cosa (guía para fases nuevas)

**Paso 1: ¿quién lo usa?**

| Si lo usa… | Va en |
|---|---|
| Un visitante cualquiera | `areas/web` |
| Un cliente con cuenta | `areas/club` |
| El personal durante el servicio | `areas/operacion` |
| El admin analizando o administrando | `areas/gestion` |
| Varias áreas | `nucleo/` (si son datos del negocio) o `plataforma/` (si es técnico) |

**Paso 2: ¿es grande o pequeño?**

- **Pequeño** (un navbar nuevo, un anuncio, un botón, un texto): un componente o una carpeta dentro del módulo que toque. Sin documento propio: una línea en el historial de `docs/web/WEB.md` (o del documento del área) y en `CONTEXT.MD`.
- **Grande** (inventario, gastos, comandas, caja): módulo nuevo en su área, con **documento propio** de fases y decisiones (como `POS.md`) y migraciones con su prefijo.

**Paso 3: ¿toca dos áreas?** Cada área pone su parte y se unen por la base de datos (regla 2). Mostrar datos de otra área solo se puede en el sentido de las flechas (regla 1).

| Ejemplo | Cómo se reparte |
|---|---|
| **Comandas de cocina** | El TPV crea la comanda al aceptar la ronda (`operacion/tpv`); la pantalla de cocina la lee en tiempo real (`operacion/comandas`). Todo en la misma área |
| **Inventario** | Las existencias y sus pantallas en `gestion/inventario`; el descuento por venta, en una migración de inventario (trigger sobre las ventas). El TPV no cambia: el bar no devuelve dinero y la reposición es una baja por producto en Inventario (INV7). Gastos usa la puerta de Inventario para el editor de líneas de la entrada; Inventario no importa nada de Gastos (lee las facturas desde la base de datos) |
| **Gastos** | `gestion/gastos`. El TPV no importa nada de gastos: «Sacar efectivo → Pagar un gasto» **navega** a `#/gasto?origen=caja`, y la función `pos_pagar_gasto_caja` crea el gasto y la salida de caja llamando a la función de caja `_caja_registrar_movimiento` (regla 2). El cierre (operación) solo suma los movimientos de caja, que son suyos |
| **Apertura de caja** | `operacion/caja`, junto al cierre que ya existe |
| **TPV sin conexión** | La capa técnica (guardado local, cola, sincronización, service worker, impresión) en `plataforma/dispositivo`, sin nada del bar (regla 7). Qué función llama cada operación y las pantallas, en `operacion/tpv` y `operacion/mesas`. Lo atrasado lo recibe la base de datos con una migración de operación. Detalle en `docs/operacion/SIN-CONEXION.md` |

---

## 7. Documentos y base de datos con la misma forma

### Documentos

```
README.md, CONTEXT.MD, ARQUITECTURA.md      (en la raíz)
docs/
  web/          WEB.md (cambios pequeños de la web y del club en un solo documento)
  club/         TICKETS.md
  operacion/    POS.md, EVENTOS.md, CAJA.md (🔜), COMANDAS.md (🔜)
  gestion/      RENTABILIDAD.md, GASTOS.md, INVENTARIO.md
  equipo/       ENTORNOS.md, COPIAS.md, GUIA-EDICION.md
```

**Hecho en A5a (2026-11-30).** Los documentos no tenían enlaces Markdown entre sí, solo menciones por nombre (`ENTORNOS.md`, fase E5); los nombres no cambian, así que esas menciones siguen valiendo y no se tocan (en las migraciones ya aplicadas, además, no se puede). `README.md` tiene una tabla «Documentos» con la ruta de cada uno y `CONTEXT.MD` una sección «Documentos».

### Base de datos

- **Todo sigue en el esquema `public`** de Supabase. Separarlo en varios esquemas complicaría la API sin ganar nada a este tamaño.
- **No se renombran las tablas que ya existen.**
- Las migraciones siguen en una sola carpeta (la CLI de Supabase lo exige), con **área y módulo en el nombre**: `20261210120000_gestion_inventario_stock.sql`, `…_operacion_comandas.sql`. Las que ya existen no se renombran.
- Las reglas de `ENTORNOS.md` no cambian (permisos explícitos, añadir antes de quitar, nunca SQL a mano).

---

## 8. Plan de la reorganización

**Regla general:** con el flujo de `ENTORNOS.md` (rama desde `staging` → PR a `staging` → web de pruebas → PR a `main` → aprobación). **Los PR de mover archivos solo mueven** (`git mv`, que conserva el historial, y rutas de import), sin cambiar lógica: si las «Comprobaciones» pasan y la web de pruebas funciona igual, están bien. Los movimientos se hacen con un script (mover + reescribir imports) para no tocar nada a mano.

**Cuándo** (A-D2): con Eventos ya publicado se puede empezar. Cada PR de movimiento se hace **cuando no hay otra rama de trabajo abierta**, porque una rama abierta en paralelo tendría conflictos con los archivos movidos. Si alguien (o el compañero) está trabajando en algo, primero se mezcla lo suyo.

| Fase | Qué se hace | Depende de |
|---|---|---|
| **A0** ✅ | Revisar y aprobar este documento | — |
| **A1** ✅ | Plataforma: `plataforma/app`, `plataforma/sesion`, `plataforma/ui`, `plataforma/lib` (con `formato.ts` y `sitio.ts` nuevos, hechos con funciones que se mueven tal cual desde otros archivos). **Solo mover** | A0 |
| **A1b** ✅ | Carga diferida (`lazy()`) por área en el router. Cambia cómo arranca la web, por eso va en su propio PR | A1 |
| **A2** 🟡 | Núcleo: `nucleo/catalogo` con los datos y cálculos de carta, promos, ajustes, y **ingredientes y recetas sacados de Rentabilidad**. Sin pantallas (A-D11). `ticketErrors.ts` a `plataforma/lib` | A1 · **antes de empezar Inventario** |
| **A3** | Un área por PR, de menos a más riesgo: **A3a** ✅ web → **A3b** ✅ club → **A3c** ✅ gestión → **A3d** ✅ operación → **A3e** ✅ panel (`panel/` y cada pestaña con `lazy()`, en su propio PR porque cambia la carga) | A2 |
| **A4** ✅ | **A4a** ✅ Carta → **A4b** ✅ Promos → **A4c** ✅ Mesas. Partir los archivos gigantes (`PromosSection`, `MesasPanel`, `CartaSection`) dentro de su módulo. **Nunca en el mismo PR que un movimiento** | A3 |
| **A5** ✅ | **A5a** ✅ `docs/` → **A5b** ✅ regla de ESLint. `docs/` con la estructura de la sección 7, y regla de ESLint (`no-restricted-imports`) en «Comprobaciones» para que nadie se salte la sección 4 | A3 |

Las fases nuevas del negocio (caja, inventario, gastos, comandas) **se empiezan ya en su carpeta**, aunque la reorganización no haya terminado.

### Dónde va cada archivo de hoy

| Destino | Archivos actuales |
|---|---|
| `plataforma/app` | `main.tsx`, `App.tsx`, `lib/router.ts` |
| `plataforma/sesion` | `auth/AuthContext.ts` (contexto, `useAuth` y tipos; no importa nada) |
| `plataforma/ui` | `club/Modal.tsx`, `club/FormControls.tsx`, `Reveal.tsx`, `Placeholder.tsx`, `Watermark.tsx`, `Entorno.tsx` |
| `plataforma/lib` | `supabase.ts`, `entorno.ts`, `entornoReglas.ts`, `realtime.ts`, `csv.ts`, `xlsx.ts`, `xlsxEscribir.ts`, `feedback.ts`, `useScrollLock.ts`; `formato.ts` (nuevo: `formatEuros` de `lib/pos.ts`, `parseEurosToCents` de `lib/tickets.ts`, `formatJornada`, `isoDate` y `addDays` de `lib/informes.ts`); `sitio.ts` (nuevo: `siteConfig`, `publicBaseUrl` y `publicAssetUrl` de `data/site.ts`) |
| `plataforma/lib` (A2) | `lib/ticketErrors.ts` (traduce los errores de Supabase de todas las áreas, a pesar del nombre), con `dbError` de `lib/adminTickets.ts` |
| `nucleo/catalogo` ✅ (A2) | `catalog.ts`, `adminCatalog.ts`, `costes.ts` (ingredientes); `recetas.ts` (nuevo: recetas y su coste, de `lib/rentabilidad.ts`); `promos.ts` (nuevo: reglas de las promos de `lib/adminTickets.ts` y qué promos están disponibles ahora de `lib/tickets.ts`); `ajustes.ts` (nuevo: hora de cierre, margen de cortesía e inicio de la jornada, de `lib/adminTickets.ts`); `index.ts` |
| `areas/gestion/carta` ✅ (A3c) | `admin/`: `CartaSection`, `PromosSection` (A-D11) |
| `areas/web` ✅ (A3a) | `portada/`: `Hero`, `Evolution`, `Experience`, `Gallery`, `Terraza`, `Reviews`, `Location`, `ClubSection` y `HomePage` (sacada de `App.tsx`) · `marco/`: `Navbar`, `Footer`, `PageShell` (regla 5) · `anuncio/`: `AnnouncementBar`, `anuncio.ts` (antes `lib/anuncio.ts`), `admin/AnuncioAjustes` · `carta/`: `MenuSection`, `PromotionsSection` · `reservas/`: `ReserveModal` · `qr/`: `QRPage`. `data/site.ts` se queda hasta la fase L |
| `plataforma/ui` (A3a) | `Skyline` (el dibujo de Salamanca; lo usan la portada y Café gratis) |
| `areas/club/cuenta` ✅ (A3b) | `AuthProvider`, `ProtectedRoute`, `AdminRoute`, `CamareroRoute` (los monta `plataforma/app`), `UltimoPaso`, `DeleteAccountModal`, `GoogleIcon` (sacado de `ClubPage`), `auth.ts`, `authErrors.ts`, `profile.ts`, `validation.ts`; `pages/`: `Club`, `Perfil`, `Recuperar`, `NuevaContrasena`, `Privacidad`. Puerta: `auth`, `profile`, `GoogleIcon` |
| `areas/club/tickets` ✅ (A3b) | `tickets.ts`, `adminTickets.ts` (lo que queda tras A2), `TicketScanner` (antes en `components/pos`); `pages/`: `MisTickets`, `Canjear`; `admin/`: `TicketsSection`, `StatsSection`. Puerta: `tickets` y el escáner |
| `areas/club/cafe-gratis` ✅ (A3b) | `cafeGratis.ts`; `pages/CafeGratisPage` |
| `areas/club/socios` ✅ (A3b) | `socios.ts` (antes `lib/admin.ts`); `admin/SociosSection` |
| `areas/operacion/tpv` ✅ (A3d) | `pos.ts` (ventas, cuentas, cobros: lo usan todos los módulos de operación y gestión), `justificanteDatos.ts` (antes `lib/justificante.ts`), `ProductPicker`, `VentaHecha`, `Justificante`, `TicketPromoModal`; `pages/PosPage`. Puerta: `pos`, `justificanteDatos` y esos componentes |
| `areas/operacion/mesas` ✅ (A3d, A4c) | `MesasPanel` (la cuadrícula), `Precuenta`, `precuentaDatos.ts`; `components/`: `CuentaView`, `PagoSeparadoModal`, `AddLinesModal`, `MotivoModal`, `DetallePromo`, `comun.ts`; `admin/MesasSection`. Puerta: `MesasPanel`, `CuentaView` |
| `areas/operacion/pedidos` ✅ (A3d) | `mesaPedido.ts`; `pages/`: `MesaPage`, `PedirPage`. Sin puerta (solo los carga el router) |
| `areas/operacion/caja` ✅ (A3c y A3d) | `cierre.ts` (el cierre de jornada, sacado de `lib/informes.ts` en A3c), `CierreJornada` (el modal y la hoja). Puerta: `cierre`, `CierreJornadaModal`, `HojaCierre` |
| `areas/operacion/eventos` ✅ (A3d, A4c) | `eventos.ts`; `admin/`: `EventosSection`, `EventoEditor`, `EventoDetalle`, `HojaEvento`; `pos/`: `EventosPanel`, `DatosEventoTPV`. Puerta: `eventos` y `EventosPanel` |
| `areas/gestion/informes` ✅ (A3c) | `informes.ts` (informe de un periodo y CSV), `informeTiempo.ts`; `admin/`: `VentasSection`, `InformesView`, `VentasTiempo`, `CierresView` (el admin revisando cierres; usa la hoja del cierre por la puerta de caja) |
| `areas/gestion/rentabilidad` ✅ (A3c) | `rentabilidad.ts`, `exportarRentabilidad.ts`, `emparejar.ts`; `admin/RentabilidadSection`; `components/`: las vistas (Resumen, Productos, Promos, Ingredientes, Importar, Ajustes), los modales, `RecetaEditor`, `useReceta`, `Etiqueta`. Puerta: sus funciones, `Etiqueta`, `RecetaEditor` y `useReceta` (los usa Carta) |
| `plataforma/lib` (A3c) | `imprimir.ts` (`printArea()`, de `lib/informes.ts`; lo usan el TPV, los eventos y el panel) |
| `panel/` ✅ (A3e) | `PanelPage.tsx` (antes `pages/AdminPage.tsx`): el menú del panel; cada pestaña se descarga al abrirla. Al entrar en Socios se descargan unos 30 kB en vez de 292 kB |

**Nombres en minúscula y mayúscula** (A3d): en una misma carpeta no puede haber `Justificante.tsx` y `justificante.ts`, porque Windows no distingue mayúsculas y el import sin extensión es ambiguo. Los archivos de datos llevan el sufijo `Datos` (`justificanteDatos.ts`, `precuentaDatos.ts`).

**Mesas y Eventos** (resuelto en A4c): `DatosEventoTPV` está en `operacion/eventos/pos` y `CuentaView` lo recibe como `cabecera` desde la pestaña Eventos. Mesas solo importa de Eventos el tipo `EventoTPV`, que no carga código.

El reparto exacto de cada archivo (sobre todo `auth/` y `lib/pos.ts`) se confirma en el plan de cada fase, mirando sus imports.

**Código sin usar en `data/`** (visto en A2): `data/promos.ts`, `data/prices.generated.ts` y la carta antigua de `data/site.ts` (`menuTabs`, `galleryItems` y sus tipos) no los importa nadie. Se quitan en la fase L de `POS.md` (aparcada); mientras, no se mueven.

---

## 9. Registro de decisiones

### Decididas

#### A-D1 — Organización por áreas y módulos
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** el código se organiza por áreas del negocio (web, club, operación, gestión) con módulos dentro, más un núcleo (catálogo) y una plataforma técnica. No por tipo de archivo.
- **Descartado:** monorepo o varios paquetes (demasiado para una sola web y un equipo pequeño).

#### A-D2 — Cuándo empezar a mover archivos
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** ya, porque Eventos está publicado (2026-11-25). Cada PR de movimiento se hace cuando no hay otra rama de trabajo abierta (sección 8).

#### A-D3 — Comandas dentro de operación
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** las comandas de cocina son un módulo de `operacion` (junto al TPV), no un área aparte. Lo pequeño de la web (navbar, anuncio…) va en `areas/web`.

#### A-D4 — Nombres de las carpetas
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** en español y sin tildes (`operacion`, `gestion`, `nucleo`), como el resto del proyecto.
- **Descartado:** en inglés (`features`, `shared`, `core`).

#### A-D5 — Ingredientes y recetas al núcleo
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** se sacan de Rentabilidad a `nucleo/catalogo` en A2, antes de empezar Inventario.

#### A-D6 — Regla de ESLint para las dependencias
- **Estado:** 🟢 Decidida (2026-11-30) · ✅ Hecha en A5b
- **Decisión:** `no-restricted-imports` en A5, dentro de `npm run lint`, que ya corre en «Comprobaciones»: el PR falla si alguien se salta la sección 4.

#### A-D7 — Eventos en operación
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** `operacion/eventos`, porque se cobra en el TPV durante el servicio (aunque lo creen los admins desde el panel, que es su pestaña `admin/`).

#### A-D8 — La sesión en plataforma
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** `AuthContext.ts` (el contexto, `useAuth` y los tipos de la sesión) va a `plataforma/sesion`, porque lo usan todas las áreas (el navbar, los pedidos desde la mesa, el TPV, el panel y el club) y no importa nada.
- **Lo que no va a plataforma:** `AuthProvider` y las rutas protegidas (`ProtectedRoute`, `AdminRoute`, `CamareroRoute`) usan piezas del club (errores de login, la vuelta de Google, el «último paso» de privacidad y la vuelta a «Café gratis»), así que van a `club/cuenta`. Solo los monta `plataforma/app` (el arranque y el router pueden importar de todas las áreas). `signOut` sigue en `club/cuenta` y el navbar lo usa por la flecha web → club.
- **Motivo:** en el código real la web ya usa la sesión (`Navbar`, `PromotionsSection`); si estuviera en el club, la web dependería del club para todo.

#### A-D9 — Flechas permitidas web → club y gestión → operación y club
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** se permiten, solo por la puerta y solo en ese sentido (sección 4, regla 1). **Ampliada en A2 (2026-11-30):** gestión también lee del club (la regla 3 ya decía que lee tickets; las estadísticas del panel lo necesitan).
- **Motivo:** el código ya lo hace y tiene sentido. La portada crea tickets de promos (`PromotionsSection`); Ventas e Informes reutilizan el justificante, el origen de la venta, los métodos de pago y los estados de un evento (`VentasSection`, `informes.ts`, `InformesView`). Prohibirlo obligaría a duplicar código.

#### A-D10 — Puertas ligeras y carga diferida en su propio PR
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** `index.ts` no exporta páginas ni pestañas del panel; el router y el panel las cargan con `lazy()` (sección 4, regla 4). La carga diferida va en A1b, separada de los movimientos de A1.

#### A-D11 — El núcleo, sin pantallas del panel
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** `nucleo/catalogo` guarda los datos y los cálculos (llamadas a Supabase, tipos, recetas, reglas de promos, ajustes). Las pestañas Carta y Promos van a `gestion/carta` y las pantallas de ingredientes y recetas se quedan en `gestion/rentabilidad` (se mueven en A3).
- **Motivo:** esas pantallas usan Rentabilidad (margen, punto de color, coste de la receta); en el núcleo, el núcleo dependería de gestión. Inventario, cuando llegue, estará en gestión y podrá reutilizarlas.
- **Coste aceptado:** `promos.ts` y `ticketErrors.ts` los usan la portada y el panel; al ser un solo archivo, la portada lleva también las reglas de las promos (+2 kB, de 454 a 456 kB).

#### A-D12 — El marco de la web, para todas las áreas
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** `areas/web/marco` (`Navbar`, `Footer`, `PageShell`) lo pueden usar todas las áreas; nada más de la web (sección 4, regla 5).
- **Motivo:** el header y el footer están en las páginas del club, del TPV, de la mesa, del panel y de canjear. No va a plataforma porque el navbar usa el cierre de sesión (club) y la barra de anuncio (web).

#### A-D13 — Operación puede usar el club
- **Estado:** 🟢 Decidida (2026-11-30)
- **Decisión:** operación usa la puerta del club, como ya hacían la web y gestión. El club queda por debajo de las tres áreas y nunca importa de ellas (salvo el marco de la web).
- **Motivo:** el TPV canjea tickets de promo (buscar, escanear y canjear; canjear es una RPC, regla 2) y el cierre y los eventos muestran quién es quién (`AdminUser`). El escáner de QR, que estaba en `components/pos` y usaba `CanjearPage`, se muda a `club/tickets`: así desaparece la única flecha club → operación.

#### A-D14 — La capa del dispositivo (TPV sin conexión)
- **Estado:** 🟢 Decidida (2026-12-30)
- **Decisión:** el guardado local, la cola, la sincronización, el service worker y la impresión van en `src/plataforma/dispositivo/`, con interfaces propias (`SIN-CONEXION.md` §5). Es técnica: no sabe nada del bar. Las pantallas nunca la saltan (regla 7, vigilada por `lint`).
- **Motivo:** ahora el TPV es una PWA, pero más adelante puede ser una aplicación de escritorio para Windows (Tauri o Electron, por decidir). Con la capa, ese paso solo cambia su implementación (`navegador/` por otra carpeta), no las pantallas ni las reglas de venta.
- **Descartado:** usar Dexie o `window.print` directamente desde el TPV (habría que reescribir las pantallas para pasar a escritorio).

---

## Historial

- **2026-11-30** — Creado el documento: diagnóstico del código actual, áreas, reglas de dependencia, estructura de carpetas, guía de «dónde va cada cosa», documentos y migraciones, plan A0–A5 y tabla de dónde va cada archivo de hoy.
- **2026-11-30** — **A0 cerrada.** Revisión contra el código real (`staging`): la web ya usa la sesión y crea tickets, y gestión reutiliza piezas de operación, así que se corrigen las reglas de la sección 4 (flechas web → club y gestión → operación, acciones siempre por la base de datos, puertas ligeras). Decisiones nuevas A-D8 (sesión en `plataforma/sesion`), A-D9 y A-D10; A-D2, A-D4, A-D5, A-D6 y A-D7 aprobadas por el usuario. A1 se divide en A1 (mover) y A1b (carga diferida). Siguiente: plan de archivos de A1.
- **2026-11-30** — Al preparar el plan de A1, mirando los imports: `AuthProvider` y las rutas protegidas usan piezas del club, así que a `plataforma/sesion` solo va `AuthContext` (A-D8 ajustada) y aquellas van a `club/cuenta`; nueva regla 6 (`plataforma/app` es el cableado). `PageShell` va a la web (usa header y footer) y `validation.ts` al club (contraseñas y email). Se añade `plataforma/lib/sitio.ts` (datos fijos del bar y rutas públicas, que usan la web, el TPV, Supabase y Eventos).
- **2026-11-30** — Plan de A1 aprobado. **A1 programada** en `arq-a1-plataforma`: 19 archivos movidos con `git mv` a `src/plataforma/{app,sesion,ui,lib}`, `formato.ts` y `sitio.ts` nuevos con funciones movidas tal cual, imports reescritos con un script (109 archivos, solo rutas), `index.html` y `vite.config.ts` actualizados, y las rutas de los documentos también. `typecheck`, `lint` y `build` pasan. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A1 mezclada en `staging` (PR #44) y **probada en PRUEBAS por el usuario sin problemas**; se queda en `staging` con #39 y #40 hasta publicar. Plan de A1b aprobado. **A1b programada** en `arq-a1b-carga-diferida`: `plataforma/app/lazyPagina.ts` (carga diferida; si falta un archivo tras una publicación, recarga una sola vez) y `PaginaDiferida.tsx` («Cargando…» y aviso con «Recargar» si falla). Se cargan al entrar: panel, TPV, canjear, pedidos desde la mesa y Café gratis. El archivo principal pasa de 880 kB a 454 kB (de 240 kB a 135 kB comprimido): panel 291 kB, TPV 66 kB, mesa 17 kB. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A1b mezclada (PR #45) y **probada en PRUEBAS sin problemas**. Plan de A2 aprobado con los ajustes: el núcleo sin pantallas del panel (A-D11), gestión también lee del club (A-D9 ampliada) y el código sin usar de `data/` anotado para la fase L. **A2 programada** en `arq-a2-nucleo`: `catalog.ts`, `adminCatalog.ts` y `costes.ts` a `src/nucleo/catalogo/` con `git mv`; `recetas.ts`, `promos.ts` y `ajustes.ts` nuevos con funciones movidas tal cual; `index.ts` como puerta (todo el código importa de `@/nucleo/catalogo`); `ticketErrors.ts` a `plataforma/lib` con `dbError`. `typecheck`, `lint` y `build` pasan; la portada pasa de 454 a 456 kB (A-D11). Pendiente de probar en PRUEBAS.
- **2026-11-30** — A2 mezclada (PR #46) y **probada en PRUEBAS sin problemas**. Plan de A3 aprobado (A3a web, A3b club, A3c gestión, A3d operación, A3e panel) con la regla del marco (A-D12). **A3a programada** en `arq-a3a-web`: portada, marco, anuncio, carta, reservas y QR en `src/areas/web/`, con puertas `index.ts` en `marco`, `anuncio`, `carta` y `reservas`; `HomePage` sacada tal cual de `App.tsx`; `Skyline` a `plataforma/ui`. `typecheck`, `lint` y `build` pasan; la portada pesa lo mismo (456 kB). Pendiente de probar en PRUEBAS. Visto para A3b: el TPV usa código de tickets para canjear (operación → club).
- **2026-11-30** — A3a mezclada (PR #47) y **probada en PRUEBAS sin problemas**. Plan de A3b aprobado con la regla operación → club (A-D13). **A3b programada** en `arq-a3b-club`: `cuenta`, `tickets`, `cafe-gratis` y `socios` en `src/areas/club/` con sus puertas; `TicketScanner` de `components/pos` a `club/tickets`; `lib/admin.ts` pasa a `socios.ts`; `GoogleIcon` sale tal cual de `ClubPage`. Desaparecen `src/auth/` y `src/components/club/`. `typecheck`, `lint` y `build` pasan; la portada pesa lo mismo (456 kB). Pendiente de probar en PRUEBAS.
- **2026-11-30** — A3b mezclada (PR #49) y **probada en PRUEBAS sin problemas**. Plan de A3c aprobado. **A3c programada** en `arq-a3c-gestion`: `carta`, `informes` y `rentabilidad` en `src/areas/gestion/` con sus puertas. `lib/informes.ts` se parte: el cierre de jornada va ya a `areas/operacion/caja/cierre.ts` (lo usa el TPV; operación no puede depender de gestión), `printArea()` a `plataforma/lib/imprimir.ts` y el informe y los CSV se quedan en gestión (con una copia igual del ayudante `rpc()`). `CierresView` va a gestión, no a caja. `typecheck`, `lint` y `build` pasan; la portada y el total de JavaScript pesan lo mismo. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A3c mezclada (PR #50) y **probada en PRUEBAS sin problemas**. Plan de A3d aprobado. **A3d programada** en `arq-a3d-operacion`: `tpv`, `mesas`, `pedidos`, `caja` y `eventos` en `src/areas/operacion/` con sus puertas; `lib/justificante.ts` y `lib/precuenta.ts` pasan a `justificanteDatos.ts` y `precuentaDatos.ts` (choque de mayúsculas en Windows). Desaparecen `src/components/` y `src/lib/`; en `src/pages/` solo queda `AdminPage` (A3e). `typecheck`, `lint` y `build` pasan; portada, página de la mesa y total de JavaScript iguales. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A3d mezclada (PR #51) y **probada en PRUEBAS sin problemas**. Plan de A3e aprobado. **A3e programada** en `arq-a3e-panel`, en dos commits: (1) `pages/AdminPage.tsx` pasa a `panel/PanelPage.tsx` y desaparece `src/pages/`; (2) cada pestaña se carga con `lazyPagina` dentro de `PaginaDiferida` (una por pestaña: su «Cargando…» y su aviso). `lazyPagina` acepta componentes con props (mismo límite de tipo que `React.lazy`). Al entrar en el panel por Socios: unos 30 kB en vez de 292 kB; Rentabilidad (82 kB) solo al abrirla. `typecheck`, `lint` y `build` pasan. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A3e mezclada (PR #52) y **probada en PRUEBAS sin problemas**. **A0–A3e publicadas en producción** (PR #53, sin Inventario). Plan de A4 aprobado (A4a Carta, A4b Promos, A4c Mesas; en A4c, Mesas deja de usar código de Eventos). **A4a programada** en `arq-a4a-carta`: `admin/CartaSection.tsx` (822 líneas) se parte en `components/` (`ProductList`, `ProductEditor`, `PriceInput`, `Margen`, `SeccionCategoriaEditor`, `comun.ts`); cada pieza se mueve tal cual, solo se añade `export`. La pestaña queda en 330 líneas. `typecheck`, `lint` y `build` pasan; el total de JavaScript es igual. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A4a mezclada (PR #54) y **probada en PRUEBAS sin problemas**. **A4b programada** en `arq-a4b-promos`: `admin/PromosSection.tsx` (1.129 líneas) se parte en `components/` (`AjustesJornada`, `Franjas`, `NuevaPromo`, `PromoEditor` con su margen, `promosComun.ts`); cada pieza se mueve tal cual, solo se añade `export`. La pestaña queda en 275 líneas; `PromoEditor.tsx` sigue en 569 porque es una sola función grande (partirla por dentro sería cambiar código). `typecheck`, `lint` y `build` pasan; el total de JavaScript es igual. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A4b mezclada (PR #55) y **probada en PRUEBAS sin problemas**. **A4c programada** en `arq-a4c-mesas`, en dos commits: (1) `MesasPanel.tsx` (1.114 líneas) se parte en `components/` (`CuentaView`, `PagoSeparadoModal`, `AddLinesModal`, `MotivoModal`, `DetallePromo`, `comun.ts`), tal cual con `export`; la cuadrícula queda en 193 líneas; (2) Mesas deja de usar código de Eventos: `DatosEventoTPV` pasa a `eventos/pos` y `CuentaView` lo recibe como `cabecera`. `typecheck`, `lint` (sin avisos) y `build` pasan; el total de JavaScript es igual. Pendiente de probar en PRUEBAS.
- **2026-11-30** — A4c mezclada (PR #56) y **probada en PRUEBAS sin problemas**: A4 cerrada. Plan de A5 aprobado (A5a documentos, A5b regla de ESLint; ensayo previo de las reglas contra el código: sin infracciones). **A5a programada** en `arq-a5a-docs`: `POS.md` y `EVENTOS.md` a `docs/operacion/`, `RENTABILIDAD.md` a `docs/gestion/`, `TICKETS.md` a `docs/club/`, `ENTORNOS.md`, `COPIAS.md` y `GUIA-EDICION.md` a `docs/equipo/` (con `git mv`); `docs/web/WEB.md` nuevo con los cambios pequeños ya hechos (Café gratis, barra de anuncio); tabla «Documentos» en `README.md` y sección en `CONTEXT.MD`.
- **2026-11-30** — **A5b programada** en `arq-a5b-eslint`: `eslint.config.js` con un bloque `no-restricted-imports` por módulo (plataforma, núcleo y cada módulo de cada área) que vigila la sección 4: qué área puede usar a cuál, solo el marco de la web, nada del panel y solo la puerta de otro módulo. El código actual cumple todas las reglas. Probado metiendo 7 imports prohibidos a propósito (uno por regla): `lint` los marca todos con su mensaje y el uso permitido del marco no salta; se quitaron. Con A5b termina la reorganización.
- **2026-12-02** — A5a (#57), A5b (#58) y `CLAUDE.md` (#61) mezclados y **publicados en producción con A4** (PR #62, 2026-11-30). **Reorganización terminada.** Comprobado después: Caja C1 (#69) y los cambios de Informes (#59–#72), hechos desde otras sesiones, ya siguen la estructura nueva y pasan `lint`.
- **2026-12-30** — **Regla 7 y A-D14 (TPV sin conexión, F0):** la capa `plataforma/dispositivo` para el guardado local, la cola, el service worker y la impresión; las pantallas no la saltan y `lint` lo vigila (`eslint.config.js`). Los dos `window.print()` directos (hoja de QR del panel y `#/qr`) pasan a `imprimirPagina()` de `plataforma/lib/imprimir.ts`. Detalle en `docs/operacion/SIN-CONEXION.md`.
- **2026-12-30** — F1 del TPV sin conexión: `plataforma/dispositivo` ya existe (`tipos.ts`, `index.ts` y `navegador/` con la app instalable, la impresión y la conexión). Las pantallas imprimen con `dispositivo().impresora`; `lint` prohíbe también importar `@/plataforma/lib/imprimir` fuera de la capa.
