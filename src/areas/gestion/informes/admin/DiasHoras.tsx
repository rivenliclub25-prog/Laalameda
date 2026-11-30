import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Star, TrendingDown } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { addDays, formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, DIAS_CORTOS, fetchInformeTiempo, ordenHora, textoHora, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

/**
 * Colores de las horas: un solo tono (el vino de la marca) que va de claro (las 8:00) a oscuro (el cierre).
 * La claridad marca la hora; la altura de cada trozo, lo vendido. Validado con la guía de dataviz.
 */
const CLARO = [227, 174, 182]; // #E3AEB6
const OSCURO = [110, 20, 35]; // #6E1423
const colorHora = (posicion: number) => {
  const t = Math.min(1, Math.max(0, posicion));
  const [r, g, b] = CLARO.map((c, i) => Math.round(c + (OSCURO[i] - c) * t));
  return `rgb(${r}, ${g}, ${b})`;
};
const ALTO = 280; // px de la columna más alta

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
 * Panel → Informes → «Días y horas»: una columna por día de la semana con su total encima. Cada columna está
 * partida en horas, de las 8:00 (abajo, claro) al cierre (arriba, oscuro); el alto de cada trozo es lo vendido
 * en esa hora. Debajo, el día que más y el que menos vende. Todo el periodo o una semana concreta.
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
    // Horas con ventas, en orden de jornada (de las 8:00 al cierre).
    const horas = [...new Set(fuente.por_dia_hora.map((c) => c.hora))].sort((a, b) => ordenHora(a) - ordenHora(b));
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
      maxDia,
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
  // Posición de cada hora en la rampa de color (0 = primera hora, 1 = última).
  const posicion = (hora: number) => {
    if (!grafica || grafica.horas.length < 2) return 0.5;
    return grafica.horas.indexOf(hora) / (grafica.horas.length - 1);
  };

  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label="Días y horas">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">Días y horas</h3>
          <p className="text-xs text-carbon/55">Una columna por día con lo vendido, partida por horas: abajo las primeras (claro), arriba las últimas (oscuro).</p>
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
              <div className="relative min-w-[560px] pl-12" onMouseLeave={() => setFoco(null)}>
                {/* Eje Y en euros: rejilla discreta en 0, la mitad y el máximo */}
                <div className="pointer-events-none absolute inset-x-0 top-6" style={{ height: ALTO }} aria-hidden="true">
                  {[1, 0.5, 0].map((p) => (
                    <div key={p} className="absolute inset-x-0 flex items-center border-t border-dashed border-carbon/10" style={{ top: ALTO * (1 - p) }}>
                      <span className="-mt-px w-11 -translate-y-1/2 pr-1 text-right text-[0.62rem] tabular-nums text-carbon/45">{p > 0 ? euros(grafica.maxDia * p) : '0 €'}</span>
                    </div>
                  ))}
                </div>

                <div className="relative grid grid-cols-7 gap-2 sm:gap-4">
                  {grafica.dias.map((d, i) => {
                    const total = grafica.totalDia[i].cobrado_centimos;
                    const altoTotal = grafica.maxDia > 0 ? (total / grafica.maxDia) * ALTO : 0;
                    const tramos = grafica.horas.filter((h) => grafica.celda(d, h).cobrado_centimos > 0);
                    return (
                      <div key={d} className="flex flex-col items-center">
                        {/* Total encima de la columna */}
                        <div className="flex flex-col justify-end" style={{ height: ALTO + 24 }}>
                          <span className="mb-1 text-center text-xs font-bold tabular-nums text-carbon">{total > 0 ? euros(total) : ''}</span>
                          {/* La columna: las horas de abajo (primeras) arriba (últimas) */}
                          <div className="mx-auto flex w-full max-w-[4rem] flex-col-reverse overflow-hidden rounded-t-[4px]" style={{ height: altoTotal }}>
                            {tramos.map((h, j) => {
                              const c = grafica.celda(d, h);
                              const alto = total > 0 ? (c.cobrado_centimos / total) * altoTotal : 0;
                              const activo = foco?.dia === d && foco.hora === h;
                              return (
                                <button
                                  key={h}
                                  type="button"
                                  onMouseEnter={() => setFoco({ dia: d, hora: h })}
                                  onFocus={() => setFoco({ dia: d, hora: h })}
                                  onClick={() => setFoco({ dia: d, hora: h })}
                                  aria-label={`${DIAS[d - 1]}, ${textoTramo(h)}: ${formatEuros(c.cobrado_centimos)} en ${c.ventas} ventas`}
                                  className={`block w-full shrink-0 outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon ${
                                    activo ? 'ring-2 ring-inset ring-carbon' : ''
                                  }`}
                                  style={{
                                    height: alto,
                                    backgroundColor: colorHora(posicion(h)),
                                    // 1 px de separación entre horas (la de abajo no lleva).
                                    borderTop: j < tramos.length - 1 ? '1px solid #fff' : undefined,
                                  }}
                                />
                              );
                            })}
                          </div>
                        </div>
                        {/* Eje X: el día y si es el que más o menos vende */}
                        <div className="mt-2 w-full border-t-2 border-carbon/20 pt-1.5 text-center">
                          <div className="text-xs font-bold text-carbon">
                            <span className="lg:hidden">{DIAS_CORTOS[i]}</span>
                            <span className="hidden lg:inline">{DIAS[i]}</span>
                          </div>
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
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Leyenda de la rampa: de la primera a la última hora */}
            <div className="flex items-center gap-2 text-[0.7rem] text-carbon/60" aria-hidden="true">
              <span>{textoHora(grafica.horas[0])}</span>
              <span
                className="h-2.5 w-40 rounded-full"
                style={{ background: `linear-gradient(90deg, ${colorHora(0)}, ${colorHora(0.5)}, ${colorHora(1)})` }}
              />
              <span>{textoHora((grafica.horas[grafica.horas.length - 1] + 1) % 24)}</span>
              <span className="ml-1">· abajo las primeras horas, arriba las últimas</span>
            </div>

            <p className="min-h-[1.25rem] text-sm text-carbon/80" aria-live="polite">
              {foco && detalle ? (
                <>
                  <strong>{DIAS[foco.dia - 1]}</strong>, de {textoTramo(foco.hora).replace('–', ' a ')}:{' '}
                  <strong className="tabular-nums">{formatEuros(detalle.cobrado_centimos)}</strong> en {detalle.ventas} {detalle.ventas === 1 ? 'venta' : 'ventas'}
                  {grafica.totalDia[foco.dia - 1].cobrado_centimos > 0 &&
                    ` (${Math.round((detalle.cobrado_centimos / grafica.totalDia[foco.dia - 1].cobrado_centimos) * 100)} % del día)`}
                </>
              ) : (
                <span className="text-carbon/50">Pasa por encima de un trozo de la columna (o tócalo) para ver la hora y lo vendido.</span>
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
