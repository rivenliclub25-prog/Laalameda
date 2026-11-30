import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Star, TrendingDown } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { addDays, formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, DIAS_CORTOS, fetchInformeTiempo, ordenHora, textoHora, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

/** Tramos de 2 horas en orden de jornada: 8–10, 10–12 … 6–8. */
const TRAMOS = Array.from({ length: 12 }, (_, i) => (8 + i * 2) % 24);
const tramoDe = (hora: number) => TRAMOS[Math.floor(ordenHora(hora) / 2)];
const textoTramo = (inicio: number) => `${textoHora(inicio)}–${textoHora((inicio + 2) % 24)}`;

/**
 * Color de cada tramo: un solo tono (el vino de la marca) de muy claro (poco vendido) a oscuro (mucho).
 * El texto de dentro se elige blanco o carbón según cuál contrasta más con el fondo (WCAG).
 */
const CLARO = [246, 231, 233]; // #F6E7E9
const OSCURO = [110, 20, 35]; // #6E1423
const mezcla = (t: number) => CLARO.map((c, i) => Math.round(c + (OSCURO[i] - c) * Math.min(1, Math.max(0, t))));
const luminancia = ([r, g, b]: number[]) => {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
function estiloTramo(valor: number, max: number) {
  const rgb = mezcla(max > 0 ? 0.12 + (valor / max) * 0.88 : 0);
  const L = luminancia(rgb);
  const conBlanco = 1.05 / (L + 0.05);
  const conCarbon = (L + 0.05) / (luminancia([27, 24, 21]) + 0.05);
  return { backgroundColor: `rgb(${rgb.join(', ')})`, color: conBlanco >= conCarbon ? '#FFFFFF' : '#1B1815' };
}

type Celda = { ventas: number; cobrado_centimos: number };
const VACIA: Celda = { ventas: 0, cobrado_centimos: 0 };

const euros = (c: number) => `${Math.round(c / 100).toLocaleString('es-ES')} €`;
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
};
const textoSemana = (lunes: string) => `${fechaCorta(lunes)} – ${fechaCorta(addDays(lunes, 6))}`;

/**
 * Panel → Informes → «Días y horas»: una columna por día de la semana, partida en tramos de 2 horas (de arriba
 * abajo, de las 8:00 al cierre). Todos los tramos miden lo mismo: lo vendido se ve por lo oscuro del color y con
 * el importe escrito dentro. Encima de cada columna, el total del día, con el que más y el que menos vende.
 */
export function DiasHoras({ datos, desde, hasta, sufijo }: { datos: InformeTiempo; desde: string; hasta: string; sufijo: string }) {
  const [semana, setSemana] = useState<string>('todo');
  const [datosSemana, setDatosSemana] = useState<InformeTiempo | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [foco, setFoco] = useState<{ dia: number; tramo: number } | null>(null);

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
    // Suma por día y tramo de 2 horas.
    const celdas = new Map<string, Celda>();
    for (const c of fuente.por_dia_hora) {
      const k = `${c.dia}-${tramoDe(c.hora)}`;
      const a = celdas.get(k) ?? VACIA;
      celdas.set(k, { ventas: a.ventas + c.ventas, cobrado_centimos: a.cobrado_centimos + c.cobrado_centimos });
    }
    const celda = (dia: number, tramo: number) => celdas.get(`${dia}-${tramo}`) ?? VACIA;
    const dias = [1, 2, 3, 4, 5, 6, 7];
    // Tramos del primero al último con ventas (sin saltos en medio).
    const conVentas = TRAMOS.map((t, i) => (dias.some((d) => celda(d, t).cobrado_centimos > 0) ? i : -1)).filter((i) => i >= 0);
    const tramos = conVentas.length ? TRAMOS.slice(Math.min(...conVentas), Math.max(...conVentas) + 1) : [];
    const totalDia = dias.map((d) =>
      tramos.reduce((s, t) => ({ ventas: s.ventas + celda(d, t).ventas, cobrado_centimos: s.cobrado_centimos + celda(d, t).cobrado_centimos }), VACIA)
    );
    const importes = totalDia.map((c) => c.cobrado_centimos);
    const maxDia = Math.max(0, ...importes);
    const minDia = Math.min(...importes);
    return {
      dias,
      tramos,
      celda,
      totalDia,
      total: importes.reduce((s, c) => s + c, 0),
      max: Math.max(0, ...dias.flatMap((d) => tramos.map((t) => celda(d, t).cobrado_centimos))),
      mejorDia: maxDia > 0 ? importes.indexOf(maxDia) + 1 : null,
      peorDia: maxDia > 0 && minDia < maxDia ? importes.indexOf(minDia) + 1 : null,
    };
  }, [fuente]);

  const descargar = () => {
    if (!grafica) return;
    downloadTablaCsv(
      `informe-dias-horas-${semana === 'todo' ? sufijo : semana}`,
      ['Tramo', ...DIAS.map((d) => `${d} (€)`)],
      [
        ...grafica.tramos.map((t) => [textoTramo(t), ...grafica.dias.map((d) => csvEuros(grafica.celda(d, t).cobrado_centimos))]),
        ['Total del día', ...grafica.totalDia.map((c) => csvEuros(c.cobrado_centimos))],
      ]
    );
  };

  const semanas = datos.por_semana.map((s) => s.semana);
  const detalle = foco && grafica ? grafica.celda(foco.dia, foco.tramo) : null;
  const columnas = 'grid grid-cols-[6.5rem_repeat(7,minmax(0,1fr))] gap-x-2 sm:gap-x-3';

  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label="Días y horas">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">Días y horas</h3>
          <p className="text-xs text-carbon/55">Una columna por día, en tramos de 2 horas. Cuanto más oscuro, más se vendió.</p>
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
              <div className="min-w-[640px]" onMouseLeave={() => setFoco(null)}>
                {/* Encima de cada columna: el total del día */}
                <div className={`${columnas} items-end pb-2`}>
                  <span />
                  {grafica.dias.map((d, i) => (
                    <div key={d} className="text-center">
                      <div className="text-sm font-bold tabular-nums text-carbon">{euros(grafica.totalDia[i].cobrado_centimos)}</div>
                      {grafica.mejorDia === d && (
                        <div className="flex items-center justify-center gap-0.5 text-[0.65rem] font-semibold text-[#1f4a2b]">
                          <Star size={11} className="fill-piedra text-piedra" aria-hidden="true" /> más vende
                        </div>
                      )}
                      {grafica.peorDia === d && (
                        <div className="flex items-center justify-center gap-0.5 text-[0.65rem] font-semibold text-vino">
                          <TrendingDown size={11} aria-hidden="true" /> menos vende
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Eje Y: tramos de 2 horas · columnas: los días */}
                <div className={`${columnas} gap-y-1`}>
                  {grafica.tramos.map((t) => (
                    <div key={t} className="contents">
                      <div className="flex items-center justify-end whitespace-nowrap pr-1 text-xs tabular-nums text-carbon/60">{textoTramo(t)}</div>
                      {grafica.dias.map((d) => {
                        const c = grafica.celda(d, t);
                        const activo = foco?.dia === d && foco.tramo === t;
                        return (
                          <button
                            key={d}
                            type="button"
                            onMouseEnter={() => setFoco({ dia: d, tramo: t })}
                            onFocus={() => setFoco({ dia: d, tramo: t })}
                            onClick={() => setFoco({ dia: d, tramo: t })}
                            aria-label={`${DIAS[d - 1]}, de ${textoTramo(t)}: ${c.cobrado_centimos ? `${formatEuros(c.cobrado_centimos)} en ${c.ventas} ventas` : 'sin ventas'}`}
                            className={`flex h-9 items-center justify-center rounded-[5px] text-xs font-bold tabular-nums outline-none transition-[filter] hover:brightness-105 focus-visible:ring-2 focus-visible:ring-carbon focus-visible:ring-offset-1 ${
                              activo ? 'ring-2 ring-carbon ring-offset-1' : ''
                            } ${c.cobrado_centimos ? '' : 'border border-dashed border-carbon/15 bg-transparent text-carbon/30'}`}
                            style={c.cobrado_centimos ? estiloTramo(c.cobrado_centimos, grafica.max) : undefined}
                          >
                            {c.cobrado_centimos ? euros(c.cobrado_centimos) : '—'}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {/* Eje X: los días */}
                <div className={`${columnas} mt-2 border-t-2 border-carbon/20 pt-1.5`}>
                  <span />
                  {DIAS.map((d, i) => (
                    <div key={d} className="text-center text-xs font-bold text-carbon">
                      <span className="lg:hidden">{DIAS_CORTOS[i]}</span>
                      <span className="hidden lg:inline">{d}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <p className="min-h-[1.25rem] text-sm text-carbon/80" aria-live="polite">
              {foco && detalle ? (
                <>
                  <strong>{DIAS[foco.dia - 1]}</strong>, de {textoTramo(foco.tramo).replace('–', ' a ')}:{' '}
                  {detalle.cobrado_centimos ? (
                    <>
                      <strong className="tabular-nums">{formatEuros(detalle.cobrado_centimos)}</strong> en {detalle.ventas} {detalle.ventas === 1 ? 'venta' : 'ventas'}
                      {grafica.totalDia[foco.dia - 1].cobrado_centimos > 0 &&
                        ` (${Math.round((detalle.cobrado_centimos / grafica.totalDia[foco.dia - 1].cobrado_centimos) * 100)} % del día)`}
                    </>
                  ) : (
                    'sin ventas'
                  )}
                </>
              ) : (
                <span className="text-carbon/50">Pasa por encima de un tramo (o tócalo) para ver también cuántas ventas fueron.</span>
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
