# Caja: apertura, movimientos y arqueo

Especificación viva del módulo **Caja** (área **operación**, `src/areas/operacion/caja`, ver `ARQUITECTURA.md` §6: «Apertura de caja → `operacion/caja`, junto al cierre que ya existe»). Complementa a `CONTEXT.MD`, `docs/operacion/POS.md`, `docs/operacion/EVENTOS.md` y `docs/equipo/ENTORNOS.md`: léelos antes.

**Cómo se usa** (igual que `POS.md` y `EVENTOS.md`):

- Las decisiones van en la sección 5, con estado 🟡 Pendiente, 🟢 Decidida o ⚪ Pospuesta.
- No se programa ninguna fase hasta que estén 🟢 las decisiones de las que depende.
- Cada fase: plan de archivos → aprobación → código → prueba en PRUEBAS → producción con aprobación (con el bar cerrado: después hay que recargar el TPV).

Última actualización: 2026-12-02 · Estado: **C1 en producción desde el 2026-12-01; C2 (movimientos) programada junto con G1 de Gastos, pendiente de probar en PRUEBAS** (rama `gastos-g1`). C3 sin empezar.

---

## 1. El problema

Hoy el cierre de jornada (`pos_cerrar_jornada`, P6b) calcula:

```
descuadre = efectivo contado − (efectivo cobrado − efectivo devuelto)
```

**No sabe con cuánto dinero empezó la caja.** Si por la mañana había 150 € de cambio, al cerrar hay que acordarse de restarlos a mano antes de escribir el efectivo contado; si no, sale un descuadre falso de +150 €. Y si a media tarde se saca efectivo para pagar a un proveedor, tampoco queda en ningún sitio.

**Objetivo:** que la caja **siempre cuadre** y que, cuando no cuadre, se sepa por qué y cuándo. Para eso, el día empieza **contando el efectivo** y termina **contándolo otra vez**:

```
  ABRIR CAJA          DURANTE EL DÍA                      CERRAR CAJA
  ──────────          ───────────────────────────         ──────────────────────────────────────
  Cuento: 150 €   +   cobros en efectivo      +620 €       Esperado = 150 + 620 − 12 − 40 = 718 €
                  −   devoluciones en efectivo −12 €       Cuento:    718 €  → ✅ Cuadra
                  −   pago al proveedor        −40 €  ←── (movimiento de caja, con motivo)
```

---

## 2. Cómo funcionará (propuesta)

### Antes de la primera venta del día

1. El camarero entra con su usuario y abre el TPV (`#/pos`). La cabecera dice «Caja sin iniciar · Iniciar caja».
2. Si la **jornada de hoy no tiene la caja abierta**, al intentar la primera venta (abrir una mesa o un puesto de barra, aceptar un pedido de la mesa, cobrar o cobrar una venta rápida) sale la ventana **«Iniciar caja»**; al abrirla, la venta sigue sola. También se puede abrir antes desde el botón de la cabecera o desde **Panel → Ventas → Cierres → «Iniciar caja»** (junto a «Cerrar jornada»):
   - «¿Cuánto efectivo hay en la caja?» con el importe propuesto: **lo que se dejó de fondo en el último cierre** (C-D7).
   - Opcional: **contar por billetes y monedas** (50 €, 20 €, 10 €, 5 €, 2 €, 1 €, 0,50 €…), que suma solo.
   - Si el importe no coincide con el fondo que se dejó, la ventana lo dice («Ayer se dejaron 150 €; hoy cuentas 140 €») y pide una nota.
   - Botón **«Iniciar caja con X €»**.
3. Hasta que no se abre, **el TPV no deja vender ni cobrar**. Lo comprueba también la base de datos, no solo la pantalla (C-D1).

### Durante el día

- En la cabecera del TPV: «Caja abierta · 150 € · 9:02 · Ana».
- **Movimientos de caja** (C-D5): «Meter efectivo» (más cambio) y «Sacar efectivo» (pago a un proveedor, retirada a la caja fuerte), siempre con importe y motivo. Quedan registrados con quién y a qué hora.

### Al cerrar

- El cierre de jornada (el que ya existe) pasa a mostrar:

| | |
|---|---|
| Fondo de apertura | 150,00 € |
| + Cobrado en efectivo | 620,00 € |
| − Devuelto en efectivo | 12,00 € |
| ± Movimientos de caja | −40,00 € |
| **= Efectivo esperado** | **718,00 €** |
| Efectivo contado | 718,00 € → ✅ **Cuadra** (o «Sobran 2,00 €» / «Faltan 3,50 €») |
| Se deja de fondo para mañana | 150,00 € (se retiran 568,00 €) |

- El efectivo contado pasa a ser **obligatorio** para cerrar (C-D6).
- «Se deja de fondo» es lo que la apertura de mañana propondrá (C-D7).

### Arqueo (para el admin)

- Panel → Ventas → Cierres: cada jornada con apertura, movimientos, esperado, contado y descuadre.
- Informe de descuadres por día y por quien abrió y cerró, para ver si se repiten (C3).

---

## 3. Lo que se reutiliza

- **Cierre de jornada** (`pos_cerrar_jornada`, `_resumen_caja`, `cierres_jornada`, `CierreJornada.tsx`, hoja imprimible, CSV de cierres).
- **Jornada del bar** (`_jornada_fecha`, `hora_cierre`): la apertura es de la jornada, no del día del calendario.
- **Seguridad de siempre:** RLS, todo por RPC `security definer`, códigos de error estables con su traducción, tablas inmutables como `sales` y `cierres_jornada`, `pos_events` para el registro.
- **Interfaz:** `Modal`, `FormControls`, la cabecera del TPV, `formatEuros`, `useScrollLock`.

**No se toca:** la carta, las promos, los tickets, los eventos ni los pedidos desde la mesa.

---

## 4. Modelo de datos (borrador; se concreta en el plan de C1)

| Tabla | Para qué | Campos clave |
|---|---|---|
| `caja_aperturas` | Apertura de cada jornada. **Inmutable** (una corrección es otra fila con versión) | `id`, `jornada`, `version`, `efectivo_centimos`, `desglose` (jsonb, opcional), `fondo_anterior_centimos` (lo que se dejó en el último cierre), `notas`, `abierta_por`, `abierta_at` |
| `caja_movimientos` | Entradas y salidas de efectivo que no son ventas. **Inmutable** | `id`, `jornada`, `tipo` (`entrada` / `salida`), `importe_centimos`, `motivo`, `hecho_por`, `at` |
| `cierres_jornada` (ampliada) | Se añaden columnas, sin quitar nada | `apertura_centimos`, `movimientos_centimos`, `fondo_siguiente_centimos` |

**Funciones** (todas `security definer`, `search_path` fijo):

- `pos_estado_caja(jornada)`: si está abierta, con cuánto, quién y cuándo; el fondo propuesto.
- `pos_abrir_caja(jornada, efectivo, desglose, notas)`: camareros y admins. Una por jornada (`CAJA_YA_ABIERTA`).
- `admin_corregir_apertura(jornada, efectivo, motivo)`: solo admins; nueva versión.
- `pos_movimiento_caja(tipo, importe, motivo, client_request_id)`: camareros y admins; doble toque = un movimiento.
- **Bloqueo:** el cobro (`_pos_crear_venta_lineas`, que usan todas las formas de cobrar) y `pos_venta_barra` comprueban que la jornada tiene la caja abierta; si no, `CAJA_NO_ABIERTA`.
- `_resumen_caja` y `pos_cerrar_jornada`: el efectivo esperado suma la apertura y los movimientos; el cierre guarda el fondo para mañana. **Mismos parámetros que hoy** más uno opcional, para no romper la web publicada (las migraciones añaden antes de quitar).

Migraciones con el área en el nombre: `…_operacion_caja_apertura.sql`.

---

## 5. Decisiones

### 🟢 Decididas (2026-12-01, aprobadas por el dueño)

| Id | Decisión | Qué se hace |
|---|---|---|
| C-D1 | **Qué se bloquea sin caja abierta** | En la base de datos: todo cobro (cualquier insert en `sales`), abrir una cuenta de mesa o de barra desde el TPV y aceptar una ronda pedida desde la mesa (`CAJA_NO_ABIERTA`). En pantalla, la ventana sale **al intentar la primera venta** (mesa, barra o venta rápida), no al entrar al TPV; el dueño lo pidió así. Los socios pueden seguir mandando pedidos desde la mesa |
| C-D2 | **Quién abre la caja** | Cualquier camarero o admin |
| C-D3 | **Desglose por billetes y monedas** | Opcional: una calculadora que ayuda a contar; lo que se guarda es el total (y el desglose, si se usó) |
| C-D4 | **Corregir una apertura mal hecha** | Solo un admin, con motivo; queda la versión anterior |
| C-D5 | **Movimientos de caja (meter / sacar efectivo)** | Sí, con motivo obligatorio, en la fase C2. Sin ellos, cualquier pago en efectivo a un proveedor sale como descuadre |
| C-D6 | **Efectivo contado al cerrar** | Obligatorio (hoy es opcional) |
| C-D7 | **Fondo para el día siguiente** | Al cerrar se indica cuánto se deja en caja; la apertura de mañana lo propone y avisa si se cuenta otra cosa |
| C-D8 | **Margen para «cuadra»** | Cuadra solo si la diferencia es 0. Cualquier diferencia se ve como «Sobran» o «Faltan», con el importe |
| C-D9 | **Jornadas anteriores a la publicación** | No se tocan: no tienen apertura y su cierre se queda como estaba |
| C-D10 | **Qué pasa si se cierra y se vuelve a abrir el TPV el mismo día** | La caja sigue abierta hasta el cierre de jornada; reabrir el TPV no pide abrir otra vez |

### Pospuestas

| Id | Tema |
|---|---|
| C-P1 | Arqueos parciales (contar la caja a mitad del turno o en un cambio de turno) |
| C-P2 | Varias cajas a la vez (barra y terraza con cajones distintos) |
| C-P3 | Cajón portamonedas conectado a la impresora (se abre al cobrar en efectivo) |
| ~~C-P4~~ | ~~Gastos pagados en efectivo enlazados con el futuro módulo Gastos~~ — **ya no está pospuesta:** se hace en C2, junto con G1 de `docs/gestion/GASTOS.md` (G-D2): «Sacar efectivo → Pagar un gasto» crea el gasto y la salida de caja a la vez |

---

## 6. Fases

| Fase | Contenido | Depende de | Hecha cuando… |
|---|---|---|---|
| **C0** Decisiones | Este documento | — | Todas las de §5 en 🟢 |
| **C1** Apertura · ✅ en producción (2026-12-01) | `caja_aperturas`, `pos_abrir_caja`, `pos_estado_caja`, bloqueo del cobro, ventana «Abrir caja» en el TPV, cabecera «Caja abierta», el cierre suma la apertura y guarda el fondo de mañana, efectivo contado obligatorio | C-D1, D2, D3, D4, D6, D7, D8, D9, D10 | En PRUEBAS: sin abrir no se puede cobrar (ni desde la consola); con 150 € de apertura y 620 € en efectivo, el cierre espera 770 € y cuadra al contar 770 € |
| **C2** Movimientos (junto con G1 de `GASTOS.md`) · 🟡 programada, en PRUEBAS | `caja_movimientos`, «Meter / Sacar efectivo» en el TPV (con «Pagar un gasto», G-D2), el cierre los suma | C1, C-D5 | Un pago de 40 € al proveedor no sale como descuadre |
| **C3** Arqueo | Panel → Cierres: apertura, movimientos, esperado, contado, descuadre; informe de descuadres por día y por persona, CSV | C1 | El admin ve en una pantalla qué días no cuadraron y por cuánto |

**Coordinación:** toca el TPV y el cobro, que reescribió Eventos (EV-D13) y reorganizó la arquitectura (`operacion/tpv`, `operacion/caja`). Se avisa a Yeiner antes de C1, y las funciones de cobro se cambian partiendo de su última versión (`20261124120000_eventos.sql`). Por E-D21 (`ENTORNOS.md`), se pregunta antes de publicar si hay trabajo de otra persona en `staging`.

---

## Historial

- **2026-12-31** — **TPV sin conexión, F5** (`docs/operacion/SIN-CONEXION.md`, «F5 hecha»): «Cerrar jornada» se bloquea si **este ordenador** tiene operaciones por enviar. Si otro TPV tenía pendientes o no se conecta desde hace más de 10 min, se avisa y se deja cerrar. Lo cobrado sin conexión que llega después del cierre sale en Panel → Ventas → Cierres como «+X € llegaron después del cierre» hasta que se vuelve a cerrar (versión nueva); el cierre guardado no cambia.
- **2026-12-30** — **TPV sin conexión, F2** (`docs/operacion/SIN-CONEXION.md` §8 y «F2 hecha»): al sincronizar operaciones atrasadas, la caja que se comprueba es la de **la jornada del cobro**, no la de hoy; una apertura hecha sin red se registra con su hora real (si ya había caja, se queda la que había); una venta de una jornada sin caja se registra igual con aviso «sin caja», y una de una jornada ya cerrada no cambia el cierre guardado (aviso «después del cierre»). Fuera de la sincronización, todo sigue igual (`CAJA_NO_ABIERTA`).
- **2026-12-03** — Los gastos pagados con el efectivo de la caja también se registran desde el formulario de gasto (`#/gasto`) y desde Panel → Gastos → «Marcar como pagado» (`GASTOS.md`, G-D2 ampliada); la salida va siempre a la jornada abierta. La hoja del cierre guardado lista cada movimiento (hora, motivo y quién), no solo el total.
- **2026-12-02** — **C2 programada** con G1 de Gastos (rama `gastos-g1`). Migración `20261202160000_operacion_caja_movimientos.sql`: tabla `caja_movimientos` (inmutable; entrada o salida, y para qué: cambio, gasto, caja fuerte u otro; doble toque = un movimiento), `_caja_registrar_movimiento` (la única forma de crear uno; exige la caja abierta), `pos_movimiento_caja` y `pos_movimientos_caja`, columna `cierres_jornada.movimientos_centimos`, y `pos_cerrar_jornada` y `pos_estado_jornada` con los movimientos (mismos parámetros). Pagar un gasto con la caja: `pos_pagar_gasto_caja` en `20261202170000_gestion_gastos_caja.sql`. Pantalla: botón «Efectivo» en la cabecera del TPV (`BotonEfectivoCaja`, pide iniciar la caja si hace falta) con «Meter efectivo» (más cambio u otro), «Sacar efectivo» (pagar un gasto, a la caja fuerte u otro) y los movimientos del día; el cierre y su hoja muestran «± Movimientos de caja» y avisan si hubo movimientos después de cerrar; el CSV de cierres lleva la columna nueva.
- **2026-12-02** — C2 se hará junto con G1 de Gastos (`docs/gestion/GASTOS.md`, G-D2): «Sacar efectivo» tendrá «Pagar un gasto», que crea el gasto con su foto y la salida de caja a la vez. C-P4 deja de estar pospuesta.
- **2026-12-02** — C1 probada en PRUEBAS y **publicada en producción el 2026-12-01** (PR #71, sin incidencias en la publicación). Guía del camarero (Claude Docs): «Iniciar caja (lo primero de cada día)» en el apartado 1; en «Cerrar la jornada», lo esperado incluye la apertura, el efectivo contado es obligatorio y se indica el fondo para mañana; fila nueva en «Problemas».
- **2026-12-01** — **C1 programada** (rama `caja-apertura`). El dueño aprobó las decisiones y pidió que la ventana salga en la primera venta (no al entrar al TPV) y un botón «Iniciar caja» junto a «Cerrar jornada». Migración `20261201120000_operacion_caja_apertura.sql`: tabla `caja_aperturas` (inmutable, con versión), `pos_estado_caja`, `pos_abrir_caja`, `admin_corregir_apertura`, bloqueo con disparadores en `sales`, `orders` y `order_items` (no se reescriben las funciones de cobro de Eventos), `pos_cerrar_jornada` con el fondo para mañana y el efectivo contado obligatorio, y `pos_estado_jornada` con la apertura. Pantalla: `operacion/caja` (`apertura.ts`, `AbrirCaja.tsx`, `CajaGuard.tsx`), aviso en `CuentaView` y en la venta rápida, cabecera del TPV, cierre con apertura y fondo, CSV de cierres con dos columnas nuevas. `supabase/pruebas/reiniciar.sql` también vacía las aperturas.
- **2026-12-01** — Creado el documento con el problema (el cierre no conoce el fondo inicial), la propuesta (abrir caja al entrar al TPV, movimientos, fondo para mañana), el modelo de datos, las decisiones C-D1 a C-D10 con recomendación y las fases C0–C3. Rama `caja-apertura` desde `staging`. Nada programado.
