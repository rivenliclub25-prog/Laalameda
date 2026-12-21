import { CheckCircle2, Clock, Image } from 'lucide-react';
import { formatEuros } from '@/plataforma/lib/formato';
import { DOCUMENTOS, METODOS_PAGO, type GastoDeHoy } from '@/areas/gestion/gastos/types';

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** Lo que ha registrado hoy quien está usando el formulario (G-D8): para no repetir un documento. Sin totales. */
export function MisGastosHoy({ gastos }: { gastos: GastoDeHoy[] }) {
  if (gastos.length === 0) return <p className="text-sm text-carbon/60">Hoy todavía no has registrado ningún gasto.</p>;
  return (
    <ul className="divide-y divide-carbon/10 rounded-r-sm border border-carbon/15 bg-white">
      {gastos.map((g) => (
        <li key={g.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="truncate font-semibold text-carbon">{g.proveedor}</p>
            <p className="text-xs text-carbon/60">
              {hora(g.creado_at)} · {DOCUMENTOS[g.documento]} · {(g.categorias ?? []).join(', ')} · {METODOS_PAGO[g.metodo_pago]}
            </p>
            <p className="mt-0.5 flex items-center gap-2 text-xs text-carbon/60">
              <span className="inline-flex items-center gap-1">
                <Image size={12} aria-hidden="true" /> {g.archivos === 1 ? '1 foto' : `${g.archivos} archivos`} ✔
              </span>
              {g.estado === 'por_repartir' ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[#7a4e00]">
                  <Clock size={12} aria-hidden="true" /> Por repartir (lo hace el admin)
                </span>
              ) : g.estado === 'anulado' ? (
                <span className="font-semibold text-vino">Anulado</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[#1f4a2b]">
                  <CheckCircle2 size={12} aria-hidden="true" /> Guardado
                </span>
              )}
            </p>
          </div>
          <span className="shrink-0 font-semibold tabular-nums text-carbon">{formatEuros(g.total_centimos)}</span>
        </li>
      ))}
    </ul>
  );
}
