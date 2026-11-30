import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Star, TrendingDown } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { addDays, formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, DIAS_CORTOS, fetchInformeTiempo, ordenHora, textoHora, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

/** Barras: un solo tono, el vino validado de la marca (como el resto de informes). */
const BARRA = '#A3283A';
const ALTO_FILA = 22; // px por hora

type Celda = { ventas: number; cobrado_centimos: number };
const VACIA: Celda = { ventas: 0, cobrado_centimos: 0 };

const euros = (c: number) => `${Math.round(c / 100).toLocaleString('es-ES')} €`;
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
};
const textoSemana = (lunes: string) => `${fechaCorta(lunes)} – ${fechaCorta(addDays(lunes, 6))}`;
const textoTramo = (hora: number) => `${textoHora(hora)}–${textoHora((hora + 1) % 24)}`;

/**
 * Panel → Informes → «Días y horas»: gráfica con las horas en el eje Y (de arriba abajo, de las 8:00 al cierre)
 * y los días de la semana en el eje X. En cada hora de cada día, una barra tumbada cuyo largo es lo vendido.
 * Debajo, el total de cada día con el que más y el que menos vende. Todo el periodo o una semana concreta.
 */
export function DiasHoras({ datos, desde, hasta, sufijo }: { datos: InformeTiempo; desde: string; hasta: string; sufijo: string }) {
  const [semana, setSemana] = useState<string>('todo');
  const [datosSemana, setDatosSemana] = useState<InformeTiempo | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [foco, setFoco] = useState<{ dia: number; hora: number } | null>(null);

  // Si cambia el periodo de arriba, se vuelve a «todo el periodo».
  useEffect(() => setSemana('todo'), [desde, hasta]);

  useEffect(() => {
    if (semana === 'todo') return;
    let activo = true;
    setCargando(true);
    setError(null);
    fetchInformeTiempo(semana, addDays(semana, 6)).then(({ data, error: err }) => {
      if (!activo) return;
      setCargando(false);
      setDatosSemana(data);
      setError(err);
    });
    return () => {
      activo = false;
    };
  }, [semana]);

  const fuente = semana === 'todo' ? datos : datosSemana;

  const grafica = useMemo(() => {
    if (!fuente) return null;
    const celdas = new Map(fuente.por_dia_hora.map((c) => [`${c.dia}-${c.hora}`, { ventas: c.ventas, cobrado_centimos: c.cobrado_centimos }]));
    const celda = (dia: number, hora: number) => celdas.get(`${dia}-${hora}`) ?? VACIA;
    const dias = [1, 2, 3, 4, 5, 6, 7];
    // Eje Y: de la primera a la última hora con ventas, en orden de jornada (de las 8:00 al cierre), sin saltos.
    const claves = fuente.por_dia_hora.map((c) => ordenHora(c.hora));
    const horas = claves.length
      ? Array.from({ length: Math.max(...claves) - Math.min(...claves) + 1 }, (_, i) => (Math.min(...claves) + i + 8) % 24)
      : [];
    const totalDia = dias.map((d) =>
      horas.reduce((s, h) => ({ ventas: s.ventas + celda(d, h).ventas, cobrado_centimos: s.cobrado_centimos + celda(d, h).cobrado_centimos }), VACIA)
    );
    const importes = totalDia.map((c) => c.cobrado_centimos);
    const maxDia = Math.max(0, ...importes);
    const minDia = Math.min(...importes);
    return {
      dias,
      horas,
      celda,
      totalDia,
      total: importes.reduce((s, c) => s + c, 0),
      max: Math.max(0, ...fuente.por_dia_hora.map((c) => c.cobrado_centimos)),
      mejorDia: maxDia > 0 ? importes.indexOf(maxDia) + 1 : null,
      peorDia: maxDia > 0 && minDia < maxDia ? importes.indexOf(minDia) + 1 : null,
    };
  }, [fuente]);

  const descargar = () => {
    if (!grafica) return;
    downloadTablaCsv(
      `informe-dias-horas-${semana === 'todo' ? sufijo : semana}`,
      ['Hora', ...DIAS.map((d) => `${d} (€)`)],
      [
        ...grafica.horas.map((h) => [textoTramo(h), ...grafica.dias.map((d) => csvEuros(grafica.celda(d, h).cobrado_centimos))]),
        ['Total del día', ...grafica.totalDia.map((c) => csvEuros(c.cobrado_centimos))],
      ]
    );
  };

  const semanas = datos.por_semana.map((s) => s.semana);
  const detalle = foco && grafica ? grafica.celda(foco.dia, foco.hora) : null;

  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label="Días y horas">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">Días y horas</h3>
          <p className="text-xs text-carbon/55">Horas de arriba abajo y días de izquierda a derecha. El largo de cada barra es lo vendido en esa hora.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs">
            <span className="font-semibold text-carbon/70">Ver</span>
            <select value={semana} onChange={(e) => setSemana(e.target.value)} className="rounded-r-sm border border-carbon/25 bg-white px-2 py-1.5 text-sm outline-none focus:border-vino">
              <option value="todo">Todo el periodo</option>
              {semanas.map((s) => (
                <option key={s} value={s}>Semana {textoSemana(s)}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={descargar} disabled={!grafica} className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino disabled:opacity-40 ${focusRing}`}>
            <Download size={14} aria-hidden="true" /> CSV
          </button>
        </div>
      </header>

      <div className="space-y-3 px-4 py-4">
        {semana !== 'todo' && cargando && !datosSemana ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-carbon/60" role="status">
            <Loader2 size={18} className="animate-spin text-vino" aria-hidden="true" /> Cargando la semana…
          </p>
        ) : error ? (
          <Notice kind="error">{error}</Notice>
        ) : !grafica || grafica.total === 0 ? (
          <p className="py-8 text-center text-sm text-carbon/55">Sin ventas {semana === 'todo' ? 'en el periodo' : 'esa semana'}.</p>
        ) : (
          <>
            <div className={`overflow-x-auto ${cargando ? 'opacity-60' : ''}`}>
              <div className="min-w-[620px]" onMouseLeave={() => setFoco(null)}>
                {/* Cuerpo: eje Y (horas) + 7 columnas (días) */}
                <div className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))]">
                  {grafica.horas.map((h) => (
                    <div key={h} className="contents">
                      <div className="flex items-center justify-end pr-2 text-[0.68rem] tabular-nums text-carbon/55" style={{ height: ALTO_FILA }}>
                        {textoHora(h)}
                      </div>
                      {grafica.dias.map((d) => {
                        const c = grafica.celda(d, h);
                        const ancho = grafica.max > 0 ? (c.cobrado_centimos / grafica.max) * 100 : 0;
                        const activo = foco?.dia === d && foco.hora === h;
                        return (
                          <button
                            key={d}
                            type="button"
                            onMouseEnter={() => setFoco({ dia: d, hora: h })}
                            onFocus={() => setFoco({ dia: d, hora: h })}
                            onClick={() => setFoco({ dia: d, hora: h })}
                            aria-label={`${DIAS[d - 1]}, ${textoTramo(h)}: ${c.cobrado_centimos ? `${formatEuros(c.cobrado_centimos)} en ${c.ventas} ventas` : 'sin ventas'}`}
                            className={`flex items-center border-l border-carbon/10 px-1.5 outline-none focus-visible:bg-carbon/5 ${activo ? 'bg-carbon/5' : ''}`}
                            style={{ height: ALTO_FILA }}
                          >
                            {c.cobrado_centimos > 0 && (
                              <span
                                className="block h-[13px] rounded-r-[4px] transition-opacity hover:opacity-80"
                                style={{ width: `${Math.max(3, ancho)}%`, backgroundColor: BARRA }}
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {/* Eje X: días y su total */}
                <div className="mt-1 grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] border-t-2 border-carbon/20 pt-2">
                  <span />
                  {grafica.dias.map((d, i) => (
                    <div key={d} className="px-1.5 text-center">
                      <div className="text-xs font-bold text-carbon">
                        <span className="lg:hidden">{DIAS_CORTOS[i]}</span>
                        <span className="hidden lg:inline">{DIAS[i]}</span>
                      </div>
                      <div className="text-sm font-bold tabular-nums text-carbon">{euros(grafica.totalDia[i].cobrado_centimos)}</div>
                      {grafica.mejorDia === d && (
                        <div className="mt-0.5 flex items-center justify-center gap-0.5 text-[0.65rem] font-semibold text-[#1f4a2b]">
                          <Star size={11} className="fill-piedra text-piedra" aria-hidden="true" /> más vende
                        </div>
                      )}
                      {grafica.peorDia === d && (
                        <div className="mt-0.5 flex items-center justify-center gap-0.5 text-[0.65rem] font-semibold text-vino">
                          <TrendingDown size={11} aria-hidden="true" /> menos vende
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <p className="min-h-[1.25rem] text-sm text-carbon/80" aria-live="polite">
              {foco && detalle ? (
                <>
                  <strong>{DIAS[foco.dia - 1]}</strong>, de {textoTramo(foco.hora).replace('–', ' a ')}:{' '}
                  {detalle.cobrado_centimos ? (
                    <>
                      <strong className="tabular-nums">{formatEuros(detalle.cobrado_centimos)}</strong> en {detalle.ventas} {detalle.ventas === 1 ? 'venta' : 'ventas'}
                    </>
                  ) : (
                    'sin ventas'
                  )}
                </>
              ) : (
                <span className="text-carbon/50">Pasa por encima de una barra (o tócala) para ver lo vendido en esa hora.</span>
              )}
            </p>
            <p className="text-xs text-carbon/50">
              {semana === 'todo' ? `Periodo: ${euros(grafica.total)} en total.` : `Semana ${textoSemana(semana)}: ${euros(grafica.total)} en total.`} El día es la jornada del bar
              (la 1:30 del sábado cuenta como viernes) y la hora, la del cobro.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
