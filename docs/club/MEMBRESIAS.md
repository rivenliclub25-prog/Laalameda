# Membresías del club

Un socio paga una cuota y, mientras está vigente, tiene **un café al día** en una franja. La primera modalidad es la **«Membresía Oficina»**. Este documento recoge cómo funciona, qué se decidió y en qué fase está. Código: `src/areas/club/membresias/` (socio y panel) y `src/areas/operacion/mesas/components/SocioCuenta.tsx` (TPV). Base de datos: `supabase/migrations/20261204120000_club_membresias.sql`.

## Reglas de la «Membresía Oficina» (plan `oficina-30d`)

- **10 € por 30 días** contados desde el día del pago (el día del pago es el día 1). Pagada el 04/12/2026 → válida hasta el 02/01/2027.
- **1 consumición al día, de lunes a viernes.** Al cliente se le dice «de 10:00 a 12:00»; la botonera y el TPV aceptan hasta las **13:00** (margen).
- Cafés que entran: **solo, con leche, cortado y té** (productos 1, 2, 3 y 73). No entran el Irish Coffee ni el Colacao.
- **No se acumula:** el café que no se toma un día se pierde.
- **Renovar** antes de que caduque: la nueva empieza el día siguiente al fin de la actual.
- El precio, los días, la franja y los minutos del ticket están en la tabla `membresia_planes`, no en el código.

## Cómo funciona

1. **Alta.** El camarero abre una mesa o puesto de barra, pulsa **«Socio»** y elige al cliente (debe estar registrado en el club). Pulsa **«Vender membresía»** y cobra la cuenta como siempre. Al cobrarse, la base de datos crea la membresía a nombre del socio de la cuenta (trigger `order_items_membresia_al_cobrar`). Sin socio asignado no deja cobrarla (`MEMBRESIA_SIN_SOCIO`), tampoco en venta rápida. Queda facturada como una venta normal del producto «Membresía Oficina (30 días)» (categoría oculta `membresias`).
2. **El café de cada día.** En **Mi perfil → Membresía** el socio ve hasta cuándo vale, los días que le quedan, el pago y el historial. Cuando está en el bar o de camino, pulsa el café que quiere: se genera un ticket que dura **30 minutos** (o hasta las 13:00, lo que llegue antes) y lo lleva a **Mis tickets**, con el QR. Si elige otro café, el anterior se anula.
3. **El canje.** El camarero pulsa **«Café socio»** en la cuenta y escanea el QR. Entra una línea de 0 € con el café: queda en las ventas con su producto, así que el futuro inventario lo descontará como uno más. La cuenta queda ligada al socio.
4. **Desde el móvil en la mesa.** Si el socio pide desde el QR de la mesa y hoy puede tomar su café, los cafés de socio salen con las promos del club a 0 €. La ronda queda pendiente y el camarero la acepta o la rechaza (supervisión).
5. **Panel → Membresías.** Las vigentes (con aviso si caducan en 5 días o menos y no están renovadas), las renovaciones que aún no han empezado y las caducadas o canceladas. **Alta manual** solo para excepciones, con motivo. **Cancelar**, con motivo.

## Decisiones (no cambiar sin hablarlo)

| Id | Decisión |
|---|---|
| M-D1 | La membresía se activa **sola al cobrarla en el TPV** con el socio asignado. El alta manual del panel es para excepciones y no crea venta. |
| M-D2 | El ticket del café caduca **30 minutos** después de generarlo o a la hora de fin de la franja, lo que llegue antes. |
| M-D3 | El socio puede pedir su café desde el móvil (QR de la mesa); el camarero acepta la ronda. |
| M-D4 | Cada café es una promo oculta (`obsequio`, 0 €, `publicada = false`) de la tabla `membresia_plan_promos`. Se reutiliza todo el sistema de tickets: `create_ticket` solo añade la comprobación de la membresía (`_membresia_ticket`) y su caducidad. |
| M-D5 | «Un café al día» cuenta por **jornada del bar** (cierre a las 03:00) y solo los tickets **canjeados**. Anular la línea en el TPV devuelve el ticket. |
| M-D6 | Existe el tipo `bono` (N consumiciones en un plazo), preparado pero **sin lanzar**. |
| M-D7 | No se envían mensajes automáticos a los clientes (ni de alta ni de caducidad). |
| M-D8 | Los costes del té y del café no van en la migración (repositorio público, R-D13): se ponen en el panel. |

## Fases

| Fase | Qué | Estado |
|---|---|---|
| M1 | Base de datos: planes, membresías, cafés, trigger de cobro, `create_ticket`, funciones del TPV, del socio y del admin | Probada en PRUEBAS dentro de una transacción (2026-12-04): alta al cobrar, 04/12 → 02/01/2027, bloqueo sin socio, franja y días, 1 al día, cambio de café, canje a 0 €, anular y recanjear, caducada, solapada, renovación encadenada, cancelar, permisos de socio y `anon` |
| M2 | Pantallas: tarjeta «Mi membresía», barra «Socio» en la cuenta del TPV (socio, café socio, vender membresía), cafés en el pedido desde la mesa, Panel → Membresías | Programada (2026-12-04), pendiente de probar en la web de PRUEBAS |
| M3 | Promos para acompañar el café e informe de membresías | Sin empezar (segunda entrega) |

## Historial

- **2026-12-04** — M1 y M2 programadas en la rama `membresias`. Pruebas de la base de datos en PRUEBAS sin dejar datos.
