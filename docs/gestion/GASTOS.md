# Gastos: facturas y cuentas de cobro con foto

Especificación viva del módulo **Gastos** (área **gestión**, `src/areas/gestion/gastos`, ver `ARQUITECTURA.md` §6). Complementa a `CONTEXT.MD`, `docs/operacion/CAJA.md` (sobre todo C2), `docs/gestion/RENTABILIDAD.md` y `docs/equipo/ENTORNOS.md`: léelos antes.

**Cómo se usa** (igual que `CAJA.md` y `RENTABILIDAD.md`):

- Las decisiones van en la sección 10, con estado 🟡 Pendiente, 🟢 Decidida o ⚪ Pospuesta.
- No se programa ninguna fase hasta que estén 🟢 las decisiones de las que depende.
- Cada fase: plan de archivos → aprobación → código → prueba en PRUEBAS → producción con aprobación.

Última actualización: 2026-12-30 · Estado: **G1 (con C2 de `CAJA.md`), G1b, el pago con efectivo de la caja y G2a (factura rápida) en `staging`**, pendientes de probar en PRUEBAS. **Nada en producción:** se publica junto con Inventario (`INVENTARIO.md`, INV-D34) cuando el equipo lo decida. Pendiente: G1c (copia de las fotos).

> **Datos reales fuera del repositorio (R-D13).** El repositorio es público. Los documentos de gasto, los importes, el personal y las nóminas viven solo en Supabase (tablas solo para admin y un bucket privado). En este documento solo hay ejemplos inventados.

---

## 1. La idea

**Todo lo que gasta el bar se registra con la foto de su justificante: una factura o una cuenta de cobro. Sin foto, no hay gasto.** Gastos fijos y variables, mercancía, suministros, publicidad y nóminas. Registrarlo cuesta medio minuto desde el móvil o el TPV, y el admin ve en el panel cuánto se gasta, en qué, en qué zona, a quién, cómo se pagó y de dónde salió el dinero.

Se conecta con el resto **por la base de datos** (`ARQUITECTURA.md` §4, regla 2):

| Con | Qué aporta | Fase |
|---|---|---|
| **Caja** (`CAJA.md`, C2) | Un gasto pagado con efectivo de la caja **es** una salida de caja: se registra una sola vez y el cierre cuadra (G-D2) | G1 |
| **Ingredientes** (`insumos`) | Una línea de mercancía puede actualizar el precio de compra de un ingrediente; el margen de la carta se recalcula solo (R-D12) | G2 |
| **Rentabilidad** | Ventas − coste de lo vendido − gastos = beneficio real, por mes y por zona | G4 |
| **Inventario** (futuro, §8) | Las líneas de mercancía con artículo y cantidad serán las entradas de stock | Inventario |

---

## 2. Cómo se clasifica un gasto

Cada gasto tiene un **documento** (la foto) y una o varias **líneas**. Cada línea responde a dos preguntas; la segunda la propone el sistema solo:

1. **¿Qué es?** → tipo y categoría (§3).
2. **¿Para dónde?** → zona (§4). Al elegir «Cerveza» sale **Barra**; al elegir «Carne», **Cocina**. Solo se cambia si no encaja (limones para la cocina).

Además, del gasto entero:

3. **¿Qué documento es?** → factura o cuenta de cobro (§5).
4. **¿Cómo se pagó?** → tarjeta, transferencia, domiciliación, efectivo de la caja, efectivo fuera de la caja o pendiente (§6).
5. **¿De dónde sale el dinero?** → del bar o del **Respaldo** (§7).

Si la categoría es fija o variable **lo sabe la categoría**: nadie lo marca.

### Facturas mezcladas: la categoría va en cada línea

```
DOCUMENTO  (lo que hay en el papel)        LÍNEAS  (en qué se ha gastado)
───────────────────────────────────        ──────────────────────────────────────────────────
Mercadona · 02/12 · 23,40 €                Verdura y fruta  Cocina  Patatas 5 kg       8,90 €
Factura · efectivo de la caja · foto ✔     Limpieza         Barra   Servilletas, Fairy 14,50 €
                                                                          Suma = 23,40 € ✔
```

- **Una sola categoría** (la luz, la factura de Mahou): se elige y la línea se crea sola por el total.
- **Varias categorías:** el camarero solo marca las que hay («Verdura y fruta + Limpieza») y el gasto queda **«Por repartir»**. El admin reparte los importes desde el panel, con la foto delante; la pantalla dice «Faltan 4,20 € por repartir» (G-D6).
- **Artículo opcional en cada línea** (G2): «Patatas 5 kg» puede ser solo un texto o enlazar con un ingrediente del catálogo.

---

## 3. Tipos y categorías

Lista inicial; el admin puede añadir, renombrar u ocultar categorías desde el panel (no se borran).

| Tipo | Categorías | Fijo o variable | Zona por defecto |
|---|---|---|---|
| **Mercancía** (se vende) | Cerveza, Refrescos, Destilados, Vino, Café e infusiones, Hielo · Carne, Verdura y fruta, Pan, Congelados, Despensa | Variable | Bebida → Barra · Comida → Cocina |
| **Consumibles** (se gasta, no se vende) | Limpieza, Desechables, Papelería y ticketera, CO₂ | Variable | Barra (Limpieza: General) |
| **Menaje y equipamiento** | Copas y vasos, Vajilla, Utensilios, Maquinaria | Variable | Copas y vasos → Barra · resto → elegir |
| **Local y suministros** | Alquiler, Luz, Agua, Gas, Internet y teléfono, Comunidad | Fijo | General |
| **Mantenimiento** | Reparaciones, Revisiones (extintores, cámara…) | Variable | Elegir |
| **Servicios** | Gestoría, Seguros, Música (SGAE), Software, Comisiones del banco y del datáfono | Fijo | General |
| **Publicidad** | Redes sociales, Carteles y flyers, Eventos y DJ, Colaboraciones | Variable | General |
| **Personal** | Nóminas, Seguridad Social, Extras, Formación | Fijo | Personal (la nómina, la zona de la persona: §9) |
| **Impuestos y tasas** | Tasa de terraza, IBI, Basuras, Licencias | Fijo | General |
| **Otros** | Otros | — | General |

- **Personal solo lo usa el admin** (G-D5). El resto, camarero y admin.
- **El descuento de una promo no es un gasto de publicidad:** eso ya lo calcula Rentabilidad → Promos.
- **El IVA no es un gasto:** se guarda aparte, opcional (G-D9).

---

## 4. Zonas

Las zonas son **donde se produce o se usa**, no donde se sienta el cliente. La terraza y la sala van con la barra.

| Zona | Qué incluye |
|---|---|
| **Barra** | Barra, sala y terraza: bebida, hielo, CO₂, copas, servilletas de mesa |
| **Cocina** | Alimentos, aceite, gas de la cocina, utensilios de cocina |
| **General** | Lo que es de todo el bar: alquiler, luz, gestoría, seguros, tasa de terraza, publicidad |
| **Personal** | Nóminas y lo demás de Personal |

- «Barra frente a cocina» en la rentabilidad (G4) se calcula por **lo que se vende** (bebida o comida) frente a los gastos de cada zona; no por dónde se sienta el cliente.
- **Idea apuntada (no es de este módulo):** saber cuánto factura la terraza se hace marcando las mesas del TPV como terraza; es un informe de ventas (G-P5).

---

## 5. El documento: factura o cuenta de cobro

**No todo gasto tiene factura.** Al hacer la foto se elige qué es:

| Documento | Cuándo | Campos que pide |
|---|---|---|
| **Factura** | Proveedores, suministros, tiendas | Proveedor, fecha, total, nº de factura (opcional), IVA (opcional) |
| **Cuenta de cobro** | Quien cobra sin factura: un DJ, un servicio puntual, una persona que hace un arreglo | Quién cobra (nombre y, opcional, documento de identidad), fecha, total, concepto |

- **La foto es obligatoria en los dos casos.** Se pueden añadir varias fotos o un PDF (documentos de varias páginas).
- Las nóminas se registran con su recibo (§9); para el sistema son un tipo de documento más: **Recibo de nómina**.
- En el panel se filtra por tipo de documento, para preparar lo que pida la gestoría.

---

## 6. Cómo funcionará

### Factura rápida (G2a, lo que se abre por defecto en `#/gasto`)

La factura que llega con la mercancía, ya repartida y con lo que toque sumado al inventario, en una pantalla y con un solo botón (G-D20). Se abre también desde el TPV («Pagar un gasto», con «Efectivo de la caja» ya elegido).

1. **📷 Foto de la factura** (obligatoria).
2. **Proveedor** (de la lista o uno nuevo, con CIF opcional), **nº de factura** (obligatorio, G-D19) y **fecha** (hoy).
3. **Líneas**, una por producto: **producto**, **categoría** y **zona** (sale sola, se puede cambiar), **valor** (el total de la línea) y, en las de Mercancía, **«Sumar al inventario»** con el ingrediente y la cantidad («3 cajas + 5»). Un ingrediente no puede ir en dos líneas. Hasta 30 líneas.
4. **¿Los valores llevan IVA?** Sí / No. Con «No», el **IVA total de la factura** (0 vale).
5. **¿Cómo se pagó?**
6. **Total**, calculado (suma de las líneas + IVA aparte): «Comprueba que coincide con el total de la factura». **Guardar.**

**Centro y subcentro** (G-D21): el centro es la zona (Barra, Cocina, General; Personal solo admin); el subcentro, el tipo y la categoría (Mercancía → Refrescos). No hay otra clasificación.

«Otro tipo de gasto» abre el formulario de abajo (cuenta de cobro de un DJ, Respaldo…).

### Otro tipo de gasto (formulario de siempre)

1. **📷 Foto** (obligatoria; abre la cámara trasera) y **¿qué es?**: Factura · Cuenta de cobro.
2. **¿En qué se ha gastado?** Botones grandes con las categorías, una o varias. La zona sale sola.
3. **Proveedor o quién cobra** (se autocompleta), **nº de factura** (obligatorio en las facturas, G-D19), **fecha** (hoy por defecto) y **total**.
4. **¿Cómo se pagó?** Efectivo de la caja · Tarjeta · Transferencia · Domiciliación · Efectivo (fuera de la caja) · Pendiente de pagar. *«Efectivo de la caja» crea también la salida de caja (como desde el TPV, abajo) y solo vale con la fecha de hoy: la salida se apunta en la jornada abierta.*
5. **Guardar.** Aviso si parece repetido (mismo proveedor, fecha y total).

El admin, además, puede marcar **Respaldo** (§7) y registrar Personal (§9).

### Pagar un gasto con efectivo de la caja (TPV, junto con C2)

En el TPV, **«Sacar efectivo»** (C2 de `CAJA.md`) pregunta para qué:

- **«Pagar un gasto»** → el mismo formulario, con el método fijado en «Efectivo de la caja». Al guardar se crean **a la vez** el gasto y la salida de caja (una sola función, en una transacción). El cierre cuenta esa salida: no sale descuadre.
- **«Retirar a la caja fuerte»** y **«Otro»** → solo la salida de caja, con motivo.
- «Meter efectivo» sigue como estaba previsto en C2.

Sin caja abierta no se puede pagar desde la caja (`CAJA_NO_ABIERTA`).

### Qué ve el camarero

Solo el formulario y **lo que él mismo ha registrado hoy** (para no repetir un documento). No ve la lista del bar, ni los totales, ni Personal ni el Respaldo (G-D8).

### Panel → Gastos (solo admin)

- **Lista** con miniatura de la foto, filtros (periodo, tipo, categoría, zona, documento, proveedor, método, origen del dinero, fijo o variable, «Por repartir», «Pendientes de pagar») y totales.
- **Detalle:** la foto grande junto a los datos para repartir, corregir, marcar como pagado o anular (con motivo; no se borra nada).
- **Resumen del periodo:** por tipo y categoría, por zona, fijos frente a variables, por proveedor y por método; comparación con el mes anterior; y aparte, **«Respaldo: X € en este periodo»**.
- **Exportar** a Excel (`xlsxEscribir.ts`) para la gestoría, con el tipo de documento y el enlace a cada foto.
- **Proveedores** (nombre y CIF opcional) y **Personal** (§9).
- **Categorías:** añadir, renombrar u ocultar.

---

## 7. De dónde sale el dinero: del bar o del Respaldo

Algunas compras no las paga el bar con lo que genera: una cafetera nueva que pone el dueño o un socio. Ese dinero se llama **Respaldo**.

- **Del bar** (por defecto): la caja o la cuenta del bar.
- **Respaldo:** dinero que se pone desde fuera.

**Reglas** (G-D13, G-D14):

- **La mercancía (alimentos y bebida) siempre sale del bar:** es el núcleo del negocio. Una línea de Mercancía no puede ir con Respaldo; lo comprueba la base de datos.
- El Respaldo es para lo demás: equipamiento, reformas, maquinaria, alguna inversión puntual.
- **Solo el admin** marca un gasto como Respaldo.
- Un gasto con Respaldo **no puede pagarse con efectivo de la caja** (el dinero no sale de la caja del bar).
- **En los informes:** el beneficio del bar se calcula solo con lo que paga el bar, y aparte se ve cuánto ha puesto el Respaldo (por periodo y acumulado). Así no se mezcla lo que genera el bar con lo que se le mete de fuera.

---

## 8. Inventario y rentabilidad (fase futura, documentada)

> **Actualizado el 2026-12-21: manda `docs/gestion/INVENTARIO.md` (INV0 cerrada).** Allí se decidió que **registrar una factura no suma stock**: el stock entra con una **entrada de mercancía** de Inventario, enlazada a la factura y con su hora de recepción (INV-D15). Las tablas de Gastos no cambian (`gasto_lineas` no lleva `insumo_id` ni cantidad). En Gastos solo se añaden el botón «Sumar al inventario» y la marca «Con entrada / Sin entrada» de cada factura de Mercancía. El precio del ingrediente desde la línea sigue en G2. El esquema de abajo queda como idea original.

> **Hecho con Inventario (INV5a y INV5b, 2026-12-26, en PRUEBAS):** en `#/gasto`, con una categoría de Mercancía aparece «5. ¿Ha llegado ya la mercancía?» para apuntar los ingredientes y su importe con la factura; las facturas de Mercancía llevan la marca «Con entrada / Sin entrada» con su filtro y el botón «Sumar al inventario»; el precio del ingrediente se actualiza desde la entrada (`insumo_precios.origen = factura`). Con dos o más categorías se puede poner el importe de cada una y la factura queda repartida; si no, queda «Por repartir» y **también la puede repartir un camarero** (apartado «Por repartir» de `#/gasto`; no Respaldo ni nóminas; cambiar un reparto hecho, solo el admin).

> **Texto original (antes de Inventario):** Inventario no está empezado. Esta sección deja escrito cómo encajará, para que Gastos no haga nada que luego haya que deshacer. Tendrá su propio documento (`docs/gestion/INVENTARIO.md`) y su propio módulo (`gestion/inventario`).

**Comprar no es lo mismo que gastar.** 10 kg de patatas no son un coste hasta que se venden en raciones. Por eso la mercancía pasará por el inventario:

```
DOCUMENTO DE GASTO (línea de Mercancía con artículo y cantidad)
        │
        ▼
INVENTARIO  ── sube el stock y actualiza el precio de compra del ingrediente
        │
VENTA EN EL TPV ── receta ── baja el stock y apunta el coste real de esa venta (R4 de RENTABILIDAD.md)
        │
        ▼
RENTABILIDAD
   Ventas
 − Coste de lo vendido          (mercancía, desde las recetas y el inventario)
 = Margen bruto                 ← lo que Rentabilidad ya enseña hoy
 − Personal
 − Resto de gastos del bar      (local y suministros, servicios, publicidad, impuestos…; sin el Respaldo)
 = BENEFICIO REAL               (del mes y por zona: barra frente a cocina)
```

**Lo que Gastos deja preparado:**

- Las líneas tienen `insumo_id`, `cantidad` y `unidad` (opcionales; se usan desde G2).
- La mercancía va en su propio tipo, con zona, y siempre sale del bar.
- Mientras no haya inventario, la mercancía cuenta **en euros**: «este mes, X € de comida frente a Y € vendidos en comida» (G4).

**Lo que tendrá que decidir Inventario** (apuntado, sin decidir):

- Control por artículo y cantidad (stock real) o solo por euros.
- **Recuentos:** el stock del sistema solo es fiable si cada cierto tiempo se cuenta lo que hay de verdad (mermas, roturas, despistes). Quién cuenta, qué y cada cuánto.
- Unidades de compra frente a unidades de receta (una caja de 24 tercios frente a 1 tercio; un barril frente a ml), que ya resuelve en parte `insumos` (`cantidad_formato`, `unidad_base`).

---

## 9. Personal y nóminas

Lista de **personal**, solo para el admin:

| Campo | Ejemplo |
|---|---|
| Nombre | (nombre de la persona) |
| Zona | Barra o Cocina |
| Forma de pago | **Al mes** (importe fijo) o **por hora** (tarifa) |
| Importe | 1.200 €/mes o 9,50 €/hora |
| Activo | Sí / No (no se borra: se da de baja) |

**Registrar una nómina:** se elige a la persona y el mes. Si cobra **al mes**, se propone su importe; si cobra **por hora**, se piden las horas y se calcula (42 h × 9,50 € = 399,00 €). El importe se puede ajustar (extras, días sin trabajar) con nota. La foto del recibo es obligatoria. La zona de la línea es la de la persona.

**Privacidad:**

- Solo admins registran y ven Personal: la base de datos lo comprueba, no solo la pantalla.
- Un recibo de nómina lleva datos personales (DNI, cuenta bancaria…). Va al mismo bucket privado y **sin miniatura en la lista**.
- El personal es una tabla propia, no `profiles`: un empleado no necesita cuenta en la web. Si la tiene, se puede enlazar más adelante (G-P6).
- Seguridad Social y extras se registran como líneas de su categoría.

---

## 10. Decisiones

### 🟢 Decididas (2026-12-02, dueño)

| Id | Decisión |
|---|---|
| G-D1 | **Registran gastos el camarero y el admin** |
| G-D2 | **Un solo paso en el TPV para pagar con efectivo de la caja:** «Sacar efectivo → Pagar un gasto» crea el gasto y la salida de caja a la vez. **C2 de `CAJA.md` se hace junto con Gastos** (sustituye a C-P4). **Ampliada el 2026-12-03:** también desde el formulario (`#/gasto`, camarero y admin) eligiendo «Efectivo de la caja», solo con la fecha de hoy (`GASTO_CAJA_FECHA`), y al marcar como pagado un gasto pendiente (`admin_pagar_gasto_caja`). La hoja del cierre lista cada movimiento |
| G-D3 | **Foto obligatoria** en todos los gastos (varias fotos o PDF si hace falta) |
| G-D4 | **Copia de seguridad de las fotos** (cómo, en G-D11) |
| G-D5 | **Se registra todo:** fijos, variables, publicidad y Personal. Personal, solo admin |
| G-D6 | **Reparto:** el camarero marca las categorías; con más de una, el gasto queda «Por repartir» y reparte el admin |
| G-D7 | **Artículos** (Fairy, copas, servilletas): el catálogo de ingredientes se amplía con un tipo (mercancía / consumible / menaje) y las recetas solo muestran mercancía. **Se hace en G2**; en G1, líneas con categoría, zona y texto |
| G-D8 | **El camarero** ve solo lo que registró él hoy, sin totales |
| G-D9 | **IVA:** total con IVA obligatorio; IVA opcional (para la gestoría). Las líneas que actualicen un ingrediente van sin IVA (R-D14) |
| G-D10 | **Anular un gasto pagado con la caja:** se anula el gasto con motivo y no se toca la salida de caja (el dinero salió). Si fue un error de importe, «Meter efectivo» en el TPV |
| G-D11 | **Copia de las fotos:** usuario de Supabase solo para copias, con permiso de solo lectura del bucket, y copia incremental cifrada a un repositorio privado `Laalameda-facturas` (§11). Sin la clave `service_role` |
| G-D12 | **Gastos fijos que se repiten** (alquiler, gestoría): en G1 se registran uno a uno; «Repetir del mes pasado» y aviso de los que faltan, en G3 |
| G-D13 | **Respaldo:** nombre del dinero que se pone desde fuera del bar. Solo el admin lo marca; no se puede pagar desde la caja; se informa aparte y no resta del beneficio del bar |
| G-D14 | **La mercancía (alimentos y bebida) siempre sale del bar**, nunca del Respaldo |
| G-D15 | **Categorías y zonas** de §3 y §4. La terraza y la sala van con la barra. Publicidad es un tipo propio |
| G-D16 | **Documento:** al hacer la foto se elige **Factura** o **Cuenta de cobro** (y Recibo de nómina para Personal) |
| G-D17 | **Personal registrado** en una lista propia (nombre, zona, al mes o por hora, importe). La nómina se calcula desde ahí |
| G-D18 | **Inventario:** solo documentado (§8); se hará en su propio módulo |

### 🟢 Decididas (2026-12-30, dueño): G2a, factura rápida

| Id | Decisión |
|---|---|
| G-D19 | **Nº de factura obligatorio** en toda factura nueva (formulario, factura rápida y TPV), comprobado por la base de datos (`GASTO_SIN_NUMERO`); al corregir una factura no se puede dejar vacío. Las antiguas sin número siguen valiendo (se ven, se reparten y se pagan). La cuenta de cobro y la nómina no lo piden. En un ticket del súper, el número del ticket |
| G-D20 | **Factura rápida por defecto en `#/gasto`:** una línea por producto con categoría, zona y valor; total calculado; un solo botón. La guarda `registrar_factura_rapida` en una transacción (gasto, salida de caja si toca, reparto completo y entrada): si algo falla, no queda nada |
| G-D21 | **Centro = zona; subcentro = tipo y categoría.** Sin clasificación nueva |
| G-D22 | **IVA:** las líneas del gasto suman el total con IVA. Con «sin IVA», el IVA de la factura se reparte en proporción al valor de cada línea (céntimos sobrantes a la mayor) y la entrada recibe el valor sin IVA. Con «con IVA», la entrada recibe el valor con IVA; si el ingrediente no tiene IVA por defecto, suma stock sin cambiar el precio y avisa |
| G-D23 | **La mercancía siempre llega con su factura:** la factura rápida solo registra facturas; «Sumar al inventario» solo en Mercancía (consumibles y menaje, por ahora no dejan stock). El enlace con el ingrediente vive en `entrada_lineas`, no en `gasto_lineas` (INV-D15) |
| G-D24 | **El camarero** registra la factura rápida igual que el admin, sin Respaldo, nóminas ni zona Personal, y sin recibir costes de ingredientes. Cambiar un reparto ya guardado, solo el admin (INV-D44) |

### Pospuestas

| Id | Tema |
|---|---|
| G-P1 | Leer el documento automáticamente con IA (OCR): servicio externo con su clave y su coste |
| G-P2 | Amortizar compras grandes en varios meses (hoy: el Respaldo las separa del beneficio del bar) |
| G-P3 | ~~Entradas de stock desde las líneas~~: sustituida por la entrada de mercancía de Inventario (`INVENTARIO.md` §5, INV-D15) |
| G-P4 | Vencimientos y avisos de gastos pendientes de pagar |
| G-P5 | Ventas de la terraza (marcar mesas del TPV como terraza; informe de ventas, no de gastos) |
| G-P6 | Enlazar a una persona del personal con su cuenta de la web (camarero) |
| G-P7 | Registro de horas trabajadas (fichaje) para calcular la nómina por hora sola |

---

## 11. Modelo de datos (hecho en G1)

| Tabla | Para qué | Campos clave |
|---|---|---|
| `proveedores` | A quién se compra o quién cobra | `id`, `nombre` (único sin mayúsculas), `documento_identidad` (CIF/NIF, opc.), `notas`, `activo` |
| `gasto_tipos` | Los tipos de §3 (fijos) | `id` (`mercancia`, `consumibles`, …), `nombre`, `orden` |
| `gasto_categorias` | Las categorías de §3 | `id` (texto), `nombre`, `tipo_id`, `fijo` (bool), `zona_defecto`, `solo_admin`, `orden`, `activa` |
| `personal` | §9 (G1b) | `id`, `nombre` (único sin mayúsculas), `zona` (`barra` / `cocina`), `forma_pago` (`mes` / `hora`), `importe_centimos` (al mes o la tarifa por hora), `activo`, `notas` |
| `gastos` | El documento | `id`, `documento` (`factura` / `cuenta_cobro` / `nomina`), `fecha`, `proveedor_id`, `personal_id` (nóminas), `numero` (opc.), `concepto`, `total_centimos`, `iva_centimos` (opc.), `metodo_pago`, `origen` (`bar` / `respaldo`), `pagado_at` (nulo = pendiente), `caja_movimiento_id`, `estado` (`por_repartir` / `completo` / `anulado`), `notas`, `creado_por`, `creado_at`, `anulado_por`, `anulado_at`, `motivo_anulacion` |
| `gasto_lineas` | En qué se gastó | `gasto_id`, `categoria_id`, `zona`, `descripcion`, `importe_centimos`, `horas` (nóminas por hora); **G2:** `insumo_id`, `cantidad`, `unidad` |
| `gasto_archivos` | Fotos o PDF | `gasto_id`, `ruta`, `tipo`, `bytes`, `orden` |
| `gasto_eventos` | Registro (como `ticket_events`) | `gasto_id`, `tipo` (`creado`, `repartido`, `corregido`, `pagado`, `anulado`), `actor`, `at`, `detalle` |
| `caja_movimientos` (C2) | Entradas y salidas de efectivo | Ver `CAJA.md` §4 |

- **Zonas:** `barra`, `cocina`, `general`, `personal` (valores fijos con `check`).
- **Dinero en céntimos**, como en todo el POS.
- **`estado = completo`** solo si las líneas suman el total exacto (lo comprueba la base de datos).
- **Reglas en la base de datos:** Mercancía no puede ir con `origen = respaldo` (G-D14); `respaldo` no puede pagarse con la caja; Personal y `respaldo` solo admins.
- **Bucket privado `facturas`** en Supabase Storage (máximo 10 MB por archivo; JPEG, PNG, WebP o PDF). Ruta `AAAA/MM/<gasto_id>/<n>.<ext>`. **El id del gasto lo genera el navegador** antes de subir la foto: es la ruta y también el «doble toque = un gasto». Subir: camarero y admin, solo con esa ruta; leer: solo admin (y el usuario de copias, G1c), con enlaces temporales. Nadie modifica ni borra. Nada público.
- **Foto obligatoria en el servidor:** la función que guarda comprueba que el archivo existe en el bucket, en la carpeta de ese gasto, y que lo subió quien llama (`storage.objects.owner_id`). Sin foto → `GASTO_SIN_FOTO`. Tipo y tamaño se leen de Storage.
- **Aviso de repetido:** mismo proveedor, fecha y total que otro gasto sin anular → `GASTO_REPETIDO`; el formulario ofrece «No es el mismo: guardar igualmente».
- **Las fotos de prueba no se borran:** Supabase no deja borrar archivos de Storage con SQL, así que el reinicio de PRUEBAS vacía las tablas pero no el bucket.
- **Fotos comprimidas en el navegador** (unos 1.400 px, JPEG, ~150–250 kB) antes de subir.

**Funciones** (todas `security definer`, `search_path` fijo, permisos explícitos):

- `registrar_gasto(id, datos, archivos)`: camarero y admin; doble toque = un gasto; Personal y Respaldo solo admins. `gastos_opciones()` (tipos, categorías y nombres de proveedores) y `mis_gastos_hoy()`.
- `pos_pagar_gasto_caja(id, datos, archivos)`: crea la salida de caja con la función de caja `_caja_registrar_movimiento` y el gasto, en una transacción. Exige caja abierta.
- `admin_gastos_listar(desde, hasta)` (más los que siguen por repartir o pendientes), `admin_gasto_detalle`, `admin_repartir_gasto`, `admin_corregir_gasto` (el total de uno pagado con la caja no se cambia), `admin_marcar_pagado`, `admin_anular_gasto` (con motivo; G-D10), `admin_proveedores`, `admin_guardar_proveedor`, `admin_guardar_categoria`, `admin_gastos_espacio`.
- El resumen del periodo se calcula en el navegador con la lista (`logica.ts`), sin una función aparte.
- **Reglas comprobadas por la base de datos** al terminar cada transacción (disparador diferido): al menos una línea, «completo» suma el total exacto, Mercancía nunca con Respaldo. Los gastos no se borran (`GASTO_NO_SE_BORRA`).
- **G1b** (`20261203120000_gestion_gastos_personal.sql`): `admin_personal`, `admin_guardar_personal`, `admin_registrar_nomina(id, datos, archivos)`. Una nómina es un gasto con documento `nomina`, **sin proveedor** (los nombres del personal no van a `proveedores`, que el camarero ve al autocompletar), con `personal_id` y `nomina_mes`, y una línea «Nóminas» con la zona de la persona y las `horas`. Siempre del bar (sin Respaldo). Al corregirla no se convierte en factura (`NOMINA_NO_SE_CONVIERTE`).
- **G2:** `admin_actualizar_precio_desde_linea(linea)`: nueva línea en el histórico del ingrediente (`insumo_precios`, origen `factura`).

Migraciones de G1: `20261202150000_gestion_gastos.sql`, `20261202160000_operacion_caja_movimientos.sql` (C2) y `20261202170000_gestion_gastos_caja.sql` (pagar con la caja).

**Dónde va el código** (`ARQUITECTURA.md` §4): todo en `gestion/gastos` (`api.ts`, `types.ts`, `logica.ts`, `exportarGastos.ts`, `components/FormularioGasto.tsx`, `components/MisGastosHoy.tsx`, `pages/GastoPage.tsx`, `admin/GastosSection.tsx` con `DetalleGasto`, `ResumenGastosView`, `ProveedoresView` y `CategoriasView`). El TPV **no importa** nada de Gastos: su botón «Efectivo → Sacar → Pagar un gasto» **navega** a la página del formulario (`#/gasto?origen=caja`), que carga el router con `lazy()`. Las dos escrituras (gasto + salida de caja) las hace la función de la base de datos (regla 2). «Meter / Sacar efectivo» (C2) va en `operacion/caja` (`movimientos.ts`, `MovimientoCaja.tsx`, botón `BotonEfectivoCaja`). La ruta `#/gasto` la protege `CamareroRoute` con `tambienAdmin` (camareros y admins). Las fotos se reducen en el navegador con `plataforma/lib/imagen.ts`.

---

## 12. Copia de seguridad de las fotos

La copia nocturna (`COPIAS.md`) vuelca **solo la base de datos**: las fotos de Storage no están dentro (G-D4, G-D11).

- **Sin la clave `service_role`** (regla de `CLAUDE.md`): un **usuario de Supabase solo para copias** (`copias@…`), con un permiso que solo le deja **leer** el bucket `facturas`; su contraseña, en un secreto del repositorio.
- **Incremental y sin borrar:** los justificantes se guardan años (las normas fiscales piden conservarlos varios años; confirmar el plazo con la gestoría). Cada noche se copian solo las fotos nuevas, cifradas con `gpg`, a un repositorio **privado** aparte (`Laalameda-facturas`), que **no** se rehace cada noche como `Laalameda-copias` (E-D12).

### Espacio (aviso)

- El plan gratuito de Supabase da **1 GB de Storage**. Con fotos de ~200 kB y unos 10 documentos al día salen ~3.600 al año (~0,7 GB): **llega más o menos para un año**.
- Antes del límite habrá que elegir: comprimir más, dejar los documentos antiguos solo en la copia o pasar a Supabase Pro (E-P1). Panel → Gastos mostrará el espacio usado.

---

## 13. Fases

| Fase | Contenido | Depende de | Hecha cuando… |
|---|---|---|---|
| **G0** Decisiones ✅ | Este documento | — | §10 en 🟢 |
| **G1** Registro y caja · 🟡 en PRUEBAS (#77, #79) | Tablas, categorías y zonas de partida, bucket privado, `registrar_gasto`, formulario con foto (factura / cuenta de cobro), Panel → Gastos (lista, detalle, repartir, pagar, anular, resumen, Excel), C2 de Caja y pagar con efectivo de la caja desde el formulario y el panel | — | Las pruebas de PRUEBAS |
| **G1b** Personal y nóminas · 🟡 en PRUEBAS (#78) | Lista de personal, nómina al mes o por hora, recibo sin miniatura | G1 | Una nómina por horas calcula bien y un camarero no la ve |
| **G1c** Copia de las fotos | Usuario de copias y workflow nocturno | G1 | Una foto nueva aparece cifrada en `Laalameda-facturas` a la mañana siguiente |
| **G2** Artículos y precios | **G2a ✅ en PRUEBAS:** factura rápida con reparto y entrada (G-D19 a G-D24). Pendiente: leer la foto automáticamente (la pantalla ya acepta un borrador), catálogo ampliado (consumibles, menaje) | G1 | — |
| **G3** Fijos | «Repetir del mes pasado» y aviso de los fijos que faltan este mes | G1 | — |
| **G4** Beneficio real | Ventas − coste de lo vendido − gastos del bar, por mes y por zona, con el Respaldo aparte | G1, (mejor con R4 de `RENTABILIDAD.md` e Inventario) | El beneficio de un mes cuadra con un cálculo a mano |

**Coordinación:** G1 toca el TPV y el cierre de caja (C2). Se avisa a Yeiner antes de empezar y, por E-D21 (`ENTORNOS.md`), se pregunta antes de publicar si hay trabajo de otra persona en `staging`. Publicar con el bar cerrado (después hay que recargar el TPV).

---

## Historial

- **2026-12-30** — **G2a programada** (rama `gastos-rapido`, PR solo a `staging`). Migraciones `20261231130000_gestion_gastos_numero_factura.sql` (`_gasto_crear` y `admin_corregir_gasto` con `GASTO_SIN_NUMERO`) y `20261231140000_gestion_gastos_factura_rapida.sql` (`registrar_factura_rapida`: comprueba las líneas, calcula el total, reparte el IVA, crea el gasto con `_gasto_crear` o `pos_pagar_gasto_caja`, guarda el reparto con `_gasto_guardar_lineas` y la entrada con `inventario_entrada_con_factura`, todo en una transacción; doble toque = un gasto, una entrada y una salida). Web: `components/FacturaRapida.tsx` (por defecto en `#/gasto`, acepta un borrador), `factura.ts` (reparto del IVA), «Otro tipo de gasto» con el formulario de siempre y el nº de factura visible y obligatorio. 315 comprobaciones en Postgres local (48 nuevas: las 11 pruebas del encargo y más).
- **2026-12-26** — **Cambios por Inventario (INV5a y INV5b, solo en `staging`, PR #108 y #111).** Migraciones `20261228130000_gestion_gastos_con_entrada.sql` (`_gasto_json` con `es_mercancia` y `entradas`) y `20261229120000_gestion_gastos_reparto_personal.sql` (`gastos_por_repartir()` y `repartir_gasto()` para el camarero). En `#/gasto`: importe por categoría, mercancía dentro de la factura (factura y después entrada, con reintento) y «Por repartir». En Panel → Gastos: marca y filtro «Con entrada / Sin entrada», «Sumar al inventario» y aviso al anular una factura con entrada. Las tablas de Gastos no cambian.
- **2026-12-03** — **Pagar con el efectivo de la caja desde el formulario y desde el panel** (rama `gastos-caja-formulario`, pedido por el dueño). Ejemplo: se inicia la caja con 120 €, se paga Mercadona con 20 € de la caja desde `#/gasto` y el cierre espera 100 € y muestra «Gasto: Mercadona −20,00 €». Migración `20261203150000_gestion_gastos_caja_fecha.sql`: `pos_pagar_gasto_caja` exige la fecha de la jornada (o la de hoy) y `admin_pagar_gasto_caja` paga un pendiente con la caja. La hoja de un cierre guardado (impresa y Panel → Ventas → Cierres) lista los movimientos hasta la hora del cierre, con quién los hizo.
- **2026-12-03** — **G1b programada** (rama `gastos-g1b`). El dueño aprobó: nota obligatoria si el importe no coincide con el calculado; una segunda nómina de la misma persona y mes avisa y se puede guardar igualmente (anticipo y resto); el «mes» es el trabajado y la «fecha», la del pago. Panel → Gastos → «Personal y nóminas»: alta, edición y baja, y «Registrar nómina» con la foto del recibo (sin miniatura en la lista ni vista previa; en la ficha, solo el enlace). El selector de fotos pasa a `components/SelectorArchivos.tsx`, compartido por los dos formularios. Probado en local con PGlite: 42 h × 9,50 € = 399,00 €, ajuste sin nota, nómina repetida, sin foto, camarero sin acceso, de baja, y que los nombres del personal no salen en el autocompletado del camarero.
- **2026-12-02** — **G1 programada junto con C2** (rama `gastos-g1`, un PR a `staging`). El dueño aprobó el plan con las recomendaciones: el camarero no ve miniaturas (solo «✔ foto»), ve los nombres de los proveedores para autocompletar, y como mucho 5 fotos o PDF de 10 MB por gasto. Ajustes al modelo: el id del gasto lo genera el navegador (ruta de la foto y doble toque); la salida de caja la crea la función de caja `_caja_registrar_movimiento` (regla 3 de `ARQUITECTURA.md`); `gastos.caja_movimiento_id` se añade en la migración de pagar con la caja; Personal (`personal_id`, recibo de nómina) queda para G1b. Probado antes de subir con PGlite (Postgres en local) sobre un esqueleto de Supabase: foto obligatoria, Respaldo, Personal, reparto, doble toque, y un cierre con 150 € de apertura, 620 € en efectivo, +20 € de cambio, −100 € a la caja fuerte y un gasto de 40 € pagado con la caja, que cuadra al contar 650 €.
- **2026-12-02** — Creado el documento (G0). El dueño decide G-D1 a G-D5: registran camarero y admin, pago con efectivo de la caja en un solo paso del TPV (C2 de `CAJA.md` junto con Gastos), foto obligatoria, copia de las fotos, y se registra todo, nóminas incluidas. Categoría por línea para facturas mezcladas.
- **2026-12-02** — **G0 cerrada.** Aceptadas las recomendaciones G-D6 a G-D12. Clasificación en dos preguntas (qué es y para dónde) con categorías por tipo, fijo o variable según la categoría, y zonas Barra (con sala y terraza), Cocina, General y Personal (G-D15). Publicidad como tipo propio. Documento factura o cuenta de cobro (G-D16). **Respaldo** para el dinero de fuera del bar; la mercancía siempre sale del bar (G-D13, G-D14). Lista de personal con nómina al mes o por hora (G-D17). Inventario solo documentado (§8, G-D18). Siguiente: plan de archivos de G1.
