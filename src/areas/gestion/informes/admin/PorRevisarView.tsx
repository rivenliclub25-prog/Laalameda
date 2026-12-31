import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, formatJornada } from '@/plataforma/lib/formato';
import { translateTicketCode } from '@/plataforma/lib/ticketErrors';
import { AVISOS, TIPOS_OPERACION } from '@/areas/operacion/tpv';
import { fetchPorRevisar, marcarRevisada, necesitaRevision, type OperacionRevisar } from '@/areas/gestion/informes/porRevisar';

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Importe de la operación: lo que cobró el servidor o, si no llegó a cobrarse, lo que vio el camarero. */
function importe(o: OperacionRevisar): number | null {
  const r = o.resultado?.total_centimos;
  if (typeof r === 'number') return r;
  const m = o.mostrado?.total_centimos;
  return typeof m === 'number' ? m : null;
}

/** Panel → Ventas → «Por revisar» (SIN-CONEXION.md, F5): lo que llegó sin conexión con avisos. */
export function PorRevisarView({ onCambio }: { onCambio?: () => void }) {
  const [todas, setTodas] = useState(false);
  const [ops, setOps] = useState<OperacionRevisar[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notas, setNotas] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await fetchPorRevisar(!todas);
    // «Ver también las revisadas»: solo las que tuvieron algo que revisar.
    setOps((data ?? []).filter((o) => todas ? o.estado === 'por_revisar' || o.avisos.length > 0 : true));
    setError(err);
    setLoading(false);
  }, [todas]);

  useEffect(() => {
    load();
  }, [load]);

  const revisar = async (o: OperacionRevisar) => {
    setGuardando(o.id);
    const { error: err } = await marcarRevisada(o.id, notas[o.id]?.trim() || null);
    setGuardando(null);
    if (err) {
      setError(err);
      return;
    }
    await load();
    onCambio?.();
  };

  return (
    <section aria-label="Por revisar">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-carbon/70">
          Lo que el TPV hizo sin conexión y llegó con algún aviso (precio distinto, después del cierre, una mesa que ya estaba abierta…) o no se
          pudo registrar de forma normal. Nada se ha cobrado ni borrado solo: revísalo y márcalo como revisado.
        </p>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-carbon/75">
            <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} className="h-4 w-4 accent-vino" />
            Ver también las revisadas
          </label>
          <button type="button" onClick={load} aria-label="Actualizar" className={`flex h-10 w-10 items-center justify-center rounded-full text-carbon/60 hover:bg-carbon/10 ${focusRing}`}>
            <RefreshCw size={17} />
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12" role="status">
          <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
          <span className="sr-only">Cargando…</span>
        </div>
      ) : ops.length === 0 ? (
        <div className="mt-4 rounded-r-lg border border-dashed border-piedra/70 bg-white/50 px-6 py-10 text-center">
          <CheckCircle2 size={28} className="mx-auto text-[#2f6b3f]" aria-hidden="true" />
          <p className="mt-2 font-semibold text-carbon">No hay nada por revisar.</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {ops.map((o) => {
            const euros = importe(o);
            const pendiente = necesitaRevision(o);
            return (
              <li key={o.id} className={`rounded-r-md border bg-white p-4 shadow-sm ${o.estado === 'por_revisar' ? 'border-[#b3261e]/40' : 'border-piedra/60'}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold text-carbon">
                    {TIPOS_OPERACION[o.tipo] ?? o.tipo}
                    {euros !== null && <span className="ml-2 tabular-nums">{formatEuros(euros)}</span>}
                    {o.jornada && <span className="ml-2 text-sm font-normal capitalize text-carbon/60">· jornada {formatJornada(o.jornada)}</span>}
                  </p>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${o.estado === 'por_revisar' ? 'bg-[#fbe9e7] text-[#8c1d18]' : 'bg-[#fff4d6] text-[#7a4e00]'}`}>
                    {o.estado === 'por_revisar' ? 'No se pudo registrar' : 'Registrada con avisos'}
                  </span>
                </div>
                {o.avisos.length > 0 && (
                  <ul className="mt-2 list-inside list-disc text-sm text-[#7a4e00]">
                    {o.avisos.map((a) => (
                      <li key={a}>{AVISOS[a] ?? a}</li>
                    ))}
                  </ul>
                )}
                {o.motivo && <p className="mt-2 text-sm text-[#8c1d18]">Motivo: {translateTicketCode(o.motivo.split(/[\s:]/)[0])}</p>}
                <p className="mt-2 text-xs text-carbon/60">
                  Hecha a las {fecha(o.hecha_at)} por {o.hecha_por ?? '—'}
                  {o.aplicada_at !== o.hecha_at ? ` · registrada a las ${fecha(o.aplicada_at)}` : ''} · llegó a las {fecha(o.llegada_at)}
                  {o.enviada_por && o.enviada_por !== o.hecha_por ? `, enviada por ${o.enviada_por}` : ''}
                </p>
                {o.revisada_at ? (
                  <p className="mt-2 text-xs font-semibold text-[#2f6b3f]">
                    Revisada el {fecha(o.revisada_at)}
                    {o.nota_revision ? `: ${o.nota_revision}` : ''}
                  </p>
                ) : (
                  pendiente && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={notas[o.id] ?? ''}
                        onChange={(e) => setNotas((n) => ({ ...n, [o.id]: e.target.value }))}
                        maxLength={500}
                        placeholder="Nota (opcional)"
                        aria-label="Nota de la revisión"
                        className="min-w-0 flex-1 rounded-r-sm border border-carbon/25 bg-white px-3 py-2 text-sm outline-none focus:border-vino"
                      />
                      <button type="button" onClick={() => revisar(o)} disabled={guardando === o.id} className={`btn-vino disabled:opacity-60 ${focusRing}`}>
                        {guardando === o.id ? 'Guardando…' : 'Revisado'}
                      </button>
                    </div>
                  )
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
