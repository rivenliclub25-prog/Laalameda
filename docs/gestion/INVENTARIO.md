# Inventario y merma real: propuesta y decisiones

Especificación viva del módulo **Inventario** (área **gestión**, `src/areas/gestion/inventario`, ver `ARQUITECTURA.md`). Complementa a `CONTEXT.MD`, `RENTABILIDAD.md`, `POS.md`, `EVENTOS.md` y `ENTORNOS.md`: léelos antes.

**Cómo se usa** (igual que `POS.md`, `RENTABILIDAD.md` y `EVENTOS.md`):

- Las decisiones van en la sección 6, con estado 🟡 Pendiente, 🟢 Decidida o ⚪ Pospuesta.
- No se programa ninguna fase hasta que estén 🟢 las decisiones de las que depende.
- Cada fase: plan de archivos → aprobación → código → prueba en PRUEBAS → producción con aprobación (flujo de `ENTORNOS.md`).

Última actualización: 2026-11-30 · Estado: **I0 (decisiones) en curso.** Hecho antes de empezar: la merma del Excel ya está en producción (ver §1).

---

## 0. La pregunta que contesta este módulo

> **¿Cuánto se pierde de verdad, en euros, y dónde?**

Hoy la web sabe cuánto **debería** perderse (la merma que el bar ha estimado en el Excel). No sabe cuánto se pierde **de verdad**, porque no sabe qué hay en el almacén ni qué ha entrado. Para saberlo hay que cruzar tres cosas:

```
  LO QUE HABÍA  +  LO QUE ENTRÓ  −  LO QUE QUEDA   =  LO QUE SALIÓ DE VERDAD      (inventario)
                                                    −  LO QUE SE VENDIÓ         (ventas × recetas)
                                                    ───────────────────────
                                                    =  PÉRDIDA REAL
                                     y se compara con la MERMA PREVISTA del Excel
```

---

## 1. Punto de partida

| Pieza | Estado |
|---|---|
| **Merma prevista por ingrediente** | ✅ **En producción desde el 2026-11-30.** «Merma %» de la hoja Materias Primas → `insumos.rendimiento_pct` (= 100 − merma) en los 93 ingredientes que la tienen, con histórico. Los costes de la web coinciden con los del Excel (comprobado en 9 productos). |
| **Coste de cada producto** | ✅ `_coste_producto` (recetas × coste por unidad, ya con la merma). |
| **Ventas por producto y promo** | ✅ `sales` + `order_items` (lo vendido de cada producto, y de las promos con contenido en `promotion_items`). |
| **Importación del Excel** | ✅ Ingredientes, recetas y precios. ⚠️ **Todavía no lee «Merma %»**: la próxima importación no la pisa (conserva la que hay), pero un cambio de merma en el Excel no llegaría a la web. Se arregla en I1. |
| **Existencias, recuentos, compras** | ❌ No existen. La hoja «pendientes empalme» del Excel lo pide: inventario, stock mínimo, pedidos. |
| **Mermas registradas** (roturas, consumo interno) | ❌ No existen. Diseñadas en `docs/features/gestion-comercial-membresias-tickets-mermas.md` (GC1); encajan aquí como «pérdida explicada». |

---

## 2. Las cuentas (todo en el servidor, calculado al leer)

Para cada ingrediente y un periodo entre **dos recuentos**:

| Concepto | Cálculo | Ejemplo (barril, 1 semana, ilustrativo) |
|---|---|---|
| **Salió de verdad** | recuento inicial + entradas − recuento final | 2 barriles + 3 − 1,5 = **3,5 barriles = 105 L** |
| **Debió salir por lo vendido** | Σ unidades vendidas × cantidad de la receta | 300 cañas × 250 ml + 60 cañones × 330 ml = **94,8 L** |
| **Pérdida real** | salió − debió salir | **10,2 L (9,7 %)** |
| **Merma prevista** | lo vendido × merma del Excel | 8 % → **8,2 L** |
| **Por encima de lo previsto** | pérdida real − prevista | **2 L ≈ 5,30 €** ⚠️ |

- Los **euros** se calculan con el precio de compra **sin** la merma (lo que cuesta de verdad cada litro perdido), para no contar la merma dos veces.
- **Lo vendido** sale de las ventas cobradas, con las **recetas de hoy** (igual que Rentabilidad, R-D17). Si una receta cambia a mitad de periodo, se avisa.
- Las **promos** cuentan lo que llevan (`promotion_items`). Las que no tienen contenido definido no se pueden traducir a ingredientes: se listan aparte como «vendido sin receta».
- Más adelante (fase con GC1), la **pérdida real** se parte en **explicada** (roturas, consumo interno registrados) y **sin explicar**.

---

## 3. Cómo se verá (simple de leer)

**Panel → Inventario**, con tres pestañas: **Pérdidas** (la principal), **Recuentos** y **Entradas**.

### Pérdidas

```
 ┌────────────────────┐ ┌────────────────────┐ ┌────────────────────┐
 │ PÉRDIDA REAL       │ │ PREVISTA (Excel)   │ │ POR ENCIMA         │
 │ 182,40 €           │ │ 141,10 €           │ │ +41,30 €  ⚠️       │
 │ 6,8 % de lo usado  │ │ 5,2 %              │ │ 3 ingredientes     │
 └────────────────────┘ └────────────────────┘ └────────────────────┘

 Entre el recuento del lunes 1/12 y el del lunes 8/12

 Ingrediente              Prevista   Real     Diferencia     €
 ⚠️ Barril Estrella         8 %      9,7 %    +1,7 puntos   +5,30
 ⚠️ Ginebra Larios          5 %     11,0 %    +6,0 puntos   +3,10
 ✅ Coca-Cola               5 %      4,1 %    −0,9 puntos   −0,80
 …
```

- **Tres cifras arriba** y una tabla ordenada por euros. Cada fila lleva icono y texto (✅ dentro de lo previsto · ⚠️ por encima · ❗ muy por encima), nunca solo color.
- Al tocar un ingrediente: el detalle (había, entró, queda, vendido y en qué productos) y su evolución recuento a recuento.
- Barras sencillas como las de Informes, con los colores de la marca.

### Recuentos (desde el móvil, en el almacén)

- Lista de ingredientes por zona o categoría, con **la unidad de compra**: «Barril Estrella: __ barriles», «Larios: __ botellas». Admite decimales (media botella = 0,5). El sistema lo pasa a ml o g.
- Botón «Guardar recuento». Queda con fecha, hora y quién lo hizo, y no se edita: si hay un error, se hace otro recuento.

### Entradas (lo que llega)

- «Ha llegado»: ingrediente, cantidad en unidad de compra y, si se quiere, precio del albarán. **Si el precio cambia, actualiza el precio de compra** (con su histórico, como hoy), y así la rentabilidad se mantiene al día sola.

---

## 4. Lo que se reutiliza

- **Ingredientes** (`insumos`, formato, unidad base, `coste_unitario`, `rendimiento_pct`), **recetas** y `_coste_producto` (núcleo `nucleo/catalogo`).
- **Ventas** (`sales`, `order_items`, `promotion_items`) y la **jornada** del bar (`_jornada_fecha`).
- **Histórico de precios** (`insumo_precios`) para las entradas con precio.
- Interfaz del panel: pestañas, `Modal`, `FormControls`, barras de Informes y `VentasTiempo`, CSV.
- Seguridad de siempre: RLS, todo por RPC `security definer`, permisos explícitos en cada migración, solo admin ve costes.

**No se toca:** el cobro del TPV (no hay disparadores en las ventas: lo vendido se calcula al leer), la carta, las promos ni los tickets.

---

## 5. Fases

| Fase | Contenido | Depende de | Hecha cuando… |
|---|---|---|---|
| **I0** Decisiones | Este documento | — | Todas las de §6 en 🟢 |
| **I1** Merma visible | La importación lee «Merma %» (con su cambio en la previsualización e histórico). En Rentabilidad: la merma de cada ingrediente en la lista y en la receta de cada producto («de ello, merma X €»), y una vista **Merma prevista** del periodo: € que se espera perder según lo vendido, por ingrediente y categoría | INV-D7 | Un cambio de merma en el Excel llega a la web al importar; la merma prevista de una semana cuadra con un cálculo a mano |
| **I2** Recuentos y entradas | Tablas, funciones y pantallas (móvil primero) de recuento y entrada de mercancía | INV-D1 a D5 | Se cuenta el almacén desde el móvil en menos de 15 minutos; una entrada con precio nuevo actualiza el coste |
| **I3** Pérdida real | Panel → Inventario → Pérdidas entre dos recuentos (§2 y §3), con CSV | I2, INV-D6, D8 | La pérdida de un ingrediente cuadra con un cálculo a mano en PRUEBAS |
| **I4** Explicada / sin explicar | Mermas registradas (GC1) restadas de la pérdida real | GC1 | — |
| **I5** Stock estimado y avisos | Existencias estimadas en vivo (último recuento + entradas − lo vendido) y aviso de stock bajo / pedido | I3, INV-D10 | — |

**Coordinación con la reorganización (`ARQUITECTURA.md`):** el código nuevo va ya en `src/areas/gestion/inventario` y las migraciones con prefijo `gestion_inventario_`. **I1 toca las pantallas de Rentabilidad**, que Yeiner moverá en A3c: se hace **antes o después** de ese PR de movimiento, nunca a la vez (se avisa en el equipo).

---

## 6. Decisiones

### Pendientes (I0)

| Id | Decisión | Recomendación |
|---|---|---|
| INV-D1 | **Qué se cuenta** | Empezar por **bebidas** (barriles, botellines, refrescos, licores, vinos): se cuentan rápido y son la mayor parte del dinero. La comida después, cuando el método funcione |
| INV-D2 | **En qué unidad se cuenta** | En la **unidad de compra** (barril, botella, caja), con decimales. El sistema la pasa a ml o g con el formato del ingrediente |
| INV-D3 | **Cada cuánto** | **Semanal** (lunes antes de abrir) para bebidas; mensual para comida. El informe compara dos recuentos cualesquiera |
| INV-D4 | **Cómo se registran las compras** | Pantalla «Entrada de mercancía» en el panel (móvil): ingrediente + cantidad, precio opcional. Sin entradas no hay pérdida real. (La hoja «Gastos» del Excel tiene importes, no cantidades: no sirve para esto) |
| INV-D5 | **Quién cuenta y quién ve** | Recuentos y entradas: admin y camareros. Pérdidas y euros: solo admin |
| INV-D6 | **Lo vendido: calculado al leer o descontado en cada venta** | **Calculado al leer** (ventas × recetas del periodo), como Rentabilidad. No se añade nada al cobro del TPV |
| INV-D7 | **La merma: ¿la manda el Excel o el panel?** | El Excel (se importa con «Merma %») y el panel puede corregirla a mano; el histórico guarda las dos |
| INV-D8 | **Umbral del aviso** | ✅ dentro de lo previsto · ⚠️ más de 2 puntos por encima · ❗ más de 5 puntos o más de 20 € en el periodo. Configurable en Ajustes |
| INV-D9 | **Eventos y promos sin contenido** | Se listan como «vendido sin receta» con su importe, para que se vea qué parte de las ventas no se puede cruzar. Completar el contenido de las promos lo arregla |
| INV-D10 | **Stock mínimo y pedidos** | ⚪ Pospuesto a I5 |

---

## 7. Riesgos

| Riesgo | Cómo se evita |
|---|---|
| Recuentos mal hechos → pérdidas falsas | Unidad de compra con decimales, recuentos inmutables (se corrige con otro) y el detalle siempre visible (había, entró, queda) |
| Olvidar registrar entradas → pérdida negativa o enorme | Aviso si un ingrediente «sale» más de lo que había más lo que entró, o si sale negativo |
| Contar la merma dos veces | Euros con el precio de compra sin merma (§2) |
| Recetas cambiadas a mitad de periodo | Se calcula con la receta de hoy y se avisa (como R-D17); el coste real por venta llega con R4 |
| Chocar con la reorganización de Yeiner | §5: código nuevo en su carpeta; I1 coordinado con el PR A3c |

---

## Historial

- **2026-11-30** — Sincronizada en producción la merma del Excel (93 ingredientes, `rendimiento_pct = 100 − merma`, con histórico; costes comprobados contra el Excel). Creado este documento con la propuesta, las cuentas, el diseño de las pantallas, las fases I0–I5 y las decisiones INV-D1 a INV-D10 con recomendación. Rama `inventario` desde `staging`.
