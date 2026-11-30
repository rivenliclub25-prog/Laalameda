import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { formatEuros, addDays } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { esDemoTiempo, fetchInformeTiempo, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';
import { DiasHoras } from '@/areas/gestion/informes/admin/DiasHoras';

/** Barras de «Por semana»: el vino validado de la marca. */
const BARRA = '#A3283A';

/** «24 nov – 30 nov» de una semana que empieza el lunes `semana`. */
function textoSemana(semana: string) {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  };
  return `${fmt(semana)} – ${fmt(addDays(semana, 6))}`;
}

function Caja({ titulo, subtitulo, onCsv, children, extra }: { titulo: string; subtitulo?: string; onCsv?: () => void; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label={titulo}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">{titulo}</h3>
          {subtitulo && <p className="text-xs text-carbon/55">{subtitulo}</p>}
        </div>
        <div className="flex items-center gap-3">
          {extra}
          {onCsv && (
            <button type="button" onClick={onCsv} className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino ${focusRing}`}>
              <Download size={14} aria-hidden="true" /> CSV
            </button>
          )}
        </div>
      </header>
      {children}
    </section>
  );
}

/** Panel → Ventas → Informes → «Ventas en el tiempo»: qué días y a qué horas se vende más, y cada semana. */
export function VentasTiempo({ desde, hasta, sufijo }: { desde: string; hasta: string; sufijo: string }) {
  const [datos, setDatos] = useState<InformeTiempo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    setLoading(true);
    setError(null);
    fetchInformeTiempo(desde, hasta).then(({ data, error: err }) => {
      if (!activo) return;
      setDatos(data);
      setError(err);
      setLoading(false);
    });
    return () => {
      activo = false;
    };
  }, [desde, hasta]);

  const semanas = useMemo(() => {
    if (!datos) return null;
    const max = Math.max(0, ...datos.por_semana.map((s) => s.neto_centimos));
    return { filas: datos.por_semana, max };
  }, [datos]);

  if (loading && !datos) {
    return (
      <p className="flex items-center justify-center gap-2 py-8 text-sm text-carbon/60" role="status">
        <Loader2 size={18} className="animate-spin text-vino" aria-hidden="true" /> Preparando las ventas en el tiempo…
      </p>
    );
  }
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!datos || !semanas) return null;

  const semanaIncompleta = (s: string) => s < desde || addDays(s, 6) > hasta;

  return (
    <div className={`space-y-6 ${loading ? 'opacity-60' : ''}`}>
      {esDemoTiempo() && (
        <p className="rounded-r-sm border border-dashed border-vino/50 bg-vino/5 px-3 py-2 text-xs font-semibold text-vino" role="note">
          DATOS DE EJEMPLO (solo en local y en la web de pruebas, con «&demo=1»): no son ventas reales.
        </p>
      )}

      <DiasHoras datos={datos} desde={desde} hasta={hasta} sufijo={sufijo} />

      <div>
        <Caja
          titulo="Por semana"
          subtitulo="De lunes a domingo. Neto = cobrado − lo devuelto esa semana."
          onCsv={() =>
            downloadTablaCsv(
              `informe-semanas-${sufijo}`,
              ['Semana (lunes)', 'Semana', 'Completa en el periodo', 'Ventas', 'Cobrado (€)', 'Devuelto (€)', 'Neto (€)', 'Venta media (€)'],
              semanas.filas.map((s) => [
                s.semana.split('-').reverse().join('/'),
                textoSemana(s.semana),
                semanaIncompleta(s.semana) ? 'No' : 'Sí',
                s.ventas,
                csvEuros(s.cobrado_centimos),
                csvEuros(s.devuelto_centimos),
                csvEuros(s.neto_centimos),
                csvEuros(s.ventas ? Math.round(s.cobrado_centimos / s.ventas) : 0),
              ])
            )
          }
        >
          {semanas.filas.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-carbon/55">Sin semanas en el periodo.</p>
          ) : (
            <ul className="space-y-2 px-4 py-3 text-sm">
              {semanas.filas.map((s) => (
                <li key={s.semana} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2">
                  <span className="text-carbon/80">
                    {textoSemana(s.semana)}
                    {semanaIncompleta(s.semana) && <span className="block text-[0.65rem] text-carbon/45">incompleta</span>}
                  </span>
                  <span className="h-4">
                    {s.neto_centimos > 0 && (
                      <span
                        className="block h-4 rounded-r-[4px]"
                        style={{ width: `${Math.max(2, (s.neto_centimos / semanas.max) * 100)}%`, backgroundColor: BARRA }}
                      />
                    )}
                  </span>
                  <span className="text-right tabular-nums">
                    <strong>{formatEuros(s.neto_centimos)}</strong>
                    <span className="block text-[0.7rem] text-carbon/50">
                      {s.ventas} {s.ventas === 1 ? 'venta' : 'ventas'}
                      {s.ventas > 0 && ` · media ${formatEuros(Math.round(s.cobrado_centimos / s.ventas))}`}
                      {s.devuelto_centimos > 0 && ` · devuelto ${formatEuros(s.devuelto_centimos)}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Caja>
      </div>
    </div>
  );
}
