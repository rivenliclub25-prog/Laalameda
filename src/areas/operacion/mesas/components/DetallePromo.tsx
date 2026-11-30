import { Ticket } from 'lucide-react';
import { TIPOS_PROMO, type LineaCuenta } from '@/areas/operacion/tpv';
import { formatEuros } from '@/plataforma/lib/formato';

// TPV, Mesas (ARQUITECTURA.md, A4c; antes dentro de MesasPanel.tsx).

/** Tipo de promo y ticket de una línea ("Pack · ticket ALA-7K3P · ahorro 2,00 €"). */
export function DetallePromo({ l }: { l: LineaCuenta }) {
  if (l.tipo_linea === 'producto') return null;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-xs font-semibold text-vino">
      <span>{TIPOS_PROMO[l.tipo_linea]}</span>
      {l.ticket_codigo && (
        <span className="inline-flex items-center gap-1">
          · <Ticket size={12} aria-hidden="true" /> {l.ticket_codigo}
        </span>
      )}
      {!l.ticket_codigo && l.estado === 'pendiente' && l.promo_id && <span>· con el ticket del socio</span>}
      {l.descuento_centimos ? <span className="font-normal text-carbon/60">· ahorra {formatEuros(l.descuento_centimos)}</span> : null}
    </span>
  );
}
