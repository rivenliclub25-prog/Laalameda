// Puerta del módulo (ARQUITECTURA.md, sección 4): lo único que importan los demás módulos.
export * from '@/areas/operacion/tpv/pos';
export * from '@/areas/operacion/tpv/justificanteDatos';
export { Justificante, JustificanteModal } from '@/areas/operacion/tpv/Justificante';
export { VentaHecha } from '@/areas/operacion/tpv/VentaHecha';
export { ProductPicker } from '@/areas/operacion/tpv/ProductPicker';
export { TicketPromoModal, type TicketElegido } from '@/areas/operacion/tpv/TicketPromoModal';
