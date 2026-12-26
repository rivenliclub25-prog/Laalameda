// Puerta del módulo (ARQUITECTURA.md, sección 4): lo único que importan los demás módulos.
// El TPV no importa nada de aquí: la resta por venta la hace la base de datos (INV4, regla 2).
// Gastos usa el editor de líneas y la entrada con factura en su formulario (INV5b); Inventario no importa nada de Gastos.
export * from '@/areas/gestion/inventario/types';
export {
  formatBase,
  textoCantidad,
  lineaEntradaVacia,
  lineaEntradaUsada,
  prepararLineasEntrada,
  type LineaEntradaEscrita,
} from '@/areas/gestion/inventario/logica';
export { LineasEntrada, ResumenEntrada } from '@/areas/gestion/inventario/components/LineasEntrada';
export { fetchStock, nuevoId as nuevoIdInventario, registrarEntradaConFactura } from '@/areas/gestion/inventario/api';
