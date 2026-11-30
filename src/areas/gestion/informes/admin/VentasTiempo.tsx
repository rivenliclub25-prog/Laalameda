import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, Loader2, Star, Table2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { formatEuros, addDays } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, DIAS_CORTOS, fetchInformeTiempo, ordenHora, textoHora, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

/**
 * Rampa secuencial de un solo tono (el vino de la marca), de claro a oscuro: más oscuro = más ventas.
 * #A3283A es el vino validado para las barras (StatsSection); #6E1423 es el vino de la marca.
 * Claridad OKLCH de cada paso, siempre bajando (validada con la guía de dataviz). Los pasos claros tienen
 * poco contraste con el blanco: por eso cada casilla dice su valor al tocarla y hay «Ver tabla».
 * Las casillas sin ventas no llevan color: van huecas, con borde discontinuo, para no confundirse con el primer paso.
 */
const RAMPA = ['#EDC9CF', '#E3AEB6', '#CC7483', '#A3283A', '#6E1423'];
const BARRA = '#A3283A';

const estiloCelda = (valor: number, max: number) =>
  valor <= 0 || max <= 0
    ? { backgroundColor: 'transparent', border: '1px dashed rgba(27, 24, 21, 0.18)' }
    : { backgroundColor: RAMPA[Math.min(RAMPA.length - 1, Math.floor((valor / max) * RAMPA.length - 1e-9))] };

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
  const [verTabla, setVerTabla] = useState(false);
  const [celda, setCelda] = useState<{ dia: number; hora: number } | null>(null);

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

  const mapa = useMemo(() => {
    if (!datos) return null;
    const valores = new Map(datos.por_dia_hora.map((c) => [`${c.dia}-${c.hora}`, c]));
    const claves = datos.por_dia_hora.map((c) => ordenHora(c.hora));
    // Solo las horas entre la primera y la última con ventas (en orden de jornada), para que quepa en el móvil.
    const horas =
      claves.length === 0
        ? []
        : Array.from({ length: Math.max(...claves) - Math.min(...claves) + 1 }, (_, i) => (Math.min(...claves) + i + 8) % 24);
    const max = Math.max(0, ...datos.por_dia_hora.map((c) => c.cobrado_centimos));
    return { valores, horas, max };
  }, [datos]);

  const dias = useMemo(() => {
    if (!datos) return null;
    const filas = datos.por_dia.map((d) => ({ ...d, media: d.jornadas ? Math.round(d.cobrado_centimos / d.jornadas) : 0 }));
    const maxMedia = Math.max(0, ...filas.map((f) => f.media));
    const mejor = maxMedia > 0 ? filas.find((f) => f.media === maxMedia)?.dia ?? null : null;
    return { filas, maxMedia, mejor };
  }, [datos]);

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
  if (!datos || !mapa || !dias || !semanas) return null;

  const detalle = celda ? mapa.valores.get(`${celda.dia}-${celda.hora}`) : null;
  const semanaIncompleta = (s: string) => s < desde || addDays(s, 6) > hasta;

  return (
    <div className={`space-y-6 ${loading ? 'opacity-60' : ''}`}>
      <Caja
        titulo="Día y hora"
        subtitulo="Cobrado por día de la semana (de la jornada) y hora del cobro. Más oscuro = más ventas."
        extra={
          mapa.horas.length > 0 && (
            <button
              type="button"
              aria-pressed={verTabla}
              onClick={() => setVerTabla((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino ${focusRing}`}
            >
              <Table2 size={14} aria-hidden="true" /> {verTabla ? 'Ver mapa' : 'Ver tabla'}
            </button>
          )
        }
        onCsv={
          mapa.horas.length > 0
            ? () =>
                downloadTablaCsv(
                  `informe-dia-hora-${sufijo}`,
                  ['Día', ...mapa.horas.map(textoHora)],
                  DIAS.map((nombre, i) => [nombre, ...mapa.horas.map((h) => csvEuros(mapa.valores.get(`${i + 1}-${h}`)?.cobrado_centimos ?? 0))])
                )
            : undefined
        }
      >
        {mapa.horas.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-carbon/55">Sin ventas en el periodo.</p>
        ) : verTabla ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-carbon/55">
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Día</th>
                  {mapa.horas.map((h) => (
                    <th key={h} scope="col" className="px-2 py-2 text-right font-semibold tabular-nums">{textoHora(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-carbon/10">
                {DIAS.map((nombre, i) => (
                  <tr key={nombre}>
                    <th scope="row" className="px-3 py-1.5 text-left font-semibold">{nombre}</th>
                    {mapa.horas.map((h) => {
                      const c = mapa.valores.get(`${i + 1}-${h}`);
                      return (
                        <td key={h} className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                          {c ? formatEuros(c.cobrado_centimos) : <span className="text-carbon/30">—</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-4 py-4">
            <div className="overflow-x-auto pb-1">
              <div
                className="grid min-w-max gap-[2px]"
                style={{ gridTemplateColumns: `2rem repeat(${mapa.horas.length}, minmax(1.75rem, 1fr))` }}
                onMouseLeave={() => setCelda(null)}
              >
                <span aria-hidden="true" />
                {mapa.horas.map((h) => (
                  <span key={h} className="pb-1 text-center text-[0.65rem] tabular-nums text-carbon/55" aria-hidden="true">
                    {h}
                  </span>
                ))}
                {DIAS_CORTOS.map((corto, i) => (
                  <div key={corto} className="contents">
                    <span className="flex items-center text-xs font-semibold text-carbon/70" aria-hidden="true">{corto}</span>
                    {mapa.horas.map((h) => {
                      const c = mapa.valores.get(`${i + 1}-${h}`);
                      const activa = celda?.dia === i + 1 && celda?.hora === h;
                      return (
                        <button
                          key={h}
                          type="button"
                          onMouseEnter={() => setCelda({ dia: i + 1, hora: h })}
                          onFocus={() => setCelda({ dia: i + 1, hora: h })}
                          onClick={() => setCelda({ dia: i + 1, hora: h })}
                          aria-label={`${DIAS[i]} ${textoHora(h)}: ${c ? `${formatEuros(c.cobrado_centimos)} en ${c.ventas} ventas` : 'sin ventas'}`}
                          className={`h-7 rounded-[4px] outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-carbon ${activa ? 'ring-2 ring-carbon' : ''}`}
                          style={estiloCelda(c?.cobrado_centimos ?? 0, mapa.max)}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            <p className="mt-3 min-h-[1.25rem] text-sm text-carbon/80" aria-live="polite">
              {celda ? (
                <>
                  <strong>{DIAS[celda.dia - 1]}</strong>, de {textoHora(celda.hora)} a {textoHora((celda.hora + 1) % 24)}:{' '}
                  {detalle ? (
                    <>
                      <strong className="tabular-nums">{formatEuros(detalle.cobrado_centimos)}</strong> en {detalle.ventas}{' '}
                      {detalle.ventas === 1 ? 'venta' : 'ventas'}
                    </>
                  ) : (
                    'sin ventas'
                  )}
                </>
              ) : (
                <span className="text-carbon/50">Toca o pasa por encima de una casilla para ver lo cobrado.</span>
              )}
            </p>

            <div className="mt-2 flex items-center gap-2 text-[0.7rem] text-carbon/55" aria-hidden="true">
              <span>Menos</span>
              {RAMPA.map((color) => (
                <span key={color} className="h-3 w-5 rounded-[3px]" style={{ backgroundColor: color }} />
              ))}
              <span>Más</span>
              <span className="ml-3 h-3 w-5 rounded-[3px]" style={estiloCelda(0, 1)} />
              <span>Sin ventas</span>
            </div>
          </div>
        )}
      </Caja>

      <div className="grid gap-6 xl:grid-cols-2">
        <Caja
          titulo="Por día de la semana"
          subtitulo="Media por jornada: lo cobrado dividido entre los días de ese tipo que tiene el periodo."
          onCsv={() =>
            downloadTablaCsv(
              `informe-dias-${sufijo}`,
              ['Día', 'Jornadas en el periodo', 'Jornadas con ventas', 'Ventas', 'Cobrado (€)', 'Media por jornada (€)'],
              dias.filas.map((d) => [DIAS[d.dia - 1], d.jornadas, d.jornadas_con_ventas, d.ventas, csvEuros(d.cobrado_centimos), csvEuros(d.media)])
            )
          }
        >
          <ul className="space-y-2 px-4 py-3 text-sm">
            {dias.filas.map((d) => (
              <li key={d.dia} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2">
                <span className="flex items-center gap-1 font-semibold text-carbon/80">
                  {DIAS[d.dia - 1]}
                  {d.dia === dias.mejor && (
                    <>
                      <Star size={13} className="fill-piedra text-piedra" aria-hidden="true" />
                      <span className="sr-only">(el día más fuerte)</span>
                    </>
                  )}
                </span>
                <span className="h-4">
                  {d.media > 0 && (
                    <span
                      className="block h-4 rounded-r-[4px]"
                      style={{ width: `${Math.max(2, (d.media / dias.maxMedia) * 100)}%`, backgroundColor: BARRA }}
                    />
                  )}
                </span>
                <span className="text-right tabular-nums">
                  <strong>{formatEuros(d.media)}</strong>
                  <span className="block text-[0.7rem] text-carbon/50">
                    {formatEuros(d.cobrado_centimos)} · {d.ventas} {d.ventas === 1 ? 'venta' : 'ventas'} · {d.jornadas} {d.jornadas === 1 ? 'día' : 'días'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {dias.mejor && (
            <p className="flex items-center gap-1.5 border-t border-carbon/10 px-4 py-2.5 text-xs text-carbon/70">
              <Star size={13} className="fill-piedra text-piedra" aria-hidden="true" />
              Día más fuerte del periodo: <strong>{DIAS[dias.mejor - 1]}</strong>
            </p>
          )}
        </Caja>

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
