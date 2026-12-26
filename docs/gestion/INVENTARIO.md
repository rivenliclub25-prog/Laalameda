# Inventario: stock, recuentos y entradas de mercancía

Especificación viva del módulo **Inventario** (área **gestión**, `src/areas/gestion/inventario`, ver `ARQUITECTURA.md` §6). Complementa a `CONTEXT.MD`, `docs/gestion/GASTOS.md`, `docs/gestion/RENTABILIDAD.md`, `docs/operacion/POS.md`, `docs/operacion/EVENTOS.md` y `docs/equipo/ENTORNOS.md`: léelos antes.

**Cómo se usa** (igual que `GASTOS.md` y `RENTABILIDAD.md`):

- Las decisiones van en la sección 12, con estado 🟡 Pendiente, 🟢 Decidida o ⚪ Pospuesta.
- No se programa ninguna fase hasta que estén 🟢 las decisiones de las que depende.
- Cada fase: plan de archivos → aprobación → código → PR a `staging` → prueba en PRUEBAS.
- **Solo PRUEBAS hasta terminar** (dueño, 2026-12-21): ninguna fase de Inventario va a producción por separado. Producción, una sola vez, con INV1–INV7 y Gastos juntos (INV-D34). Si mientras tanto hay que publicar otra cosa, va en una rama desde `main` con solo ese cambio, nunca `staging` entero.

Última actualización: 2026-12-26 · Estado: **INV0 cerrada; INV1 a INV4a en PRUEBAS; INV4b programada** (contenido de los eventos, PR a `staging`), pendiente de probar. Siguiente: **INV5** (entrada de mercancía desde Gastos).

> **Datos reales fuera del repositorio (R-D13).** El repositorio es público. El Excel del bar, los costes, el stock y las pérdidas reales viven solo en Supabase (tablas solo para admin). En este documento solo hay ejemplos inventados. El Excel nunca se sube (`*.xlsx` está en `.gitignore`).

---

## 1. La idea

**La web sabe cuánto hay de cada ingrediente:** resta al cobrar según la receta, suma con cada entrada de mercancía y se corrige con el recuento real. La diferencia entre lo que dice la web y lo que se cuenta es la pérdida (merma real).

Se conecta con el resto **por la base de datos** (`ARQUITECTURA.md` §4, regla 2). **El TPV no sabe que existe Inventario.**

| Con | Qué aporta | Cómo |
|---|---|---|
| **TPV** (ventas) | Cada línea cobrada resta su receta | Disparador de inventario sobre `order_items.sale_id` |
| **Recetas** (`recetas`, `insumos`) | Qué resta cada producto y cuánto | Misma fórmula que el coste (§3) |
| **Promos** (`promotion_items`) | Una promo se abre en sus productos | Dentro del mismo disparador |
| **Gastos** (`GASTOS.md`) | Las facturas de mercancía | La **entrada de mercancía** apunta a una factura (§5) |
| **Eventos** (`EVENTOS.md`) | Extras y contenido acordado | Extras al cobrar; contenido al marcar «Realizado» (§4) |
| **Devoluciones** (TPV) | Motivo y productos devueltos | Nueva función del TPV; el stock vuelve por disparador (§4) |
| **Rentabilidad** | Precio del ingrediente desde la factura | `admin_actualizar_precio_desde_linea` (G2 de `GASTOS.md`) |

---

## 2. Conceptos

### Dos tipos de producto (INV-D4)

- **Elaborado:** receta con varios ingredientes (bravas, caña, combinado).
- **Venta directa:** un artículo que se vende tal cual (Coca-Cola lata, botella de agua). En la pantalla se elige «Venta directa → Coca-Cola lata, 1 ud»; **por dentro es una receta de una línea**. Así hay una sola forma de restar y de calcular el coste.

**El stock vive siempre en el ingrediente (`insumos`), nunca en el producto de la carta** (INV-D36). La lata que se vende sola y la que va en un ron con cola salen del mismo ingrediente.

### Dos mermas, cada una en un solo sitio (INV-D2, INV-D3)

- **Rendimiento del ingrediente** (`insumos.rendimiento_pct`): lo que se pierde siempre, se use para lo que se use (piel de la patata, espuma del barril).
- **Merma de la receta** (`recetas.merma_pct`): lo que se pierde solo al preparar ese plato.

Si una misma pérdida se apunta en los dos sitios, se resta dos veces.

**Venta directa sin merma prevista** (INV-D5): rendimiento 100 % y merma 0. Su merma se **mide** en el recuento: pérdida / (vendido + pérdida). Aviso si pasa del 3 % (INV-D6).

### Qué se controla (INV-D7 a INV-D10)

- Interruptor **«Controlar stock»** por ingrediente. Apagado: no deja movimientos (sigue en la receta para el coste). Encendido: sale «Sin contar» hasta su primer recuento.
- **Se arranca con las bebidas: refrescos, vinos y copas** (licores). El resto se enciende después.
- **Productos sin receta:** se corrigen todos antes de publicar. Mientras tanto, Inventario muestra la lista «Se vende sin restar stock». La venta nunca se bloquea.
- **Consumibles y menaje** (servilletas, Fairy, copas de cristal): fuera de la primera versión.

---

## 3. Cómo se calcula el stock (INV-D14)

```
stock(ingrediente, ahora) = último recuento confirmado
                          + Σ movimientos con hora efectiva posterior a ese recuento
```

- Cada movimiento lleva la **hora en que pasó de verdad**: una venta, la del cobro; una entrada de mercancía, la de recepción (no la de registro ni la de la factura); una baja, la hora en que se apunta; el contenido de un evento, la fecha del evento.
- **Un recuento fija el stock a su hora** (la de empezar a contar, INV-D26).
- Un movimiento registrado tarde, con hora anterior al último recuento, **no cambia el stock de hoy**: solo corrige la pérdida de ese recuento.
- **Stock inicial** = el primer recuento confirmado de cada ingrediente (INV-D28). Antes, «Sin contar».
- **Stock negativo:** nunca se bloquea la venta. Sale en rojo con el aviso «Probablemente falta una entrada o la receta está mal» (INV-D29).

**Cantidad que resta una venta** (INV-D2), la misma fórmula del coste en Rentabilidad:

```
resta = cantidad_receta / (rendimiento_pct / 100) / (1 − merma_pct / 100)
```

**Cada movimiento guarda la cantidad calculada en ese momento** (INV-D13): cambiar una receta no cambia el pasado, y una devolución devuelve exactamente lo que se restó.

---

## 4. Movimientos

| Movimiento | Cuándo | Signo | Quién |
|---|---|---|---|
| **Venta** | Al cobrar una línea (`order_items.sale_id` pasa a tener valor) | − | Disparador |
| **Devolución «Error de cobro»** | Al devolver, por cada producto marcado | + | Disparador sobre las líneas de la devolución |
| **Entrada de mercancía** | Al guardar una entrada (§5) | + | Camarero o admin |
| **Entrada sin factura** | Regalo del proveedor, Traspaso, Otro (INV-D20) | + | Admin |
| **Baja** | Rotura, Caducado, Consumo del personal, Invitación, Otro (INV-D21) | − | Camarero o admin |
| **Contenido de evento** | Al terminar el evento: se apunta lo servido en Inventario → Eventos, con la hora de fin (INV-D12, ver Historial 2026-12-26) | − | Admin |
| **Anulación o corrección** | Al anular o corregir una entrada o una baja (INV-D19) | contrario / diferencia | Admin |
| **Producción** (INV8) | Al apuntar una producción de montados y pinchos (INV-D35) | − ingredientes, + preparados | Cocina |

**Ventas** (INV-D1, INV-D11, INV-D12):

- Con el **cobro por separado** se resta justo lo que se cobra en cada pago (las líneas con ese `sale_id`).
- Una línea de **promo** se abre en sus productos (`promotion_items`) y cada producto en su receta. Incluye el «Café socio» de 0 €.
- **Eventos:** los plazos (señal y resto) no restan. Los **extras** restan al cobrarlos. El **contenido acordado** (`evento_items`) resta al marcar el evento como «Realizado»: la pantalla propone lo acordado y el admin pone lo que se sirvió de verdad. Los conceptos libres («Barril Estrella 30 L») se enlazan a un ingrediente en ese momento.
- Solo restan los ingredientes con «Controlar stock» encendido. Un producto sin receta se cobra sin error y no resta.

**Devoluciones** (INV-D31, INV-D32), en el TPV:

- El motivo se elige con botones: **«Error de cobro»** (el stock vuelve), **«En mal estado»** (queda restado: es una pérdida) y **«Otro»** (queda restado, con texto).
- **Siempre se marcan los productos y las cantidades**, con un botón «Todo» para las devoluciones completas.
- Una promo se devuelve entera (la línea vendida es la promo).

**Bajas** (INV-D21): desde `#/inventario` o el panel se elige el ingrediente, la cantidad (en formato o sueltos) y el motivo, con nota opcional. Resta al momento. En el recuento sale como **pérdida explicada**. Las invitaciones no se meten en el TPV: se apuntan como baja «Invitación».

---

## 5. Entrada de mercancía y Gastos (INV-D15 a INV-D19)

**Registrar una factura en Gastos no suma stock.** El stock entra con una **entrada de mercancía**: una lista de ingredientes y cantidades, enlazada a una factura, con su **hora de recepción** (por defecto, ahora). Gastos registra lo que se paga; Inventario, lo que entra.

**Se crea desde dos sitios:**

1. **Inventario → «Entrada de mercancía»:** registrar una factura nueva (abre el formulario de Gastos con la foto y vuelve), elegir una factura ya registrada, o hacer una entrada sin factura con motivo (INV-D20, solo admin).
2. **Gastos → detalle de la factura → «Sumar al inventario»:** abre la entrada con la factura ya elegida. El botón **navega** a la página de Inventario; Gastos no importa nada de Inventario.

**La registran el camarero y el admin.** Lo normal es hacerla al llegar el pedido, el mismo día que se registra la factura.

**Reglas:**

- **Cantidad en formato de compra** («3 cajas»), y la pantalla enseña la conversión («= 72 ud»). Para compras sueltas, en unidad base («7,5 kg») (INV-D16).
- **Precio** (INV-D17): la entrada propone actualizar el precio del ingrediente con el importe de la línea de la factura, con la casilla marcada si cambia. Precio sin IVA (R-D14) = importe × (total − IVA) / total con el IVA de la factura; si la factura no lo trae, con el **IVA por defecto del ingrediente** (campo nuevo en `insumos`). Lo hace `admin_actualizar_precio_desde_linea` (G2 de `GASTOS.md`); `insumo_precios.origen` necesita el valor nuevo `factura`.
- **Facturas mezcladas** (INV-D18): la entrada solo recoge ingredientes con el control encendido; la limpieza o una reparación nunca entran.
- **Varias entradas por factura:** si el pedido llega en dos veces. Al elegir una factura que ya tiene entrada: «Esta factura ya tiene una entrada: ¿es otra entrega?».
- **Anular** (INV-D19): anular una entrada crea los movimientos contrarios; corregir una cantidad, un ajuste por la diferencia. Nunca se borra nada. El precio no se deshace solo (`insumo_precios` es inmutable): la pantalla avisa. **Anular la factura no toca el stock:** avisa de que tiene una entrada y ofrece anularla también.
- **Control de las dos partes:** Inventario muestra «Facturas de mercancía sin entrada» y «Entradas sin factura». Gastos marca cada factura de Mercancía «Con entrada / Sin entrada», con su filtro.

**Lo que cambia en Gastos:** solo el botón «Sumar al inventario» y la marca «Con entrada / Sin entrada». **Las tablas de Gastos no cambian** (`gasto_lineas` no necesita `insumo_id` ni `cantidad`). Inventario lee las facturas por la puerta de `gestion/gastos`. Esto sustituye a la parte de stock de G2 en `GASTOS.md` (G-P3); el precio sigue en G2.

---

## 6. Recuentos (INV-D22 a INV-D27)

- **Cuentan los camareros y el admin.** El recuento es **ciego**: quien cuenta no ve lo que espera la web.
- **Cada ingrediente se cuenta uno a uno.** El admin revisa y **confirma** antes de aplicar. Si alguno descuadra, pide **«Volver a contar»** ese ingrediente las veces que haga falta antes de confirmar.
- **Frecuencia:** bebidas y cocina cada semana (lunes antes de abrir); todo, una vez al mes. Los días exactos los decide el equipo (los lunes o los días de producción).
- **Se cuenta en formato y sueltos** («3 cajas + 5 latas»). Barriles: llenos, y el empezado en cuartos (vacío, ¼, ½, ¾). Licores y vinos: botellas por cuartos (0,25).
- **Recuento parcial** (por ejemplo, solo bebidas), pero cada ingrediente se cuenta **entero, en todos sus sitios**. La ubicación solo ordena la lista.
- **La hora del recuento es la de empezar.** Mejor con el bar cerrado; si hay que contar con el bar abierto, se acepta el pequeño error de lo que se venda mientras tanto.
- **Los euros de las pérdidas solo los ve el admin.** El camarero ve cantidades.
- **Resultado por ingrediente:** esperado, contado, diferencia, pérdida explicada (bajas) y sin explicar, valor en € y merma real %. Aviso si la merma pasa del 3 %.

---

## 7. Importar y exportar con Excel (INV-D36 a INV-D43)

Se parte del Excel del bar (hoja «Inventario general»). **La web es quien calcula** (INV-D43): el stock teórico, lo vendido en el TPV y las compras dejan de calcularse en el Excel. La hoja «Compras» la sustituyen Gastos y las entradas de mercancía. Los resúmenes de licores para promos se quedan fuera por ahora.

**Importación del stock actual** (INV-D38, INV-D39):

- **Solo importa el stock actual:** la columna «Stock inicial», que pasa a ser el punto de partida de cada ingrediente (INV-D28).
- **Los licores y vinos se leen de su propia hoja** («Licores y vinos», columna de botellas), porque en la hoja general su «Stock inicial» está vacío.
- **Una celda vacía es «Sin contar», no 0.** Lo que no esté, se queda sin contar hasta el primer recuento.
- **La primera vez se empareja por nombre:** la web propone, para cada nombre del Excel, el ingrediente con el nombre igual o parecido (como ya hace Rentabilidad al importar recetas, `emparejar.ts` y `costes_emparejamientos`). El admin confirma o corrige cada emparejamiento. Después, la plantilla exportada lleva el **Id del ingrediente** (`insumos.id`) y desde entonces se importa por id.
- **No se aplica sola:** crea un recuento pendiente (origen «importación») que el admin revisa y confirma como cualquier recuento (§6).

**Importación del catálogo** (productos e ingredientes): va **aparte**, en su propia entrega y antes de importar el stock, para que todos los ingredientes del Excel existan en Supabase. Primero hay que revisar si basta con la importación de Rentabilidad («Materias Primas», `admin_importar_insumos`) o hace falta ampliarla (por ejemplo, para los licores, el interruptor y el IVA por defecto).

**Columna Tipo** (INV-D37): «Producto» (venta directa) o «Ingrediente» (va en recetas). La calcula la web con las recetas al exportar; al importar solo se comprueba y, si no cuadra, avisa.

**Seguridad** (INV-D40): solo admin; vista previa con lo que va a cambiar; si hay un error, no se importa nada; nunca borra (una fila que falta no cambia nada); se leen los valores, no las fórmulas; cada importación queda registrada (`costes_importaciones`, tipo nuevo). Errores: nombre o id que no existe, fila repetida, cantidad negativa o que no es un número, columnas que faltan.

**Cantidades como las cuenta el bar** (INV-D41): UND sueltas (latas, botellines, huevos); ml y g por envase (barril, brick, paquete; 0,5 vale); licores y vinos por cuartos de botella. La web lo pasa a unidad base.

**Exportar** (INV-D42), con las mismas columnas que importar: hoja para contar (sin lo esperado: recuento ciego), catálogo, e informe para el admin (stock, valor, cobertura y merma). Con `plataforma/lib/xlsxEscribir.ts`.

---

## 8. Informe de cobertura (INV-D30)

El bar todavía no tiene pedidos, así que en vez de un aviso hay un **informe**: cuántos días y semanas le quedan a cada ingrediente al consumo medio de las últimas 2 semanas, **contando solo las jornadas abiertas**. Se ordena por lo que menos dura y se agrupa por proveedor. Lo que no llega a **5 días** sale marcado.

**Idea para cuando haya pedidos** (no se programa ahora):

```
a pedir = consumo diario × (días hasta el siguiente pedido + días que tarda en llegar + 2–3 días de margen) − stock
```

redondeado a cajas o barriles, y afinado con los eventos confirmados y los fines de semana.

---

## 9. Pantallas

**Admin, Panel → Inventario:**

- **Stock:** ingrediente, cantidad en formato, días que quedan, estado (Bien · Bajo · Negativo · Sin contar) y valor en €.
- **Ficha de cada ingrediente:** sus movimientos, con origen (venta, entrada, baja, recuento…).
- **Recuentos:** revisar, «Volver a contar», confirmar e historial con pérdidas.
- **Entradas y bajas:** lista, anular, corregir. «Facturas de mercancía sin entrada» y «Entradas sin factura».
- **Cobertura** (§8) y **avisos** (negativos, merma > 3 %, «Se vende sin restar stock»).
- **Importar / Exportar** (§7).
- **Ajustes:** interruptor «Controlar stock», ubicación e IVA por defecto de cada ingrediente.

**Camarero, `#/inventario`** (protegida con `CamareroRoute` y `tambienAdmin`, como `#/gasto`):

- Hacer un recuento (a ciegas), baja rápida, entrada de mercancía y la lista de lo que está bajo, **sin euros**.

**Carta:** en el editor del producto, «Venta directa → artículo, cantidad» además de la receta normal.

**TPV:** solo cambia la devolución (motivo con botones y productos marcados), en `operacion/tpv`, con su propia función.

---

## 10. Modelo de datos (propuesta para el plan de INV1)

> Es una propuesta: el plan de cada fase la confirma mirando el código.

| Tabla | Para qué | Campos clave |
|---|---|---|
| `insumos` (ampliar) | Ingrediente | + `controlar_stock` (bool, false), `tipo_articulo` (`mercancia` / `consumible` / `menaje`, G-D7), `iva_defecto_pct`, `ubicacion` (texto, opc.) |
| `stock_movimientos` | Cada suma o resta | `id`, `insumo_id`, `tipo` (`venta`, `devolucion`, `entrada`, `entrada_sin_factura`, `baja`, `evento`, `anulacion`, `ajuste`, `produccion`), `cantidad` (unidad base, con signo), `efecto_at`, `creado_at`, `actor`, `motivo`, `nota`; origen opcional: `sale_id`, `order_item_id`, `refund_id`, `entrada_id`, `evento_id`, `anula_id` |
| `recuentos` | Un recuento | `id`, `origen` (`manual` / `importacion`), `estado` (`abierto` / `pendiente` / `confirmado` / `descartado`), `empezado_at`, `contado_por`, `confirmado_por`, `confirmado_at`, `notas` |
| `recuento_lineas` | Lo contado de cada ingrediente | `recuento_id`, `insumo_id`, `contado` (unidad base), `contado_texto` («3 cajas + 5»), `esperado` y `coste_unitario` (se guardan al confirmar), `volver_a_contar` |
| `entradas_mercancia` | Una entrada | `id`, `gasto_id` (opc.), `recepcion_at`, `motivo` (si no hay factura), `estado`, `creado_por`, `notas` |
| `entrada_lineas` | Qué entró | `entrada_id`, `insumo_id`, `cantidad`, `unidad` (`formato` / `base`), `cantidad_base`, `gasto_linea_id` (opc., para el precio), `actualizar_precio` |
| `sale_refunds` (ampliar) | Devolución | + `motivo_tipo` (`error_cobro` / `mal_estado` / `otro`) |
| `sale_refund_lineas` | Qué se devuelve | `refund_id`, `order_item_id`, `cantidad` |

- **Todo en unidad base** (ml, g, ud), con `numeric`. El dinero, en céntimos, como en todo el POS.
- **RLS solo admin** en las tablas; el camarero escribe solo con funciones `security definer` (recuento, baja, entrada) y nunca ve euros.
- **Nada se borra:** se anula con un movimiento contrario.
- **Funciones previstas:** `inventario_stock()` (el cálculo de §3), `_inventario_resta_venta()` (disparador sobre `order_items`), `inventario_registrar_baja`, `inventario_registrar_entrada`, `inventario_anular_entrada`, recuentos (`abrir`, `guardar_linea`, `pedir_volver_a_contar`, `confirmar`), `admin_importar_stock(archivo, filas, emparejamientos, confirmar)`, `admin_inventario_cobertura(desde, hasta)`.
- **Migraciones** con el prefijo del área: `…_gestion_inventario_….sql`. El disparador de la venta vive en una migración de inventario, no en las del TPV.
- **Rendimiento:** el disparador de la venta se ejecuta en cada cobro en producción. Tiene que ser rápido y no fallar nunca: un ingrediente sin control o un producto sin receta no dan error.

---

## 11. Casos y ejemplos (números inventados)

| Ingrediente | Formato | Unidad base | Rendimiento | Precio sin IVA |
|---|---|---|---|---|
| Mahou barril | Barril 30 L | 30.000 ml | 90 % (espuma) | 60,00 € |
| Coca-Cola lata | Caja 24 latas | 24 ud | 100 % | 12,00 € (0,50 €/lata) |
| Patata | Saco 10 kg | 10.000 g | 100 % | 8,00 € |

Recetas: **Caña** 200 ml de Mahou. **Jarra** 500 ml. **Bravas** 250 g de patata con merma del 20 %. **Coca-Cola** (venta directa) 1 lata. **Promo «Caña + bravas»** = 1 Caña + 1 Bravas.

**Compra.** Se registra en Gastos la factura del 14/12 (2 barriles y 3 cajas, 39,60 € sin IVA por las cajas): el stock no cambia y la factura sale «Sin entrada». Inventario → Entrada de mercancía → esa factura, recepción 14/12 10:30: 2 barriles = +60.000 ml; 3 cajas = +72 latas. Precio: 39,60 / 3 = 13,20 € la caja (antes 12,00 €): la lata pasa a 0,55 € y Rentabilidad recalcula el margen. La factura pasa a «Con entrada».

**Venta.**

| Se cobra | Resta |
|---|---|
| 1 Caña | 200 / 0,90 = 222,2 ml de Mahou |
| 1 Jarra | 500 / 0,90 = 555,6 ml |
| 1 Bravas | 250 / 0,80 = 312,5 g de patata |
| 1 Coca-Cola | 1 lata |
| 1 Promo «Caña + bravas» | 222,2 ml + 312,5 g |

Un barril da 135 cañas (135 × 222,2 = 30.000 ml) y la web marca 0 cuando se acaba. **Cobro por separado:** 4 Cañas y 2 Bravas; el primer pago cobra 2 Cañas (−444,4 ml); el segundo, el resto (−444,4 ml y −625 g).

**Devolución.** Error de cobro (3 Cañas cobradas, eran 2): se marca 1 Caña → +222,2 ml. En mal estado (1 Bravas): no vuelve; pérdida de 312,5 g (0,25 €).

**Recuento (Coca-Cola).** Recuento anterior 48 + entrada 72 − vendidas 100 − baja «Rotura» 1 = la web espera 19. Contado a ciegas: 17. Pérdida sin explicar: 2 latas (1,10 €). Merma real: (1 + 2) / (100 + 3) = 2,9 %, por debajo del 3 %. Al confirmar, el stock queda en 17. Barril: 1 lleno + uno a ½ = 45.000 ml.

**Entrada registrada tarde.** El lunes 21 se cuentan 17 latas. El martes 22 se registra la entrada de un pedido que llegó el viernes 18 (2 cajas, +48, recepción 18/12). El stock de hoy no cambia (esas latas ya estaban en las 17). El recuento del lunes pasa de «sobran 45» a «faltan 3».

**Cobertura.** Mahou: 108 L en 12 jornadas abiertas = 9 L por jornada. Quedan 40 L → 4,4 días (0,6 semanas): sale marcado.

**Stock negativo.** Llegan 2 cajas y nadie registra la entrada. La web marca 0 y se venden 5 → −5, en rojo, sin bloquear la venta. Al registrar la entrada con su hora de llegada: +43.

**Evento.** Acordados 1 barril de Estrella y 40 montaditos. Se cobran 3 cañas extra: −666,7 ml al cobrarlas. Al marcarlo «Realizado», el admin pone 1 barril y 34 montaditos: −30.000 ml de Estrella y la receta de 34 montaditos, con la fecha del evento.

**Importación inicial.** Una fila «Coca Cola» con «Stock inicial» 50 (UND) → la web propone el ingrediente «Coca-Cola lata» y el admin lo confirma: contado 50 ud. «Barril Estrella» con 1,5 (envases) → 45.000 ml. Un licor con 2,75 botellas en su hoja → 2,75 × 700 = 1.925 ml. Una fila vacía → «Sin contar». Todo queda en un recuento pendiente hasta que el admin lo confirma.

**Producción (INV8).** «Producción: 5 montados de lomo» → se restan los ingredientes de 5 recetas y sube «Montado de lomo preparado» a 5. Se venden 4 (−4 preparados, sin tocar los ingredientes). Al cierre queda 1: se cuenta para mañana o se da de baja como «Caducado».

---

## 12. Decisiones

### 🟢 Decididas (2026-12-21, dueño)

| Id | Decisión |
|---|---|
| INV-D1 | **El stock resta al cobrar**, según la receta, cuando una línea queda cobrada (`order_items.sale_id`). Con el cobro por separado, lo de cada pago |
| INV-D2 | **Resta = cantidad de la receta / rendimiento / (1 − merma)**, la misma fórmula del coste |
| INV-D3 | **Cada pérdida prevista va en un solo sitio:** la del producto comprado, en el rendimiento del ingrediente; la de servir, en la merma de la receta |
| INV-D4 | **Dos tipos de producto:** elaborado y venta directa. Por dentro, la venta directa es una receta de una línea |
| INV-D5 | **Venta directa sin merma prevista.** Su merma se mide en el recuento: pérdida / (vendido + pérdida) |
| INV-D6 | **Aviso de merma real** si un ingrediente pasa del 3 % en un recuento |
| INV-D7 | **Interruptor «Controlar stock»** por ingrediente. Apagado: sin movimientos. Encendido: «Sin contar» hasta el primer recuento |
| INV-D8 | **Se arranca con las bebidas: refrescos, vinos y copas.** El resto se enciende después |
| INV-D9 | **Todos los productos llevan receta** antes de publicar. Mientras tanto, lista «Se vende sin restar stock». La venta nunca se bloquea |
| INV-D10 | **Consumibles y menaje**, fuera de la primera versión |
| INV-D11 | **Las promos se abren en sus productos** y cada producto en su receta. Incluye el «Café socio» |
| INV-D12 | **Eventos:** los plazos no restan; los extras, al cobrar; el contenido acordado, al marcar el evento «Realizado», con lo que se sirvió de verdad y la fecha del evento |
| INV-D13 | **Cada movimiento guarda la cantidad calculada en ese momento.** Una devolución devuelve exactamente lo que se restó |
| INV-D14 | **Stock = último recuento + movimientos con hora efectiva posterior.** Cada movimiento lleva la hora en que pasó de verdad; uno registrado tarde con hora anterior al recuento solo corrige la pérdida de ese recuento |
| INV-D15 | **Las compras solo suman stock con una entrada de mercancía**, enlazada a una factura y con hora de recepción. Se crea desde Inventario o desde Gastos («Sumar al inventario»). La registran el camarero y el admin |
| INV-D16 | **Cantidad en formato de compra** («3 cajas» = 72 ud); unidad base para compras sueltas |
| INV-D17 | **La entrada propone actualizar el precio** del ingrediente, sin IVA: con el IVA de la factura o, si no lo trae, con el IVA por defecto del ingrediente |
| INV-D18 | **Facturas mezcladas:** la entrada solo recoge ingredientes con el control encendido |
| INV-D19 | **Anular una entrada** crea los movimientos contrarios; corregir, un ajuste. Nunca se borra. Anular la factura no toca el stock: avisa y ofrece anular la entrada |
| INV-D20 | **Entrada sin factura** con motivo (Regalo del proveedor, Traspaso, Otro). Solo admin |
| INV-D21 | **Baja rápida** con motivo (Rotura, Caducado, Consumo del personal, Invitación, Otro). Camareros y admin. Pérdida explicada en el recuento |
| INV-D22 | **Recuento ciego**, por camareros y admin, uno a uno; el admin revisa, pide «Volver a contar» si descuadra y confirma |
| INV-D23 | **Frecuencia:** semanal (lunes antes de abrir) y todo una vez al mes. Los días exactos, el equipo |
| INV-D24 | **Se cuenta en formato y sueltos;** barriles empezados en cuartos; licores y vinos por cuartos de botella |
| INV-D25 | **Recuento parcial** por lista, pero cada ingrediente entero en todos sus sitios |
| INV-D26 | **La hora del recuento es la de empezar.** Mejor con el bar cerrado; abierto, se acepta el pequeño error |
| INV-D27 | **Los euros de las pérdidas, solo el admin** |
| INV-D28 | **Stock inicial = primer recuento** (o la importación del Excel, confirmada). El día de publicar, antes de abrir |
| INV-D29 | **Stock negativo: nunca se bloquea la venta.** En rojo, con aviso |
| INV-D30 | **Informe de cobertura** en días y semanas (consumo de 2 semanas, solo jornadas abiertas), por proveedor; marcado lo que no llega a 5 días |
| INV-D31 | **Devoluciones con motivo** en el TPV: «Error de cobro» (vuelve), «En mal estado» y «Otro» (queda restado) |
| INV-D32 | **Siempre se marcan productos y cantidades** al devolver, con botón «Todo» |
| INV-D33 | **Módulo `gestion/inventario`**, migraciones `…_gestion_inventario_…`; la resta la hace la base de datos y el TPV no sabe que existe Inventario |
| INV-D34 | **Inventario y Gastos se prueban juntos en PRUEBAS y se publican juntos** |
| INV-D35 | **Producción de montados y pinchos** (INV8): se eligen al producir; resta los ingredientes al producir y el preparado al vender |
| INV-D36 | **La llave es el id del ingrediente** (`insumos.id`), nunca el producto de la carta |
| INV-D37 | **Columna Tipo** (Producto / Ingrediente) calculada por la web; al importar solo se comprueba |
| INV-D38 | **La primera importación empareja por nombre;** después, por id |
| INV-D39 | **El Excel solo importa el stock actual** («Stock inicial»; licores y vinos desde su hoja). Vacío = «Sin contar». Crea un recuento pendiente. El catálogo se importa aparte |
| INV-D40 | **Importación segura:** solo admin, vista previa, todo o nada, nunca borra, valores y no fórmulas, registro |
| INV-D41 | **Cantidades como las cuenta el bar** (UND sueltas, envases con decimales, botellas por cuartos) |
| INV-D42 | **Exportar con las mismas columnas que importar:** hoja para contar (ciega), catálogo e informe |
| INV-D43 | **La web es quien calcula;** el Excel sirve para meter y sacar datos |

### Pospuestas

| Id | Tema |
|---|---|
| INV-P1 | Pedidos a proveedores y «cantidad a pedir» (§8) |
| INV-P2 | Consumibles y menaje con modo «solo recuento» |
| INV-P3 | Resúmenes de licores para promos («Resumen licores», «Carta por familia») en la web |
| INV-P4 | R4 de Rentabilidad (coste real de cada venta): **después de Inventario** |

---

## 13. Fases

| Fase | Contenido | Depende de | Hecha cuando… (en PRUEBAS) |
|---|---|---|---|
| **INV0** Decisiones ✅ | Este documento | — | §12 en 🟢 |
| **INV1** Base y ficha 🟡 en PRUEBAS | `insumos` ampliado (interruptor, tipo, IVA por defecto, ubicación); `stock_movimientos`; `inventario_stock()`; entrada sin factura y baja; Panel → Inventario: lista de stock y ficha; `#/inventario` (baja); «Venta directa» en el editor de la Carta | INV0 | Entrada de 3 cajas → 72 latas; baja de 1 → 71; con el interruptor apagado no hay movimientos; un camarero no ve euros |
| **INV2** Catálogo desde Excel 🟡 | Crear y actualizar ingredientes desde Excel (revisar si basta con `admin_importar_insumos` o hay que ampliarla: licores, interruptor, IVA) | INV1 | Todos los ingredientes del Excel existen en Supabase; reimportar igual no cambia nada |
| **INV3** Recuentos e importación del stock 🟡 | Recuento ciego, parcial, en formato y sueltos, cuartos; revisión, «Volver a contar» y confirmación; pérdidas en cantidad, € y %; aviso del 3 %; importar el stock actual por nombre (licores desde su hoja); exportar hoja para contar, catálogo e informe | INV2 | El ejemplo de la Coca-Cola da 2 latas y 2,9 %; contar solo bebidas no toca la patata; un id o nombre inexistente da error y no importa nada; una celda vacía queda «Sin contar»; el stock importado no cambia nada hasta confirmarlo; exportar e importar el mismo archivo no cambia nada |
| **INV4** Resta al cobrar 🟡 (INV4a ventas en PRUEBAS; INV4b eventos) | Disparador sobre `order_items.sale_id`; fórmula de INV-D2; promos abiertas; extras de eventos al cobrar y contenido al marcarlo «Realizado»; negativos permitidos. **La de más riesgo:** toca el cobro, que funciona en producción. Su propio PR | INV3 | La tabla «Venta» de §11; cobro por separado; los plazos de un evento no restan; una venta con stock 0 se cobra igual; un producto sin receta se cobra sin error |
| **INV5** Entrada de mercancía | §5 entera: entradas desde Inventario y desde Gastos, precio sin IVA, hora de recepción, anular y corregir, listas de control | INV4, G1 de Gastos probada | El ejemplo de la compra sube el stock y el margen; registrar una factura no cambia el stock; la entrada tardía de §11; anular una factura avisa y no toca el stock |
| **INV6** Cobertura y avisos | Informe de cobertura; avisos de negativos y de merma; «Se vende sin restar stock» | INV4 | El ejemplo del barril da 4,4 días y sale marcado |
| **INV7** Devoluciones | Motivo con botones y productos marcados en el TPV (`operacion/tpv`, su función); el stock vuelve por disparador de inventario | INV4 | Los casos de devolución de §11; el cierre de caja cuadra igual que antes |
| **INV8** Producción | Montados y pinchos «Se prepara antes», producción, stock de preparados | INV4 | El ejemplo de §11: 5 preparados, 4 vendidos, 1 que se cuenta o se da de baja |

**Después de INV1–INV7:** todo junto con Gastos en PRUEBAS → PR a `main` → publicar con el bar cerrado → recargar el TPV → importar el stock del Excel y confirmarlo (o contar) antes de abrir (INV-D28). R4 de Rentabilidad, después (INV-P4).

**Coordinación:** INV4 e INV7 tocan el cobro y las devoluciones del TPV. Se avisa a Yeiner antes de empezar y, por E-D21 (`ENTORNOS.md`), se pregunta antes de publicar si hay trabajo de otra persona en `staging`.

**Pendientes que no bloquean INV1:**

- [ ] Los días de recuento: los decide el equipo.
- [ ] El IVA por defecto de cada ingrediente: confirmarlo con la gestoría.
- [ ] Probar G1 de Gastos en PRUEBAS antes de INV5.
- [x] ~~¿Se mantiene la columna «Mínimo» del Excel?~~ No (2026-12-22): está vacía y la sustituye la cobertura de INV6 (aviso con menos de 5 días).

---

## Historial

- **2026-12-26** — **INV4b programada** (rama `inventario-inv4b`, PR solo a `staging`). Migración `20261227120000_gestion_inventario_eventos.sql`: tabla `inventario_eventos` (un apunte vivo por evento; anulado no se cambia, ninguno se borra), `stock_movimientos.evento_apunte_id`, funciones `admin_inventario_eventos` (por apuntar: confirmados o realizados, ya empezados, de los últimos 30 días; y apuntados), `admin_inventario_evento` (lo acordado), `admin_inventario_evento_apuntar` (ver qué resta o apuntar) y `admin_inventario_evento_anular`. Web: pestaña Inventario → «Eventos». Decidido con el dueño: **resta al terminar el evento, con lo que se sirvió de verdad (lo que sobra no resta)**; como los eventos no guardan hora de fin, el admin pone «¿A qué hora terminó?» (por defecto ahora si es de hoy, o las 23:59 del día del evento; nunca antes del inicio ni futura); los productos de la carta restan por receta, los conceptos libres se enlazan a un ingrediente y se pueden añadir ingredientes; «Sin consumo de stock» apunta sin restar; corregir = anular el apunte entero y volver a apuntarlo; solo el admin. Si el evento terminó antes del último recuento, no cambia el stock de hoy (corrige la pérdida de ese recuento, INV-D14). Probado en un Postgres local (158 comprobaciones con INV1 a INV4a): 35 de 40 cañas + 1 barril, sin receta, fin antes del inicio o futuro, cancelado, futuro y antiguo fuera de la lista, doble toque, ya apuntado, anular y volver a apuntar, sin consumo.

- **2026-12-26** — **INV4a programada** (rama `inventario-inv4a`, PR solo a `staging`). Migración `20261226120000_gestion_inventario_ventas.sql`: disparador `order_items_inventario_al_cobrar` sobre `order_items.sale_id` (como la membresía; el TPV no cambia): producto → receta, promo → `promotion_items` → recetas; resta = cantidad × receta / rendimiento / (1 − merma), solo con «Controlar stock», con la hora del cobro y la nota «2 × Caña»; `stock_movimientos.order_item_id` enlaza cada movimiento con su línea (una línea nunca resta dos veces; INV7 sabrá qué devolver). Nunca bloquea el cobro: stock a 0 o negativo, producto sin receta o un fallo inesperado (que queda en `inventario_incidencias` y sale como aviso en Panel → Inventario). Los plazos de eventos no restan. Decidido con el dueño: INV4 en dos PR (INV4a ventas, INV4b eventos); **el contenido de los eventos no resta al pasar a «Realizado»**, porque un evento pasa a «Realizado» solo al terminar de pagarse, que puede ser antes de celebrarse: se apuntará en una pestaña Inventario → Eventos con lo que se sirvió y la fecha del evento (INV4b); obsequios, sorteos y «Café socio» restan (se sirven); lo cobrado antes de INV4 no se resta hacia atrás (el stock parte del recuento). Probado en un Postgres local (134 comprobaciones con INV1 a INV3): la tabla «Venta» de §11, la promo, 2 cañas, sin receta, plazo, sin control, negativo y un fallo provocado que no para el cobro.

- **2026-12-25** — **INV3 programada** (rama `inventario-inv3`, PR solo a `staging`). Migración `20261225120000_gestion_inventario_recuentos.sql`: tablas `recuentos` y `recuento_lineas` (un solo recuento abierto o por revisar a la vez; confirmados y descartados no se cambian ni se borran); el stock pasa a ser **último recuento confirmado + movimientos con hora posterior** (`_inventario_stock_json` rehecha; estado «Bien» una vez contado); funciones del personal (`inventario_recuento_abrir`, `_actual`, `_guardar`, `_terminar`, que nunca devuelven lo esperado) y del admin (`admin_inventario_recuento`, `_volver_a_contar`, `_quitar`, `_confirmar`, `_descartar`, `admin_inventario_recuentos`, `admin_inventario_importar_stock`); la ficha enseña también los recuentos. La pérdida (esperado − contado, bajas del periodo, merma real % y aviso del 3 %) se calcula en vivo, así que un movimiento apuntado tarde con hora anterior la corrige; al confirmar se guarda la foto (esperado y coste). Web: pestaña «Recuentos» (contar, revisar con volver a contar y quitar, confirmar, descartar, historial con la pérdida en €), «Recuento» en `#/inventario` (a ciegas, primero lo que falta, 0 si no queda nada), e «Importar / Exportar → Stock»: lee «Stock inicial» de «Inventario general» (en unidades o envases según «Se cuenta en») y la columna «Botellas…» de «Licores y vinos» unida por «Clave» (aviso si «ml botella» no coincide con la web); crea un recuento por revisar que no cambia nada hasta confirmarlo; descarga la hoja para contar y el stock actual (importarlo tal cual deja el stock igual). Decidido con el dueño: licores desde «Botellas…», no desde «Stock actual»; un ingrediente con «Controlar stock» apagado no se importa (aviso); un solo recuento a la vez (varias personas cuentan dentro); todo con número al terminar, y el admin puede quitar lo que no se contó; parcial por categorías y ubicaciones. La merma % sale «sin ventas» hasta INV4. Probado en un Postgres local (118 comprobaciones con INV1 e INV2, incluido el ejemplo de la Coca-Cola: espera 19, contadas 17, 2 latas y 2,9 %) y la lectura con el Excel real (31 filas de «Inventario general» y 117 de licores; «Izaguirre» y «Sipsmith» están repetidas en «Licores y vinos» y darán error hasta corregirlas).

- **2026-12-22** — **INV2 programada** (rama `inventario-inv2`, PR a `staging`). Panel → Inventario → «Importar / Exportar»: lee la hoja «Inventario general» del Excel de inventario (Categoría, Producto, Medida, Contenido por envase; Id si viene del panel) y el precio sin IVA de su hoja «Productos». El navegador propone la pareja de cada fila (Id → emparejamiento guardado → mismo nombre sin mayúsculas, acentos ni signos → parecido, que decide el admin; por defecto se crea nuevo) y la base de datos enseña qué pasaría y solo aplica si no hay errores. Migración `20261222120000_gestion_inventario_catalogo.sql`: tabla `inventario_emparejamientos` (la usará INV3), `admin_inventario_emparejamientos` y `admin_inventario_importar_catalogo`; tipo «inventario_catalogo» en `costes_importaciones`. Decidido con el dueño: crea lo que falta y nunca cambia precio, medida, contenido ni categoría de lo que ya existe (lo mandan Rentabilidad y Costes.xlsx; si el contenido no coincide, solo avisa); medida distinta o precio a 0, error; al importar se enciende «Controlar stock» en las bebidas (Refrescos, Vino, Licores, cerveza, vermut, Zumos; comida, café y otros apagadas, se cambia en la vista previa; solo enciende, nunca apaga); la columna «Mínimo» no se usa. «Descargar catálogo» con el Id (INV-D42). Probada la migración en un Postgres local (65 comprobaciones con INV1) y la lectura con el Excel real (196 filas, una sin precio).

- **2026-12-21** — **INV1 programada** (rama `inventario-inv1`, PR a `staging`). Migración `20261221120000_gestion_inventario_base.sql`: `insumos` + `controlar_stock`, `tipo_articulo`, `iva_defecto_pct` y `ubicacion`; tablas `stock_movimientos`, `entradas_mercancia` y `entrada_lineas` (sin permisos directos, inmutables); funciones `inventario_stock` (camarero y admin; euros solo al admin), `inventario_registrar_baja`, `admin_inventario_ingredientes`, `admin_inventario_ajustes`, `admin_inventario_entrada_sin_factura`, `admin_inventario_movimientos` y `admin_inventario_anular`. Módulo `src/areas/gestion/inventario`: Panel → Inventario (Stock, Entrada sin factura, Baja, Ajustes, ficha con anular) y `#/inventario` (baja rápida y stock sin euros). «Venta directa» en el editor de recetas (Carta y Rentabilidad): una línea «1 ud» del artículo. Decidido en el plan: antes del primer recuento, la cantidad sale de los movimientos con la etiqueta «Sin contar»; el valor del stock usa precio de compra / cantidad del formato (sin descontar la merma); la entrada sin factura admite una hora pasada (hasta 90 días), nunca futura; ubicación en texto libre con sugerencias; corregir = anular y registrar de nuevo (corregir cantidad llega en INV5). Probada la migración en un Postgres local (46 comprobaciones). Las ventas todavía no restan (INV4).

- **2026-12-21** — **INV0 cerrada.** Documento creado con el dueño a partir de `staging`. Decididas INV-D1 a INV-D43: resta al cobrar con la fórmula del coste (rendimiento y merma), elaborado y venta directa, stock = último recuento + movimientos con hora efectiva, entrada de mercancía separada de la factura (desde Inventario o desde Gastos), recuento ciego confirmado por el admin, bajas con motivo (incluida Invitación), devoluciones con motivo y productos en el TPV, eventos (extras al cobrar, contenido al marcar «Realizado»), informe de cobertura en lugar de aviso, arranque con refrescos, vinos y copas, importación del stock actual desde el Excel del bar (por nombre la primera vez, vacío = «Sin contar», licores desde su hoja) y catálogo aparte. Producción de montados y pinchos en INV8. R4 de Rentabilidad, después de Inventario.
