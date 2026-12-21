// Puerta del módulo (ARQUITECTURA.md, sección 4): lo único que importan los demás módulos.
export * from '@/areas/operacion/caja/cierre';
export { CierreJornadaModal, HojaCierre } from '@/areas/operacion/caja/CierreJornada';
// Apertura de caja (CAJA.md, C1)
export * from '@/areas/operacion/caja/apertura';
export { AbrirCajaModal } from '@/areas/operacion/caja/AbrirCaja';
export { BotonEfectivoCaja, CajaProvider, EstadoCajaTpv, useAsegurarCaja } from '@/areas/operacion/caja/CajaGuard';
// Movimientos de caja (CAJA.md, C2)
export * from '@/areas/operacion/caja/movimientos';
