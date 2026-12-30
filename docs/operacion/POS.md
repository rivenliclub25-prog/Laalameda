# POS del bar: propuesta y decisiones

Este documento es la especificación viva de la **fase POS** de la web de La Alameda: pedidos de socios desde la mesa, pedidos y ventas que registra el camarero, cobros y registro de ventas para el panel. Complementa a `CONTEXT.MD` y `TICKETS.md`: léelos antes.

**Cómo se usa este documento:**

- Las decisiones se gestionan en la sección **«Registro de decisiones»**. Cada una tiene un estado: 🟡 Pendiente, 🟢 Decidida o ⚪ Pospuesta.
- Al decidir algo se anota la decisión y la fecha. Si cambia la propuesta, se actualizan las secciones afectadas y se apunta en el **Historial** (al final).
- No se programa ninguna fase hasta que estén 🟢 las decisiones de las que depende (ver «Fases»).

Última actualización: 2026-11-23 · Estado: **POS en producción** (publicado el 2026-11-02). Mejoras del TPV A y B en producción desde el 2026-11-10. **Entrega C (imprimir la cuenta antes de cobrar) en producción desde el 2026-11-23.** P7 (puesta en marcha) sigue abierta por sus pendientes. Los cambios se hacen con el flujo de `ENTORNOS.md` (rama → `staging` → `main` con aprobación).

---

## 1. Punto de partida

### Fuentes de verdad

- **Base de datos:** los archivos `.sql` del repositorio (`schema.sql`, `admin.sql`, `tickets.sql`, `promos-clasico.sql`) describen la base de datos real de Supabase.
- **Carta y promos:** hoy están en `src/data/` (`site.ts`, `promos.ts`, `prices.generated.ts`). **Se migran a Supabase y a partir de ahí todo se gestiona desde Supabase y el panel.** El Excel ya no se usa.
- **Correo:** Supabase ya envía el correo de confirmación a los clientes. El registro de socios nuevos en el bar ya no está bloqueado (hay que actualizar el «Pendiente» de `CONTEXT.MD`).

### Arquitectura actual

SPA con Vite 5, React 18, TypeScript y Tailwind, router propio por hash, despliegue en GitHub Pages con Actions desde `main`. **No hay servidor propio**: la lógica sensible vive en Supabase (Postgres con RLS y RPC `security definer`). El POS sigue ese patrón: el navegador pide y la base de datos decide.

| Área | Estado |
|---|---|
| Club (auth, perfil, borrado, correo de confirmación) | Hecho y publicado |
| Roles (`role` admin, permiso `es_camarero`, `protect_role`) | Hecho |
| Tickets T1–T4 | Hecho y publicado el 2026-10-25 |
| Tickets T5 (bienvenida, cumpleaños) | Pendiente, independiente del POS |
| Carta y promos | En el código (`src/data/`). **Se migran a Supabase en P1** |
| Productos, mesas, cuentas, ventas en BD | No existe. Solo los huecos `sale_id` e `importe_descuento_centimos` en `tickets` |

### Qué precios se migran

Se migran **los precios que hoy ve el cliente en la web**, aunque alguno esté mal: se corregirán después desde el panel.

- Carta: los de `prices.generated.ts` (son los que se aplican al cargar; los escritos en `site.ts` están obsoletos y no se usan).
- Promos: los de `prices.generated.ts`, salvo las marcadas `fixedPrice` (El Clásico), que usan el de `promos.ts`.
- Precios que conviene revisar en el panel tras migrar: el Cañón (31 cl) cuesta 2 €, lo mismo que la Caña (25 cl).

### Qué se reutiliza

- **Seguridad y roles:** `AuthProvider` (`isAdmin`, `esCamarero`), `CamareroRoute`, `AdminRoute`, `is_admin()`, `is_camarero()`, códigos de error estables y su traducción (`ticketErrors.ts`).
- **Patrón atómico de `redeem_ticket`** (`update … where estado = … returning`) para cobrar sin duplicados.
- **Tiempo real con reconexión y sondeo de respaldo** (`subscribeMyTickets`).
- **Jornada del bar:** `_jornada_fecha`, `_cierre_jornada`, `app_settings`.
- **Registro de eventos:** `ticket_events` como modelo de `pos_events`.
- **Interfaz:** pestañas de `#/admin`, `PromosSection` (se amplía), `Switch`, `Modal`, `FormControls`, `feedback.ts`, lector `qr-scanner` de `CanjearPage`, `QRPage` y `qrcode.react`, barras de `StatsSection`, CSV seguro de `SociosSection`.

### Obsoleto: se eliminará más adelante

No se borra nada ahora. Cuando la carta y las promos lean de Supabase y estén publicadas y estables, se hace una fase de limpieza (**L**, ver «Fases»):

- `src/data/prices.generated.ts`, y los precios escritos en `site.ts` y `promos.ts`.
- Los datos de carta y promos de `site.ts` y `promos.ts`. Los sustituye la copia de respaldo generada desde Supabase (D11). Se quedan en el código los textos de la web que no son carta ni promos (D13).
- ~~`scripts/sync-prices.mjs`, `scripts/publish-prices.ps1`, `Actualizar precios.bat` y las dependencias `fflate` y `fast-xml-parser`.~~ **Retirados el 2026-11-07** (`ENTORNOS.md`, E0).
- `GUIA-EDICION.md`: «pulsa Publish» y el flujo de Bolt. (Lo relativo al Excel y a editar carta y promos en el código ya se quitó el 2026-11-07.)
- En `TICKETS.md`: las menciones a «las promos se pintan desde `promos.ts`». (La del script de precios en `CONTEXT.MD` ya se quitó.)

---

## 2. Registro de decisiones

### Decididas

#### D1 — Facturación
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** el POS **no emite tickets fiscales**. Todo se guarda internamente para la gestión del bar. El ticket fiscal, si hace falta, sigue fuera del sistema.
- **Consecuencia:** no aplica VERI\*FACTU al POS. Aun así, las ventas se diseñan inmutables (sin borrados; las correcciones son devoluciones).

#### D2 — Fuente de los precios
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** se migran a Supabase los precios y las promos de `src/data/` y **a partir de ahí todo se gestiona desde Supabase y el panel**. El Excel deja de usarse.
- **Consecuencia:** el panel debe permitir editar productos, precios y promos (P1). Esto **sustituye** la decisión de `TICKETS.md` «las promos siguen pintándose desde `promos.ts`» y la de «sin precios en `promotions`»: era la migración ya prevista allí.

#### D3 — Cuenta por mesa
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** cuenta por mesa, con cobro al final.

#### D4 — Quién pide desde la mesa
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** solo los **socios del club** pueden pedir desde la web en la mesa. Si un cliente no quiere hacerse socio, **el camarero registra el pedido desde su panel** en la cuenta de esa mesa, sin cliente asociado (`user_id = null`). No se crean usuarios ficticios.

#### D5 — Pagos
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** los pagos **no se conectan** al POS. Cuando el cliente ha pagado, el camarero **marca la cuenta como pagada**, y en ese momento se registra la venta.
- **Mesas:** se crean y se gestionan desde el panel (nombre y QR), así que no hace falta fijar ahora cuántas hay.
- **Queda abierto:** si al marcar «pagada» se apunta el método (ver D12).

#### D6 — Barra y cocina
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:**
  - **Se pide también en barra:** el camarero registra la venta en su panel aunque el cliente no sea del club.
  - **Hoy no hay cocina, pero la habrá:** se usan solo los estados mínimos y el modelo se deja preparado para añadir «en preparación» y «listo» sin rehacer nada.

#### D7 — Anular y devolver
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** el camarero puede anular líneas no cobradas, con motivo. Solo el admin puede devolver una venta cobrada, con motivo. Todo queda en `pos_events`.

#### D8 — Rama de trabajo
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** nueva rama **`pos`** creada desde `main` actualizado (`git pull`). Todo el POS se hace ahí.
- **Nota:** no se publica nada en `main` hasta después del 2026-11-01 (inauguración / Halloween del sábado 31).

#### D9 — Las promos en las ventas
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** usar una promo es una **línea de la cuenta con un tipo**: `pack`, `obsequio` o `sorteo`. Su importe es el que tenga configurado la promo (puede ser 0).
- **Consecuencia:** la promo guarda su tipo y su precio en `promotions`. Ver la sección 5.

#### D10 — Revisión de precios
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** se migran los precios tal y como están en `src/data/`. Los errores se corrigen después desde el panel.

#### D11 — Copia de respaldo de la carta
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** la web **lleva una copia de la carta y las promos** para mostrarla si Supabase no responde.
- **Cómo se hará (detalle de P1):**
  - **Copia dentro de la web:** al desplegar, GitHub Actions lee la carta y las promos de Supabase (son públicas, basta la clave anon) y las guarda en el build como un archivo de respaldo. Si Supabase no responde en el build, se reutiliza la copia del despliegue anterior y el build no falla.
  - **Copia en el navegador:** cada vez que la web carga bien la carta, la guarda en el navegador. Si después Supabase no responde, se usa la más reciente de las dos copias.
  - Mientras se muestra una copia, un aviso discreto indica que los precios pueden no estar al día y se reintenta en segundo plano.
  - La copia solo sirve para **ver** la carta. Pedir desde la mesa y vender en el POS siempre necesitan Supabase, porque el precio lo pone la base de datos.
- **Pendiente de concretar en el plan de P1:** si se añade un despliegue automático diario (gratis en GitHub Actions) para que la copia del build no se quede vieja tras cambiar precios en el panel.

#### D12 — Método de pago
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:** al marcar la cuenta como pagada, **el camarero indica el método de pago**: «Efectivo», «Tarjeta» u «Otro». No se conecta a nada; solo se guarda, para cuadrar la caja al cierre de la jornada.

#### D13 — Qué se migra a Supabase
- **Estado:** 🟢 Decidida (2026-10-28)
- **Decisión:**
  - **Se migra:** los **productos** de la carta (con sus categorías, descripción, recomendado y orden), sus **precios** y las **promos** (con sus franjas, textos, contenidos, horarios, precio, tipo, visibilidad y exclusivas).
  - **Se queda en la web (en el código):** todo lo demás: portada, historia, experiencia, galería, reseñas, terraza, datos de contacto y QR.

### Pospuestas

| Id | Tema | Por qué se pospone |
|---|---|---|
| P-1 | Pago dividido («pagar lo mío») | El modelo lo permite (cada línea guarda quién la pidió); no hace falta ahora |
| P-2 | Propinas | No pedido |
| P-3 | Inventario y agotados automáticos | El interruptor manual «disponible» basta al principio |
| P-4 | Cocina: estados «en preparación» y «listo», pantalla e impresión de comandas | Cuando haya cocina (D6) |
| P-5 | Modificadores estructurados (bravas/alioli, tipo de café) | Un campo de notas basta al principio |
| P-6 | Tickets T5 (bienvenida, cumpleaños) | Independiente del POS |
| P-7 | Copias de seguridad (plan de Supabase o exportación periódica) | Antes de la puesta en marcha (P7) |
| P-8 | Migrar a Supabase los demás textos de la web | Se quedan en el código (D13) |
| P-10 | Publicación automática diaria para renovar la copia de la carta | Descartada de momento (2026-10-28): basta la copia al publicar y la del navegador |
| P-9 | Más métodos de pago (por ejemplo, Bizum por separado) | Basta «Otro» de momento (D12) |

---

## 3. Flujo operativo

**Idea central:** se modela la **cuenta de la mesa** (D3), no el pedido suelto. Cada ronda añade líneas a la cuenta abierta.

### Socio en la mesa
1. Escanea el QR de la mesa (`#/mesa?m=<token>`) y ve la carta con precios y las promos disponibles.
2. Si no tiene sesión, inicia sesión o se registra y vuelve a la mesa (como el flujo actual de promos).
3. Añade productos o promos al carrito y envía la ronda.
4. La ronda se suma a la cuenta abierta de la mesa y el socio ve su estado en tiempo real.

### Cliente no socio
- Ve la carta pero no puede pedir desde la web; la página le invita a hacerse socio.
- Pide al camarero, que lo registra desde su panel en la cuenta de la mesa sin cliente asociado (D4).

### Camarero (`#/pos`)
- **Mesas:** lista de cuentas abiertas, con aviso sonoro cuando llega una ronda web.
  - Acepta la ronda web (control humano contra pedidos falsos) y la marca como servida.
  - Añade líneas a mano (para socios o no socios) y anula líneas con motivo.
  - Marca la cuenta como **pagada** cuando el cliente ha pagado (D5).
- **Barra:** venta rápida. Añade productos y marca pagada en una sola acción. Es una cuenta sin mesa.
- **Promos:** las añade como líneas; si la promo es de club, escanea o teclea el ticket del socio (sección 5).
- **Eventos** (pestaña nueva, `EVENTOS.md` EV3): cuentas de eventos con precio cerrado; cobra cada plazo (señal, resto) con un botón y añade extras a precio de carta. No anula plazos ni cancela la cuenta (eso va por Panel → Eventos).

### Admin (`#/admin`)
- **Carta y promos:** edita productos, precios, disponibilidad y promos (P1).
- **Mesas:** crea mesas, las renombra, las desactiva e imprime sus QR.
- **Ventas:** lista de ventas, devoluciones con motivo, cierre de jornada e informes.

### Ciclo de vida

- **Línea:** `pendiente` (enviada por el socio) → `aceptada` → `servida`, o `anulada`. Las líneas que añade el camarero nacen `aceptada`. Cuando haya cocina se añadirán `en_preparacion` y `lista` entre `aceptada` y `servida` (P-4).
- **Cuenta:** `abierta` → `pagada`, o `cancelada` si se cierra sin nada servido.
- **La venta nace solo al marcar la cuenta como pagada**, en la misma transacción. Una cuenta abierta nunca cuenta como ingreso.

---

## 4. Modelo de datos

**Un único modelo para la mesa y la barra:** una venta de barra es una cuenta con `origen = 'barra'`, sin mesa ni socio, que se crea y se marca pagada en la misma RPC. La lógica de precios, cobro y registro existe una sola vez.

### Carta y promos (P1)

| Tabla | Para qué | Campos clave |
|---|---|---|
| `menu_categories` | Pestañas de la carta | `id` (`cafeteria`, `cervezas`…), `nombre`, `orden` |
| `products` | Productos de la carta | `id` (slug estable), `categoria_id`, `nombre`, `descripcion`, `precio_centimos`, `recomendado`, `activo` (sale en la carta), `disponible` (agotado hoy), `orden`, separadores de sección si hacen falta |
| `promo_segments` | Franjas de promos | `id` (`mananas`, `noche`…), `nombre`, `publico`, `orden` |
| `promotions` (ampliada) | Promos | Lo que ya tiene **más**: `tipo` (`pack`, `obsequio`, `sorteo`), `precio_centimos`, `descripcion`, `contenidos`, `personas`, `texto_horario`, `visible_hasta`, `exclusiva`, `orden` |
| `promotion_segments` | Promo ↔ franja | `promo_id`, `segment_id` |
| `promotion_items` | Contenido real de la promo | `promo_id`, `product_id`, `cantidad`. Sirve para calcular el precio normal y el descuento |

### Mesas, cuentas y ventas (P2–P3)

| Tabla | Para qué | Campos clave |
|---|---|---|
| `mesas` | Mesas y su QR | `id`, `nombre` («Terraza 3»), `token` aleatorio, `activa` |
| `orders` (la cuenta) | Lo que se debe | `origen` (`mesa`/`barra`), `mesa_id` (nulo en barra), `estado`, `abierta_por`, `jornada`, `client_request_id` único |
| `order_items` | Líneas | **o** `product_id` **o** `promo_id` (exactamente uno), copia del nombre y del precio unitario, `tipo_linea` (`producto`, `pack`, `obsequio`, `sorteo`), `cantidad`, `notas`, `pedido_por` (socio, nulo si no es socio), `añadida_por` (camarero, nulo si es web), `estado`, `ticket_id` (nulo), `descuento_centimos` |
| `sales` | Venta cobrada, inmutable | `order_id` **único**, `bruto`, `descuentos`, `total`, `metodo` (`efectivo`, `tarjeta`, `otro`; D12), `cobrado_por`, `cobrado_at`, `jornada` |
| `sale_refunds` | Devoluciones (solo admin) | `sale_id`, `importe`, `motivo`, `por`, `at` |
| `pos_events` | Trazabilidad | Como `ticket_events`: abrir, añadir, aceptar, servir, anular, pagar, devolver |

### Reglas

- Dinero en céntimos (enteros) y horas en `Europe/Madrid`, como en los tickets.
- El navegador **solo envía el `product_id` o `promo_id` y la cantidad**. El precio lo pone la base de datos al añadir la línea y queda copiado: si después cambia el precio en el panel, las cuentas y ventas no cambian.
- El total lo calcula la RPC que marca la cuenta como pagada.
- Sin duplicados: `client_request_id` único, `update … where estado = 'abierta' returning` y `unique(order_id)` en `sales`.
- Las ventas no se borran ni se editan; las correcciones son devoluciones.
- RLS:
  - Carta, promos y franjas: las lee cualquiera; solo los admins las cambian.
  - Cuentas: el socio solo lee las cuentas en las que tiene líneas suyas; los camareros y admins leen todas.
  - Nadie escribe directamente en cuentas, líneas ni ventas: todo por RPC con códigos de error estables.
- Los estados son `text` con `check`, para poder añadir los de cocina después (D6).
- Archivos SQL nuevos: `supabase/catalogo.sql` (P1) y `supabase/pos.sql` (P2 en adelante), comentados y con pruebas manuales como `tickets.sql`. Los existentes no se tocan salvo `create or replace` imprescindible.

---

## 5. Promos y tickets en las ventas

- **Cada promo tiene un tipo y un precio** (D9), configurables desde el panel:
  - `pack`: precio cerrado (por ejemplo, Pack Partido 9 €).
  - `obsequio`: normalmente 0 € (por ejemplo, Chupito disfrazado).
  - `sorteo`: normalmente 0 € (por ejemplo, Ronda gratis + sorteo).
- **Usar una promo es añadir una línea de ese tipo a la cuenta**, con el importe configurado.
- **Si la promo es de club (`solo_club = true`), la línea exige un ticket válido del socio:**
  - Desde la mesa: al enviar la ronda se usa el ticket disponible del socio o se crea.
  - Desde el POS: el camarero escanea o teclea el código del ticket (se reutiliza el lector de `#/canjear`).
  - Si no es de club (por ejemplo, un sorteo que registra el camarero para la mesa ganadora), no hace falta ticket.
- **El ticket se canjea al aceptar la línea.** `redeem_ticket` se refactoriza en una función interna compartida: límites, caducidad, canje único y «nadie canjea un ticket propio» siguen existiendo una sola vez.
- Se rellenan `tickets.order_item_id` (nuevo) y `tickets.sale_id` (con FK al pagar).
- **Descuento calculado por el servidor:** precio normal del contenido (`promotion_items`) menos el precio de la promo. Se guarda en la línea y en `tickets.importe_descuento_centimos`. Si la promo no tiene contenido definido, el descuento queda vacío.
- Se mantienen todas las reglas de `TICKETS.md`: activar o desactivar promos, límites por ventana, canje único y solo camareros canjean.

---

## 6. Arquitectura y costes

- Se mantiene todo: frontend estático en Pages, y Supabase para auth, BD, RPC y Realtime. Sin servidor nuevo ni dependencias de pago.
- **Copias de seguridad:** con datos de ventas importan. Revisar qué incluye el plan gratuito de Supabase frente a Pro (unos 25 $/mes) o hacer exportaciones periódicas (P-7).
- **Conexión:** el POS depende de la red y de Supabase; la carta tiene copia de respaldo (D11). Comprobar la wifi del bar antes de P7.

---

## 7. Fases

| Fase | Contenido | Depende de | Hecha cuando… |
|---|---|---|---|
| **P0** Decisiones | Este documento | — | ✅ Hecha (2026-10-28) |
| **P1** Carta y promos en Supabase | `catalogo.sql` (tablas, RLS y migración de productos, precios y promos de `src/data/`); la web lee la carta y las promos de Supabase, con copia de respaldo en el build y en el navegador; el panel edita productos, precios, disponibilidad y promos | D2, D8, D11, D13 | La web se ve igual que antes; cambiar un precio en el panel se ve en la web; sin Supabase la carta se ve con aviso; pasan las pruebas SQL de RLS |
| **P2** Venta en barra | `pos.sql` (cuentas, líneas, ventas, eventos); `#/pos` con venta rápida; marcar pagada con método de pago; pestaña «Ventas» en el panel | P1, D12 | Doble toque = 1 venta; un no camarero da error; un precio manipulado en el navegador se ignora |
| **P3** Cuentas de mesa | Mesas en el panel con QR; abrir y añadir a la cuenta desde el POS (socio o no socio); servir; anular línea; marcar pagada; devolución (admin) | P2 | Cancelaciones y devoluciones no suman ingresos; todo queda en `pos_events` |
| **P4** Pedido del socio desde la mesa | `#/mesa`, carrito, envío de ronda, aviso en tiempo real al POS, aceptar | P3 | Una ronda llega al POS en menos de 5 s; un socio no ve cuentas ajenas; un no socio no puede pedir |
| **P5** Promos y tickets en las ventas | Líneas de promo con tipo, ticket obligatorio en las de club, canje compartido, descuento calculado | P3 (P4 para la mesa) | El mismo ticket no se aplica dos veces; los límites se respetan |
| **P6** Panel | Cierre de jornada, informes por producto, camarero y socio, CSV | P2+ | Los totales cuadran con ventas menos devoluciones |
| **P7** Puesta en marcha | Pruebas en móvil, tablet y PC; una jornada piloto | Todo, P-7 | Una noche real sin descuadres |
| **L** Limpieza | Eliminar lo obsoleto (sección 1) | P1 publicada y estable | El build no usa nada de `src/data/` para carta ni promos |

**Primera tarea:** P1. Todo lo demás depende de que la base de datos conozca los productos, las promos y sus precios con un identificador estable.

**Forma de trabajar** (como en `TICKETS.md`):
- Al empezar cada fase, `git pull` y mezclar `main` en `pos`.
- Proponer el plan de archivos de la fase y esperar aprobación antes de escribir código.
- Pausa al final de cada fase para probar.
- Actualizar este documento y la sección «Estado actual» de `CONTEXT.MD`.

---

## 8. Plan de P1: carta y promos en Supabase

**Estado:** 🟢 Aprobado (2026-10-28). Revisado contra el código de `main` (`35d85f0`).

### Qué usa hoy la carta y las promos

- `src/data/site.ts`: 9 pestañas de carta, 67 productos y 4 separadores de sección en Copas (Ginebras, Rones, Whisky, Otros). El resto de `site.ts` (contacto, reseñas, experiencia…) **no se toca** (D13).
- `src/data/promos.ts`: 7 franjas y 15 promos (13 originales y 2 de El Clásico). Solo 3 promos indican qué productos de la carta llevan (`regularProducts`), que es lo que pinta la etiqueta «En promo» en la carta.
- `src/data/prices.generated.ts`: los precios que se aplican de verdad.
- Lo leen `MenuSection.tsx`, `PromotionsSection.tsx` y `ClubPage.tsx` (`findPromotion`).
- La tabla `promotions` ya existe (de `tickets.sql`) con interruptor, horario y límites. **Los horarios de la base de datos coinciden con los de `promos.ts`**, así que no hay conflicto al unificarlos.

### P1 se divide en dos partes, con pausa entre ellas

- **P1a — Base de datos, migración y web leyendo de Supabase.** Sin cambios visibles: la web debe verse exactamente igual.
- **P1b — Edición desde el panel.** Pestaña «Carta» y editor de promos ampliado.

### P1a — Archivos

**Nuevos:**

- **`supabase/catalogo.sql`** (lo ejecutas tú en el SQL Editor, como `tickets.sql`):
  - Tablas nuevas: `menu_categories`, `menu_sections` (los separadores de Copas), `products`, `promo_segments` (franjas), `promotion_segments` (promo ↔ franja) y `promotion_items` (qué productos lleva una promo).
  - **`promotions` se amplía** con: `publicada` (si se ve en la web), `tipo` (`pack`, `obsequio`, `sorteo`), `precio_centimos`, `descuento_pct` (la etiqueta «-29 %» actual), `descripcion`, `contenidos`, `personas`, `texto_horario`, `mensaje_reserva` (WhatsApp), `visible_hasta`, `exclusiva` y `orden`. No se toca nada de lo que ya tiene.
  - `products` y `promotions` guardan `updated_at` y `updated_by` (quién cambió un precio y cuándo).
  - RLS: cualquiera lee; solo los admins escriben.
  - Función **`catalogo()`**: devuelve toda la carta y las promos publicadas en **una sola petición**. La usan la web y la copia de respaldo, así las dos tienen siempre la misma forma.
  - **Migración de datos** con los productos, precios y promos de `src/data/` (los precios de `prices.generated.ts`; El Clásico con los de `promos.ts`). Se puede ejecutar varias veces: **nunca pisa lo que el bar haya cambiado** en el panel (interruptor, horarios, límites ni precios ya migrados).
  - Bloque comentado de pruebas manuales (un socio no puede cambiar precios, sin sesión se lee la carta, etc.).
- **`scripts/catalog-snapshot.mjs`**: genera la copia de respaldo `public/catalogo.json` llamando a `catalogo()` con la clave pública.
  - Si Supabase no responde, descarga la copia de la web publicada; si tampoco, deja la que haya. **Nunca hace fallar la publicación.**
- **`public/catalogo.json`**: la primera copia, generada después de ejecutar `catalogo.sql`.
- **`src/nucleo/catalogo/catalog.ts`**:
  - Tipos de la carta y las promos (sustituyen a los de `site.ts` y `promos.ts` para estos datos).
  - Hook **`useCatalog()`**: pide `catalogo()` a Supabase; si falla, usa la copia más reciente entre la del navegador y `catalogo.json`, avisa y reintenta en segundo plano. Cuando carga bien, guarda la copia en el navegador.
  - Las funciones de `promos.ts` trasladadas: visibilidad, exclusivas, «Promos de hoy», formato de precios, `findPromotion`. **Los horarios se calculan en hora de Madrid**, no en la del móvil como ahora.

**Modificados:**

- `MenuSection.tsx`, `PromotionsSection.tsx` y `ClubPage.tsx`: leen de `useCatalog()` en lugar de `src/data/`. Mientras carga, el mismo esqueleto visual que la web; si se usa la copia, el aviso con el componente `Notice` que ya existe.
- `.github/workflows/deploy.yml`: un paso «Generar copia de la carta» antes del build. **Sin publicación automática diaria** (decidido): la copia de la web se renueva en cada publicación y la del navegador cada vez que la carta carga bien.
- `package.json`: script `catalog-snapshot`.
- `CONTEXT.MD` («Estado actual») y este documento.

**No se tocan en P1:** `src/data/` (se borra en la fase **L**), los scripts del Excel, los tickets y su SQL.

### P1b — Archivos

- **Nuevos:**
  - `src/areas/gestion/carta/admin/CartaSection.tsx`: pestaña **«Carta»** del panel (`#/admin?seccion=carta`). Categorías y separadores (crear, renombrar, ordenar, ocultar) y productos por categoría con precio en €, disponible hoy, sale en la carta, recomendado, orden (subir y bajar), editar y crear productos.
  - `src/nucleo/catalogo/adminCatalog.ts`: lecturas y escrituras del panel.
- **Modificados:**
  - `src/areas/gestion/carta/admin/PromosSection.tsx`: gestión de franjas (crear, renombrar, ordenar, ocultar) y el editor actual se amplía con publicada, tipo, precio, descuento %, textos, contenidos, personas, franjas, «visible hasta», exclusiva y los productos que lleva. Se añade **«Nueva promo»**.
  - `AdminPage.tsx`: la pestaña nueva.
- **Categorías, separadores y franjas también se editan desde el panel** (decidido): crear, renombrar, ordenar y ocultar. Van en la pestaña «Carta» (categorías y separadores) y en «Promos» (franjas).

### Cómo se comprueba

- El SQL se prueba antes en PGlite, como `tickets.sql`, incluidas varias ejecuciones seguidas.
- `npm run typecheck`, `npm run lint` y `npm run build` sin errores.
- **P1a:** la web local con Supabase se ve igual que la publicada (carta, precios, «Promos de hoy», «En promo», botones de ticket); con Supabase desconectado se ve la copia con el aviso.
- **P1b:** cambiar un precio o apagar un producto en el panel se ve en la web al recargar; un socio normal no puede cambiar nada (`permission denied`).

### Orden de puesta en marcha

1. Rama `pos` desde `main` actualizado.
2. Tú ejecutas `catalogo.sql` en Supabase. No cambia nada visible: la web publicada sigue leyendo `src/data/`.
3. Se genera `public/catalogo.json` y se prueba P1a en local.
4. **No se publica en `main` antes del 2026-11-02** (inauguración y Halloween el sábado 31).
5. Las promos de Halloween se migran igualmente; con `visible_hasta` pasado, no se ven.

### Estado de P1a (2026-10-28): ✅ cerrada

- Rama `pos` creada desde `main` (`35d85f0`). Código en la rama; **nada publicado** (no antes del 2026-11-02).
- Hecho según el plan: `supabase/catalogo.sql`, `scripts/catalog-snapshot.mjs`, `public/catalogo.json`, `src/nucleo/catalogo/catalog.ts`; `MenuSection`, `PromotionsSection` y `ClubPage` leen del catálogo; paso «Generar copia de la carta» en `deploy.yml`; script `catalog-snapshot` en `package.json`.
- **Decisiones al implementar** (aprobadas el 2026-10-28):
  - **Tipos:** todas las promos `pack`, salvo «Ronda gratis + sorteo» (`sorteo`) y «Chupito disfrazado» (`obsequio`, con su precio de 1 €).
  - **Sin sesión solo se lee lo publicado:** promos con `publicada`. Se aplica igual a productos (`activo`), categorías, separadores y franjas (`visible`), que se añaden para poder ocultarlos en P1b.
    - Se sustituye la política «Todos ven las promos» de `tickets.sql`.
    - `promos_estado()` solo devuelve promos sin publicar a los admins.
  - **Primera carga:** si el navegador tiene copia, se pinta al instante y sin aviso; el aviso solo sale si Supabase falla.
  - **«Promos de hoy»** se calcula con el horario de la base de datos (el mismo de `promo_activa()`), en hora de Madrid.
  - **Migración de datos una sola vez**, con la marca `p1a-carta-y-promos` en `catalogo_migraciones`. Volver a ejecutar el archivo recrea tablas, funciones y permisos, pero no toca datos (tampoco vuelve a crear lo que se haya borrado).
  - **La pestaña «Promos» de la carta** sigue en el código: es una vista, no una categoría.
- **Verificación:**
  - 26 pruebas de SQL en PGlite (lectura pública, permisos de socio y admin, segunda ejecución sin pisar cambios, tickets funcionando).
  - Comparación automática entre `src/data` y `catalogo()`: **todo idéntico** (pestañas, 67 productos con precios formateados, separadores, 15 promos, 7 franjas, «En promo», y visibilidad y «Promos de hoy» en 344 momentos de dos semanas).
  - typecheck, lint y build sin errores.
- **Cierre (2026-10-28):**
  - `catalogo.sql` ejecutado en Supabase.
  - `public/catalogo.json` regenerado desde Supabase: mismos datos que en PGlite; solo cambia que las fechas vienen en UTC.
  - El usuario probó en local: se ve igual que la web publicada y la copia de respaldo funciona.
  - Arreglo menor: al elegir la copia más reciente, `catalog.ts` compara fechas reales, no texto.

### Estado de P1b (2026-10-28): ✅ cerrada

- **Decisiones del usuario al aprobar P1b:**
  - **Los productos se identifican con un código numérico que se incrementa solo** (1, 2, 3…). El resto con las recomendaciones:
  - Agotado: etiqueta «Agotado» en la carta, que se quita a mano.
  - Sin botón de borrar: las cosas se ocultan.
  - Las promos nuevas nacen sin publicar y apagadas.
  - El texto del ticket (`descuento_texto`) se actualiza solo con los contenidos.
  - Categorías, franjas y promos nuevas siguen con identificador de texto, creado a partir del nombre.
- **`supabase/catalogo-codigos.sql`** (nuevo, una sola vez, con la marca `p1b-codigos-productos`):
  - Numera los 67 productos del 1 al 67 en el orden de la carta (1 = Solo, 67 = Zumo) y actualiza a la vez `promotion_items`.
  - El código pasa a ser `products.id` (`generated by default as identity`): los productos nuevos reciben el siguiente número.
  - Va después de `catalogo.sql`, que se puede seguir ejecutando sin problemas.
- **Panel:**
  - Pestaña **«Carta»** (`CartaSection.tsx`): categorías y separadores (crear, renombrar, ordenar, ocultar) y productos (precio en la propia fila, «En carta», «Disponible», recomendado, orden, editar, crear con código automático).
  - **«Promos»** ampliada: gestión de franjas, orden y estado «Publicada» en la lista, «Nueva promo», y editor con todo lo que se ve en la web (publicada, tipo, precio, descuento %, textos, contenidos, personas, horario mostrado, WhatsApp, franjas, visible hasta, exclusiva y productos que lleva), además del horario y los límites de los tickets.
  - Lecturas y escrituras en `src/nucleo/catalogo/adminCatalog.ts`.
- **Web:** etiqueta «AGOTADO» y precio tachado en la carta cuando un producto no está disponible. `catalog.ts` admite códigos numéricos.
- **Verificación:**
  - PGlite: 6 pruebas de la conversión a códigos y 25 de las escrituras del panel (admin sí, socio no; lo publicado u oculto se refleja en `catalogo()`).
  - La comparación con `src/data` sigue idéntica con los códigos numéricos.
  - typecheck, lint y build sin errores.
- **Cierre (2026-10-28):**
  - `catalogo-codigos.sql` ejecutado en Supabase; productos del 1 al 67.
  - `public/catalogo.json` regenerado con los códigos.
  - El usuario probó el panel: todo correcto.
  - **Mejora pedida al cerrar:** con un menú o ventana abierta, el fondo ya no se desliza (`src/plataforma/lib/useScrollLock.ts`). Se aplica al menú móvil, `Modal`, reservar, borrar cuenta, la pantalla de resultado de canjear y «¡Canjeado!».

### Estado de P2 — venta en barra (2026-10-28): ✅ cerrada

- **Plan aprobado con las recomendaciones:**
  - En el TPV se venden los productos que salen en la carta; los agotados salen en gris y la base de datos los rechaza (`PRODUCTO_AGOTADO`).
  - Sin anulación en P2: las devoluciones son de P3 y solo las hace el admin.
  - Sin notas en barra: quedan para P3.
  - Se cobra con un toque: método de pago y «Cobrar X €», sin confirmación aparte.
- **`supabase/pos.sql`:**
  - Tablas `orders`, `order_items` (producto o promo, con copia del nombre y del precio; huecos para P3–P5), `sales` (nº de venta legible, una por cuenta, **inmutables por trigger**: solo se permite poner a null quién cobró si se borra esa cuenta) y `pos_events`.
  - RLS: leen camareros y admins; nadie escribe directamente.
  - RPC `pos_venta_barra(items, metodo, client_request_id)`:
    - Solo camareros.
    - El precio sale de `products`, y se agrupan las líneas del mismo producto.
    - Crea la cuenta, las líneas, la venta y el evento en una sola operación.
    - Un mismo `client_request_id` devuelve la venta ya creada (`repetida: true`).
- **Web:**
  - **`#/pos`** (`PosPage.tsx`, protegido con `CamareroRoute`):
    - Categorías, buscador por nombre o código y cuadrícula de productos.
    - Pedido con − y +, método de pago y «Cobrar X €»; pantalla verde «Venta registrada nº N» con sonido.
    - Últimas ventas.
    - En el móvil, el pedido es una barra fija abajo que se despliega.
    - El mismo `requestId` se reutiliza hasta que el cobro sale bien.
  - Pestaña **«Ventas»** del panel (`VentasSection.tsx`): total cobrado, por método y ticket medio, y lista de ventas con sus líneas.
  - Enlace «TPV barra» en *Mi cuenta*, el menú móvil y la franja de camarero de Mi perfil.
  - `src/areas/operacion/tpv/pos.ts`; códigos de error nuevos en `ticketErrors.ts` (incluyen el nombre del producto cuando viene en el error).
- **Verificación:** 24 pruebas de SQL en PGlite (doble toque = 1 venta, no camarero = error, precio manipulado ignorado, agotado, cantidades, venta vacía, método, sin cuentas a medias, permisos de lectura y escritura, ventas inmutables, borrar la cuenta de un camarero), además de typecheck, lint y build.
- **Cierre (2026-10-28):** `pos.sql` ejecutado en Supabase y TPV probado por el usuario.
- **Ventas de prueba:** se están haciendo ventas de prueba en la base de datos real. Antes de la puesta en marcha (P7) se dará un SQL de limpieza de un solo uso: borra ventas, cuentas, líneas y eventos de prueba y reinicia la numeración (la primera venta real será la nº 1), sin tocar carta, promos, socios ni tickets.

### Estado de P3 — cuentas de mesa (2026-10-28): ✅ cerrada

- **Plan aprobado con las recomendaciones:**
  - Las líneas que añade el camarero van sin socio (D4).
  - Se puede anular lo servido, con motivo.
  - Una cuenta solo se cancela si no queda nada servido.
  - Se puede cambiar de mesa; juntar mesas queda para más adelante.
  - Las devoluciones pueden ser parciales, varias hasta el total.
  - Dividir la cuenta sigue pospuesto (P-1).
- **`supabase/pos-mesas.sql`:**
  - Tabla `mesas` con un `token` aleatorio de 16 caracteres para el QR (`#/mesa?m=…`, P4).
  - `orders.mesa_id`, con una regla de mesa según el origen y **una sola cuenta abierta por mesa** (índice único parcial).
  - `sale_refunds` (inmutable) y `pos_solicitudes` (protección contra duplicados). `pos_events` admite `mesa_cambiada`.
  - **RPC del camarero:** `pos_abrir_mesa`, `pos_anadir_lineas` (con notas, precio desde la BD, idempotente), `pos_servir_lineas`, `pos_anular_linea`, `pos_cobrar_cuenta` (sin anuladas; si ya está cobrada devuelve la venta), `pos_cancelar_cuenta` y `pos_cambiar_mesa`.
  - **RPC del admin:** `admin_devolver_venta` (nunca más de lo cobrado) y `admin_regenerar_qr_mesa`.
- **Web:**
  - **TPV con pestañas Mesas y Barra.** En Mesas: cuadrícula de mesas (libre u ocupada, total, tiempo, por servir) y la cuenta de cada mesa: añadir con notas, servir, servir todo, anular con motivo, cobrar, cambiar de mesa y cancelar. Se refresca cada 10 s.
  - **Panel:**
    - Pestaña **Mesas**: crear, renombrar, ordenar, desactivar, ver e imprimir el QR (hoja para recortar) y «Nuevo QR».
    - **Ventas** ampliada: **neto = cobrado − devuelto** por método; origen con el nombre de la mesa; líneas con notas y anuladas; devoluciones; registro de eventos; botón **Devolver**.
  - Componentes compartidos en `src/components/pos/`: `ProductPicker`, `VentaHecha` y `MesasPanel`.
- **Verificación:** 31 pruebas de SQL en PGlite (ciclo completo, doble envío, dos camareros a la vez, cambio de mesa, cancelación, devoluciones parciales y su tope, inmutabilidad, **neto = ventas − devoluciones** y **todo en `pos_events`**), más las 24 de P2 sin cambios, y typecheck, lint y build.
- **Cierre (2026-10-28):** `pos-mesas.sql` ejecutado en Supabase y probado por el usuario: todo correcto.

### Estado de P4 — pedido del socio desde la mesa (2026-10-28): ✅ cerrada

- **Plan aprobado con las recomendaciones:**
  - El socio solo ve sus propias líneas (ni las del camarero ni las de otros socios de la mesa).
  - Límites: **2 rondas pendientes por socio** y **20 unidades por ronda**.
  - Solo productos de la carta. Las promos con ticket llegan en P5; mientras, un enlace «Ver promos del club».
  - Sin interruptor para pedir fuera de horario: el camarero rechaza la ronda con motivo.
- **`supabase/pos-pedidos.sql`:**
  - `order_items.ronda` (id de la ronda) y `order_items.pedido_por_nombre` (nombre del socio para el camarero).
  - RLS: el socio lee sus líneas y las cuentas donde tiene líneas. `orders` y `order_items` entran en Realtime.
  - `mesa_info(token)` (pública): nombre y si la mesa está activa.
  - `socio_pedir_ronda` (solo socios): abre la cuenta si hace falta, precio desde la BD, idempotente; las líneas quedan **pendientes**.
  - `pos_aceptar_ronda` y `pos_rechazar_ronda` (con motivo). No se puede cobrar con rondas pendientes.
- **Web:**
  - **`#/mesa?m=<token>`** (lo abre el QR de la mesa): carta por categorías con + y −, carrito guardado en la pestaña (sobrevive a iniciar sesión), confirmación «se paga al camarero al final» y **«Mis pedidos en esta mesa»** con el estado en directo (esperando, aceptada, servida, rechazada).
  - Sin sesión: aviso y botón a `#/club?modo=login&volver=mesa&m=…`, que vuelve a la mesa al entrar.
  - **TPV → Mesas:** las mesas con rondas nuevas se marcan con «Nueva ronda» y suena/vibra; en la cuenta, Aceptar o Rechazar cada ronda, con el nombre del socio. Se actualiza en tiempo real (`src/plataforma/lib/realtime.ts`), con repaso cada 10 s.
- **Verificación:** 26 pruebas de SQL en PGlite (un no socio no puede pedir, un socio no ve líneas ajenas aunque estén en su mesa, límites, doble envío, aceptar/rechazar, cobro bloqueado con rondas pendientes) y typecheck, lint y build. 
- **Cierre (2026-10-28):** `pos-pedidos.sql` ejecutado en Supabase y probado por el usuario: todo correcto.

### Estado de P5 — promos y tickets en las ventas (2026-10-28): ✅ cerrada

- **Plan aprobado con las recomendaciones:**
  - Una promo sin precio no se puede vender.
  - Las promos de club van de una en una (una línea, un ticket). Las demás admiten cantidad.
  - Horario: en el TPV es solo un aviso; desde la mesa se exige.
  - Anular una línea con ticket: el ticket vuelve a disponible si no ha caducado (si no, queda anulado).
  - Un ticket reservado por una ronda pendiente no se puede canjear en otro sitio (`TICKET_EN_PEDIDO`).
  - Devolver dinero no toca el ticket.
- **`supabase/pos-promos.sql`:**
  - `tickets.order_item_id` (línea donde se usó o está reservado), clave foránea en `tickets.sale_id` y `order_items.ticket_codigo`.
  - Índice único: un ticket solo puede estar en una línea viva.
  - Funciones internas: `_promo_descuento_unidad` (contenido a precio de carta − precio de la promo), `_ticket_motivo` y `_canjear_ticket` (el canje único compartido), `_pos_liberar_ticket`, `_pos_linea_promo` y `_pos_crear_venta`.
  - Reescritas con `create or replace` y los mismos parámetros: `lookup_ticket`, `redeem_ticket`, `admin_reopen_ticket` (no reabre un ticket usado en el TPV: `TICKET_EN_VENTA`), `_pos_venta_json`, `pos_venta_barra`, `pos_anadir_lineas`, `pos_anular_linea`, `pos_cobrar_cuenta`, `pos_cancelar_cuenta`, `socio_pedir_ronda`, `pos_aceptar_ronda` y `pos_rechazar_ronda`.
  - Al cobrar: bruto = total + descuentos, y los tickets quedan enlazados a la venta.
- **Web:**
  - TPV (Barra y Mesas): pestaña **Promos** con tipo, precio, «Club · ticket» y aviso «Fuera de horario». Las de club abren el lector del ticket (`TicketPromoModal`, que reutiliza el lector de `#/canjear`, ahora en `src/areas/club/tickets/TicketScanner.tsx`).
  - Las líneas de promo muestran su tipo, el código del ticket y el ahorro.
  - `#/mesa`: sección **Promos del club** (sustituye al enlace). Las de club usan el ticket del socio (o se le crea al enviar). Muestra «Fuera de horario» y «Ya está en tu pedido pendiente».
  - Panel → Ventas: ahorro en promos en el resumen y en cada venta. Panel → Tickets: nº de la venta donde se usó cada ticket.
- **Desviación del plan:** «ya usada» no se muestra por adelantado en la mesa (la web no conoce el límite de cada promo). Si el socio ya la ha usado, al enviar la ronda sale el aviso del límite.
- **Verificación:** 57 pruebas de SQL en PGlite (mismo ticket nunca dos veces: en dos ventas, dos veces en la misma venta, TPV y `#/canjear`, mesa reservada; límites desde el TPV y desde la mesa; horario; aceptar, rechazar, anular y cancelar con tickets; descuento calculado; bruto − descuentos = total; total = líneas vivas). Las suites anteriores (34 de tickets, 24 de P2, 31 de P3 y 26 de P4) siguen pasando con `pos-promos.sql` cargado. Typecheck, lint y build.

- **Cierre (2026-10-28):** `pos-promos.sql` ejecutado en Supabase y probado por el usuario: todo correcto.

### Plan de P6 (aprobado el 2026-10-28 con las recomendaciones)

P6 se divide en dos partes, con pausa para probar entre ellas:

- **P6a — Pedir desde la carta eligiendo la mesa** (petición del usuario): en la carta, «¿Estás en el bar?» → `#/pedir` → el socio elige su mesa (Mesa 1–4) y pide igual que con el QR.
  - Riesgo asumido: sin QR no hay prueba de estar en la mesa. Se cubre con la aceptación del camarero (las rondas siguen pendientes), la marca **«Mesa elegida a mano»** en el TPV y los mismos límites. La lista de mesas nunca incluye el código del QR.
- **P6b — Cierre de jornada e informes**, con estas decisiones:
  1. Cierran la jornada camareros y admins; los informes solo los ven los admins.
  2. No se cierra con mesas abiertas (hay que cobrarlas o cancelarlas).
  3. Las ventas posteriores al cierre no bloquean el TPV: el cierre avisa y se puede volver a cerrar (se guarda la versión anterior).
  4. Las devoluciones cuentan en el cierre del día en que se devuelve el dinero.
  5. El efectivo contado es opcional; si se rellena, se muestra el descuadre.
  6. Gráfico por horas con barras sencillas, sin librerías nuevas.
  - Informes por producto, promo, camarero (con anulaciones), socio (solo nombre), hora y método. CSV de ventas (una fila por línea), cierres e informes.
  - El SQL de limpieza previo a P7 borrará también los cierres de prueba.

### Estado de P6a — pedir desde la carta (2026-10-28): ✅ cerrada

- **`supabase/pos-pedir-sin-qr.sql`:**
  - `order_items.mesa_a_mano`.
  - `mesas_para_pedir()`: mesas activas (id, nombre, orden), solo con sesión y **sin el token del QR**.
  - La lógica de `socio_pedir_ronda` pasa a `_socio_pedir_ronda` (interna), que usan `socio_pedir_ronda` (QR, mismos parámetros) y la nueva `socio_pedir_ronda_mesa(p_mesa_id, …)`, que marca las líneas como `mesa_a_mano`.
- **Web:**
  - Carta: aviso «¿Estás en el bar?» con el botón **Pedir** → `#/pedir`.
  - `#/pedir` (`PedirPage`): sin sesión, pide iniciar sesión (`#/club?modo=login&volver=pedir`) y vuelve; con sesión, botones grandes con las mesas y «Seguir en Mesa N» (recordada en la pestaña).
  - `#/mesa?n=<id>`: la misma página de pedir que con el QR, con «¿No es tu mesa? Cambiar».
  - TPV: las rondas pedidas así muestran «Mesa elegida a mano (sin QR): comprueba que … está en …».
- **Verificación:** 13 pruebas de SQL en PGlite (lista sin token y solo con sesión, pedido marcado a mano, doble envío, mesa desactivada o inventada, el QR sigue sin marca, límites compartidos con y sin QR, función interna cerrada). Las 26 de P4 y las 57 de P5 siguen pasando. Typecheck, lint y build.

- **Cierre (2026-10-28):** `pos-pedir-sin-qr.sql` ejecutado en Supabase y probado por el usuario: todo correcto.

### Estado de P6b — cierre de jornada e informes (2026-10-28): ✅ cerrada

- **`supabase/pos-informes.sql`:**
  - Tabla `cierres_jornada` (inmutable; varias versiones por jornada): ventas, cobrado, devuelto, neto, ahorro en promos, efectivo esperado, contado y descuadre, notas y el resumen completo en `resumen`.
  - `_resumen_caja(desde, hasta)` (interna): ventas de esas jornadas, devoluciones **hechas** en ellas (por el método de su venta) y anulaciones de líneas (no cuenta rechazos de rondas ni cancelaciones).
  - Camareros y admins: `pos_jornadas_sin_cerrar()` (últimos 14 días sin cierre + la actual), `pos_estado_jornada(j)` (resumen, mesas abiertas, último cierre y cambios desde él) y `pos_cerrar_jornada(j, efectivo, notas)` (`MESAS_ABIERTAS` si queda alguna; nunca una jornada futura).
  - Solo admins: `admin_informe(desde, hasta)`: caja, por producto, por promo, por camarero (con anulaciones), por socio (solo nombre: quien pidió desde la mesa o el dueño del ticket), por hora, motivos de anulación y `comprobacion` (suma de líneas = cobrado).
- **Web:**
  - TPV: botón **Cerrar jornada** (elige la jornada, revisa el cuadre, efectivo contado opcional con el descuadre al momento, notas, imprimir).
  - Panel → Ventas con pestañas **Ventas · Cierres · Informes**. Ventas: botón **CSV** (una fila por línea). Cierres: lista con versiones, descuadre, hoja imprimible y CSV. Informes: periodos (hoy, ayer, 7 días, mes, fechas), resumen, comprobación «Cuadra», tablas con CSV y barras por hora.
  - CSV compartido en `src/plataforma/lib/csv.ts` (el de socios lo usa también). Impresión de una sola zona con `printArea()` y `.print-area` (index.css).
- **Verificación:** 38 pruebas de SQL en PGlite (cuadre por método, devolución de una venta de ayer contada hoy, mesas abiertas, descuadre, cierres inmutables y solo legibles por el personal, ventas después del cierre y nueva versión, admin no camarero puede cerrar, informe: líneas = cobrado, neto = cobrado − devuelto, por producto/promo/camarero/socio/hora, permisos). Typecheck, lint y build.
- **Cierre (2026-11-02):** `pos-informes.sql` ejecutado en Supabase y probado por el usuario: todo correcto.
- **Para P7:** el SQL de limpieza de las ventas de prueba debe borrar también `cierres_jornada` (desactivando un momento su trigger de inmutabilidad).

- **Después de mezclar `main` (2026-11-02):**
  - **TPV a pantalla completa** (portátil táctil): botón «Pantalla completa» en la cabecera del TPV. Usa la pantalla completa del navegador y oculta el menú y el pie de la web; cabecera compacta con las pestañas Mesas/Barra más grandes. Se sale con el botón o con Esc (en iPhone, sin pantalla completa del navegador, queda el modo compacto).
  - **Google al pedir desde la mesa:** quien entra con Google desde `#/mesa` o `#/pedir` vuelve a esa página (como con email), no al perfil; en el resto de casos, al perfil. `#/mesa` y `#/pedir` muestran también «Un último paso» a las cuentas nuevas de Google (`PrivacyGate`).

### Estado de P7 — puesta en marcha (2026-11-02): 🟡 en curso

- **Decisión del usuario (2026-11-02):** plan A — publicar el POS en `main` ya (la restricción era «no antes del 2026-11-02») y probarlo en el bar al día siguiente.
- **Publicado en `main` el 2026-11-02** (mezcla directa de `pos`, que ya traía `main`).
- **`supabase/pos-limpieza-pruebas.sql` (un solo uso):** borra ventas, cuentas, líneas, devoluciones, cierres, eventos y solicitudes; quita la protección de ventas, devoluciones y cierres solo durante el borrado; los tickets pierden el enlace a la venta; la numeración vuelve a 1. No toca carta, promos, mesas, socios, camareros, tickets ni ajustes. Probado en PGlite (6 pruebas). **Se ejecutó una sola vez el 2026-11-02**, antes de vender de verdad. Ahora está **bloqueado** y no debe ejecutarse nunca más (`ENTORNOS.md`, E-D2 y E-D13).
- **Guía del camarero** (Claude Docs): «Guía del TPV para camareros · La Alameda» — https://claude.ai/artifact/CpcdTFzMfhbMginYvTxd3h (actualizada el 2026-11-12 con las tres pestañas, el justificante y «Cobrar por separado»).
- **Pendiente:** jornada piloto sin descuadres; copias de seguridad (P-7); revisar la wifi del bar; imprimir los QR de las mesas **desde la web publicada** (Panel → Mesas) para que apunten a la dirección real; dejar de usar el Excel de precios (la carta ya se edita en el panel).

### Mejoras del TPV (2026-11-10): entrega A — justificante, venta rápida y puestos de barra · ✅ en producción

- **Plan aprobado** (con las recomendaciones de Claude): justificante de pago (no es una factura) para ticketera de **80 mm**; dos entregas (A y B, «pagar por separado»).
- **Justificante de pago** (`src/areas/operacion/tpv/Justificante.tsx`, `src/areas/operacion/tpv/justificanteDatos.ts`): bar, nº de venta, fecha, mesa/puesto/venta rápida, líneas con promos (ahorro y ticket), total, forma de pago y devoluciones. Al cobrar, la pantalla verde tiene **Justificante** (si se abre, ya no se cierra sola). También en «Últimas ventas» del TPV (ahora en las tres pestañas) y en Panel → Ventas. Impresión: solo el justificante, en página de 80 mm (`.ticket-80` en `index.css`; en el diálogo, elegir la ticketera y márgenes «Ninguno»).
- **TPV con tres pestañas:** **Mesas** · **Barra** (puestos «Barra 1, Barra 2…», funcionan igual que las mesas: cuenta abierta, añadir, servir, cobrar al final) · **Venta rápida** (la antigua pestaña «Barra»: se anota y se cobra al momento). En ventas, informes y CSV, la venta rápida sale como «Venta rápida».
- **Migración `20261110102117_mesas_tipo_barra.sql`:** `mesas.tipo` (`mesa` | `barra`, las existentes quedan `mesa`); `mesas_para_pedir()` solo lista mesas y `mesa_info()` da por no disponible un puesto de barra (los socios no piden desde el móvil en la barra). Panel → Mesas: «+ Puesto de barra», etiqueta BARRA y sin QR para los puestos.

### Mejoras del TPV (2026-11-10): entrega B — pagar por separado · ✅ en producción

- **Qué hace:** en una cuenta de mesa o de puesto de barra, **Cobrar por separado** abre una lista de lo que falta por cobrar. Se marca lo que paga una persona (líneas enteras o unidades sueltas: «1 de 3 cañas»), se elige cómo paga y se cobra. Cada pago es **una venta** con su número y su justificante. La cuenta sigue abierta con el resto; lo pagado se queda en la cuenta marcado **Pagada** y la cabecera dice «Queda por cobrar» y «Ya pagado: X € en N pagos». **Cobrar** cobra lo que queda. Cuando ya no queda nada por cobrar ni por aceptar, la cuenta **se cierra sola**.
- **Reglas:** lo pagado no se anula (se devuelve desde Panel → Ventas). Si se paga una parte y se anula el resto, la cuenta se cierra como pagada. Cancelar una cuenta con pagos anula lo que falta y la cierra como pagada (lo cobrado se queda). Una promo con ahorro partida reparte el ahorro en proporción.
- **Migración `20261110150000_pago_por_separado.sql`:** `order_items.sale_id` (en qué venta se cobró cada línea; se rellena en las ventas que ya existían), `sales.order_id` deja de ser único, `sales.client_request_id` (doble toque: se cobra una vez). Nueva RPC `pos_cobrar_parte`; cambian `_pos_crear_venta`, `_pos_venta_json`, `pos_cobrar_cuenta`, `pos_cancelar_cuenta`, `pos_anular_linea` y `admin_informe` (mismos parámetros). Cada venta muestra y cuenta **solo sus líneas** (resumen, justificante, ventas, CSV, informe y tickets).
- **Frontend:** las consultas que unen ventas, cuentas y líneas nombran la relación (`orders!sales_order_id_fkey`, `order_items!order_items_sale_id_fkey`, …) porque ahora hay dos caminos entre esas tablas.
- **Comprobado en local (PGlite):** 31 pruebas (ventas antiguas enlazadas, partir líneas, doble toque, errores, permisos, cierre automático, venta rápida igual, informe cuadra).
- **Publicación (las dos entregas juntas, 2026-11-10):** rama `tpv-entrega-b` (incluye la A) → PR #12 a `staging` (migraciones aplicadas solas en PRUEBAS y probado por el usuario en la web de pruebas) → PR #13 a `main` → despliegue aprobado en el entorno `production`: se aplicaron `20261110102117_mesas_tipo_barra` y `20261110150000_pago_por_separado` y se publicó la web. El usuario lo comprobó en producción.
- **Tras publicar:** los puestos de barra se crean en producción desde **Panel → Mesas → + Puesto de barra**. En el TPV, recargar con Ctrl + F5 la primera vez. Al imprimir el justificante: la ticketera de 80 mm y márgenes «Ninguno».

### Mejoras del TPV (2026-11-23): entrega C — imprimir la cuenta · ✅ en producción

- **Publicación:** rama `tpv-precuenta` → PR #27 a `staging` → probado por el usuario en la web de pruebas («funciona») → PR #28 a `main` → despliegue aprobado: se aplicó `20261123120000_pos_cuenta_impresa`. Guía del camarero actualizada.

- **Qué es:** una **cuenta provisional** (pre-cuenta) para llevársela al cliente **antes de que pague**, en mesas y puestos de barra. No es el justificante de pago (`Justificante.tsx`, que sale después de cobrar con nº de venta y forma de pago, no se toca).
- **Dónde:** botón **«Imprimir cuenta»** en el recuadro de cobro de la cuenta abierta (TPV → Mesas y TPV → Barra), junto a «Cobrar» y «Cobrar por separado». No está en Venta rápida. Se puede imprimir las veces que haga falta; no cambia la cuenta. Sale desactivado si no queda nada por cobrar.
- **El papel (80 mm, `Precuenta.tsx`, mismo estilo que el justificante):** cabecera del bar; **CUENTA** y «**Pendiente de pago**» (petición del usuario: sin «No es justificante de pago»); mesa o puesto, fecha y hora de impresión y hora de apertura; las líneas que quedan por cobrar (cantidad, nombre, importe, notas; las promos con su tipo, ticket y ahorro), sin anuladas, rechazadas ni pendientes; **Subtotal** y **Ahorro en promos** (solo si hay ahorro); **TOTAL**. Si ya se pagó una parte por separado, las líneas pagadas no salen: una línea «Ya pagado (N pagos): X €» y el total pasa a ser **«QUEDA POR COBRAR»**. Pie «Gracias por su visita». Sin nº de venta ni forma de pago. Vista previa en un `Modal` con «Imprimir» (`printArea()`, `.print-area.ticket-80`) y «Cerrar».
- **El total es el de «Cobrar»:** `precuentaDeCuenta()` (`src/areas/operacion/mesas/precuentaDatos.ts`) usa `lineaPorCobrar`/`totalCuenta`, las mismas líneas y el mismo cálculo que la base de datos al cobrar (aceptadas o servidas sin pagar, precio copiado × cantidad). No se recalcula nada más.
- **Decisiones (aprobadas):**
  - **Rondas pendientes de aceptar → se bloquea**, como el cobro: el botón sale desactivado y el aviso dice «Hay rondas sin aceptar: acéptalas o recházalas antes de imprimir la cuenta o cobrar». Así la cuenta entregada nunca deja fuera algo que luego se cobre.
  - **Evento `cuenta_impresa` → sí:** al pulsar «Imprimir» se apunta en `pos_events` (con el total y las líneas de ese momento). La cuadrícula de mesas y de barra muestra «**Cuenta entregada 23:10**», la cabecera de la cuenta también, y en Panel → Ventas sale «Cuenta impresa» en el historial. La impresión no depende de esto: si falla, se imprime igual.
- **Migración `20261123120000_pos_cuenta_impresa.sql`:** `cuenta_impresa` en los tipos de `pos_events` y RPC `pos_cuenta_impresa(cuenta)`, solo camareros y solo con la cuenta abierta; permisos explícitos.
- **Archivos:** `src/areas/operacion/mesas/precuentaDatos.ts`, `src/areas/operacion/mesas/Precuenta.tsx` (nuevos); `MesasPanel.tsx` (botón, bloqueo, vista previa, «Cuenta entregada»), `pos.ts` (`registrarCuentaImpresa`, `cuenta_impresa_at` de cada cuenta abierta), `VentasSection.tsx` (texto del evento).
- **Comprobado en local (PGlite, fuera del repositorio):** 15 pruebas: el papel no lleva anuladas ni pendientes; notas y promos con tipo y ahorro; subtotal = total + ahorro; con una ronda pendiente «Cobrar» también está bloqueado; el evento se apunta (quién, hora, total) cada vez que se imprime y no cambia la cuenta; socio y sin sesión no pueden; tras un pago por separado, «Queda por cobrar» del papel = lo que cobra «Cobrar»; en un puesto de barra, TOTAL = «Cobrar»; con la cuenta cerrada ya no se apunta.
- **Prueba del usuario en la web de pruebas (hecha, todo bien):** una mesa con varias líneas, una promo con ahorro y una línea anulada (el papel = «Cobrar»); una cuenta con un pago por separado («Queda por cobrar»); un puesto de barra; una ronda pendiente (botón bloqueado); la impresión en 80 mm y solo con el papel; en el TPV a pantalla completa y en el móvil.

### Respuestas al plan (2026-10-28)

1. P1 se divide en **P1a y P1b**, con pausa para probar entre ellas.
2. **No hay publicación automática diaria.** Solo la copia de respaldo (al publicar y en el navegador).
3. **Categorías, separadores, franjas y demás datos de la carta se editan desde el panel** (P1b).
4. El **descuento %** de las promos se migra tal cual y se edita a mano en el panel. No se calcula solo. (Es distinto del importe descontado que se guardará en cada venta en P5, que sí calcula el servidor.)

---

## Historial

- **2026-10-28** — Creado el documento con la auditoría, la propuesta y las decisiones D1–D10 abiertas.
- **2026-10-28** — Decididas D1–D10. Cambios principales:
  - La carta y las promos pasan a Supabase y se gestionan desde el panel; el Excel deja de usarse (sustituye a dos decisiones de `TICKETS.md`).
  - Los `.sql` del repo se confirman como la base de datos real.
  - El correo de confirmación ya funciona: deja de bloquear P4.
  - Solo socios piden desde la mesa; el camarero registra los pedidos de no socios.
  - Los pagos no se conectan: el camarero marca la cuenta como pagada.
  - Las promos son líneas con tipo (`pack`, `obsequio`, `sorteo`) y precio propio.
  - P1 se amplía a «carta y promos en Supabase» con edición en el panel; se añade la fase de limpieza **L**.
  - Nuevas decisiones pendientes: D11 (carta sin conexión), D12 (método de pago) y D13 (qué se migra).
- **2026-10-28** — Decididas D11–D13. **P0 cerrada.**
  - D11: la web lleva una copia de la carta y las promos (generada desde Supabase al desplegar, más la última guardada en el navegador) para cuando Supabase no responda.
  - D12: el camarero indica el método de pago (efectivo, tarjeta u otro) al marcar la cuenta como pagada.
  - D13: se migran productos, precios y promos; el resto de la web se queda en el código.
- **2026-10-28** — Propuesto el plan de P1 (sección 8), dividido en P1a (base de datos, migración y web leyendo de Supabase) y P1b (edición desde el panel).
- **2026-10-28** — Plan de P1 aprobado: sin publicación diaria; categorías, separadores y franjas editables desde el panel; descuento % manual. Empieza P1a.
- **2026-10-28** — P1a implementada en la rama `pos` y verificada en PGlite.
- **2026-10-28** — P1a cerrada: `catalogo.sql` ejecutado en Supabase, copia regenerada y prueba del usuario correcta.
- **2026-10-28** — P1b aprobada con un cambio: los productos usan un código numérico incremental (`catalogo-codigos.sql`). P1b implementada en `pos`.
- **2026-10-28** — P1b cerrada tras la prueba del usuario. Arreglo: el fondo no se desliza con menús o ventanas abiertos. **P1 completa.**
- **2026-10-28** — P2 (venta en barra) aprobada con las recomendaciones e implementada en `pos`.
- **2026-10-28** — P2 cerrada tras la prueba del usuario. Anotado: SQL de limpieza de ventas de prueba antes de P7.
- **2026-10-28** — P3 (cuentas de mesa) aprobada con las recomendaciones e implementada en `pos`.
- **2026-10-28** — P3 cerrada tras la prueba del usuario.
- **2026-10-28** — P4 programada (pedido del socio desde la mesa), a la espera de prueba.
- **2026-10-28** — P4 cerrada tras la prueba del usuario. Plan de P5 aprobado con las recomendaciones.
- **2026-10-28** — P5 programada (promos y tickets en las ventas), a la espera de prueba.
- **2026-10-28** — P5 cerrada tras la prueba del usuario. Nueva petición: pedir desde la carta eligiendo la mesa (sin escanear el QR).
- **2026-10-28** — Plan de P6 aprobado (P6a pedir desde la carta + P6b cierre e informes). P6a programada, a la espera de prueba.
- **2026-10-28** — P6a cerrada tras la prueba del usuario. P6b programada, a la espera de prueba.
- **2026-10-28** — POS en pausa para hacer el inicio de sesión con Google en la rama `google-auth` (se publicará antes que el POS). La fecha de publicación del POS queda sin decidir (no antes del 2026-11-02).
- **2026-11-02** — POS publicado en `main` (plan A). SQL de limpieza de ventas de prueba y guía del camarero entregados. Prueba en el bar el 2026-11-03.
- **2026-11-02** — P6b cerrada tras la prueba del usuario. Se mezcla `main` (Google) en `pos` y se pide el TPV a pantalla completa (portátil táctil). Prueba en el bar al día siguiente.
- **2026-11-10** — Mejoras del TPV: entrega A (justificante 80 mm, Mesas · Barra · Venta rápida, puestos de barra) y entrega B (pagar por separado), a la espera de prueba en la web de pruebas.
- **2026-11-10** — Entregas A y B publicadas en producción (PR #12 a `staging`, PR #13 a `main`, despliegue aprobado). Segundo cambio llevado por el flujo completo de `ENTORNOS.md`.
- **2026-11-12** — El usuario confirma que las mejoras del TPV funcionan en producción. Documentos y guía del camarero actualizados.
- **2026-11-23** — Entrega C del TPV (imprimir la cuenta antes de cobrar) aprobada con bloqueo por rondas pendientes y evento `cuenta_impresa`. Programada en `tpv-precuenta`, pendiente de prueba.
- **2026-11-23** — Cambio pedido por el usuario: el papel dice solo «Pendiente de pago». Entrega C probada por el usuario y **publicada en producción** (PR #27 a `staging`, PR #28 a `main`). Guía del camarero actualizada.
- **2026-12-04** — Membresías (`docs/club/MEMBRESIAS.md`): la cuenta de mesa puede llevar un socio (`orders.socio_id`, barra «Socio» con «Café socio» y «Vender membresía»). La membresía se crea al cobrar su producto con el socio asignado; el café de socio entra como línea `obsequio` de 0 € con su ticket. `create_ticket` añade la comprobación de la membresía.
- **2026-12-12** — Impresión ajustada a la ticketera **Elines E-36** (papel de 80 mm, imprime 72 mm, ESC/POS por el controlador de Windows), a petición del usuario: los justificantes salían muy pequeños. Justificante y cuenta comparten estilo (`.ticket-80` en `index.css`): igual en pantalla que en papel, 72 mm con 4 mm de margen a cada lado, letra de 14 px en negrita (títulos y total, 20 px) y separadores gruesos. Al imprimir, `printArea()` mide el ticket y pone la página en 80 mm × su alto: sin papel en blanco y corte justo al final. Configuración del diálogo y de la impresora en el PR.
- **2026-12-14** — Arreglo: al imprimir un ticket desde una página larga (p. ej. Panel → Ventas) salían muchas hojas en blanco (17 en la E-36), porque el resto de la página se ocultaba pero seguía ocupando sitio. Ahora `printArea()` copia el ticket a `#impresion-ticket` y quita el resto de la página (`html.ticket-printing`): una sola hoja de 80 mm × el alto del ticket (comprobado con Chrome: 10 hojas antes, 1 después).
- **2026-12-15** — **Cobro en efectivo con cambio** (pedido por el usuario). Al elegir «Efectivo» en la venta rápida, en «Cobrar» de una cuenta y en «Cobrar por separado» (también los plazos de un evento) sale «¿Con cuánto paga?»: «Justo» y los billetes habituales según el total (16,50 € → 17 · 20 · 50 · 100), u otro importe a mano. Se ve al momento «Cambio X €» o «Faltan X €» (si faltan, no deja cobrar). La pantalla verde muestra lo entregado y el cambio (calculado con el total que cobró la base de datos) y se queda 8 s. Es una ayuda: no se guarda y, sin tocarlo, se cobra como antes. Código: `operacion/tpv/CambioEfectivo.tsx` y `efectivo.ts`.
- **2026-12-30** — **Refresco de las copas** (Inventario INV9, `docs/gestion/INVENTARIO.md`; solo en PRUEBAS). Al tocar una copa que «se sirve con refresco a elegir», el TPV pregunta «¿con qué refresco?» («Sola», «Coca-Cola», «Tónica»…), en la venta rápida y al añadir a una cuenta (`operacion/tpv/ElegirRefresco.tsx`); el socio elige igual en su pedido desde la mesa. La línea se llama «Ron Barceló con Coca-Cola», lleva el suplemento del refresco si lo tiene (0 € por defecto) y se separa por refresco. Se rehacen `pos_venta_barra`, `pos_anadir_lineas`, `_socio_pedir_ronda` y `pos_cobrar_parte` (copiadas tal cual, solo con el refresco; cobrar por separado conserva el refresco de la línea partida). Un TPV sin recargar sigue cobrando: la copa sale como sola. Tras publicarlo, recargar el TPV (F5).
