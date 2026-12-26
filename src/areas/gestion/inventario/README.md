# gestion/inventario

Stock de cada ingrediente: entradas, bajas, recuentos y, más adelante, la resta por venta. Especificación en `docs/gestion/INVENTARIO.md`.

| Archivo | Qué hace |
|---|---|
| `types.ts` | Tipos, motivos de baja y de entrada, estados del stock |
| `logica.ts` | Formato de compra ↔ unidad base («3 cajas + 5» = 77 ud), textos de cantidad |
| `stock.ts` | Leer el stock del Excel («Stock inicial» de «Inventario general» y las botellas de «Licores y vinos»), emparejar y las hojas para contar y de stock actual |
| `catalogo.ts` | Leer «Inventario general» (y el precio de «Productos»), proponer parejas y la hoja para descargar el catálogo |
| `api.ts` | Llamadas a las funciones de `20261221120000_gestion_inventario_base.sql` y `20261222120000_gestion_inventario_catalogo.sql` y `20261225120000_gestion_inventario_recuentos.sql` |
| `components/` | `CantidadFormato` (envases + sueltos), `BajaForm`, `ListaStock`, `RecuentoCiego` (camarero y admin) |
| `admin/` | `InventarioSection` (pestaña del panel), `FichaIngrediente`, `EntradaSinFactura`, `AjustesInventario`, `ImportarCatalogo`, `ImportarStock`, `RecuentosView` (revisar, confirmar e historial), `EventosView` (lo servido en cada evento, INV4b) |
| `pages/InventarioPage.tsx` | `#/inventario` para el personal: baja rápida, recuento ciego y stock sin euros |

**Reglas:**

- Todo en unidad base (ml, g, ud). El stock se guarda tal como se compra (sin descontar la merma).
- Las tablas no se leen directamente: todo pasa por funciones. Los euros solo llegan al admin.
- Nada se borra: anular crea el movimiento contrario.
- Stock = último recuento confirmado + movimientos con hora posterior. Quien cuenta nunca ve lo esperado.
- El TPV no importa nada de este módulo (ARQUITECTURA.md §4, regla 2).
