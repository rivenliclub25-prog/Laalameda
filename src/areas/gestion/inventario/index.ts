// Puerta del módulo (ARQUITECTURA.md, sección 4): lo único que importan los demás módulos.
// El TPV no importa nada de aquí: la resta por venta la hace la base de datos (INV4, regla 2).
export * from '@/areas/gestion/inventario/types';
export { formatBase, textoCantidad } from '@/areas/gestion/inventario/logica';
