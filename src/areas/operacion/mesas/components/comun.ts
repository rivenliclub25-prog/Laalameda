import { type LineaCuenta } from '@/areas/operacion/tpv';

// Piezas comunes de las mesas del TPV (ARQUITECTURA.md, A4c; antes dentro de MesasPanel.tsx).

/** «23:10» */
export const horaCorta = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

export function minutosDesde(iso: string, now: number) {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export const ESTADO_LINEA: Record<LineaCuenta['estado'], { label: string; className: string }> = {
  pendiente: { label: 'Pendiente', className: 'border-piedra bg-piedra/15 text-carbon' },
  aceptada: { label: 'Por servir', className: 'border-vino/40 bg-vino/10 text-vino' },
  servida: { label: 'Servida', className: 'border-[#2f6b3f]/40 bg-[#2f6b3f]/10 text-[#1f4a2b]' },
  anulada: { label: 'Anulada', className: 'border-carbon/20 text-carbon/50' },
};
