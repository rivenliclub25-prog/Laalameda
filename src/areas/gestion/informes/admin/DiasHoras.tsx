import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Star, TrendingDown } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { addDays, formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, DIAS_CORTOS, fetchInformeTiempo, ordenHora, textoHora, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

/** Barra de datos: un solo tono, el vino validado de la marca (como el resto de informes). */
const BARRA = '#A3283A';

type Celda = { ventas: number; cobrado_centimos: number };
const VACIA: Celda = { ventas: 0, cobrado_centimos: 0 };

const euros = (c: number) => `${Math.round(c / 100).toLocaleString('es-ES')} €`;
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
};
const textoSemana = (lunes: string) => `${fechaCorta(lunes)} – ${fechaCorta(addDays(lunes, 6))}`;
const textoTramo = (hora: number) => `${textoHora(hora)}–${textoHora((hora + 1) % 24)}`;

/** Una casilla: la suma vendida y, debajo, su barra (largo proporcional al mayor de la tabla o de la fila Total). */
function Valor({ celda, max, titulo, fuerte }: { celda: Celda; max: number; titulo: string; fuerte?: boolean }) {
  if (!celda.cobrado_centimos) {
    return (
      <span className="block text-center text-carbon/25" title={`${titulo}: sin ventas`}>
        —
      </span>
    );
  }
  const ancho = max > 0 ? Math.max(4, (celda.cobrado_centimos / max) * 100) : 0;
  return (
    <span className="block" title={`${titulo}: ${formatEuros(celda.cobrado_centimos)} en ${celda.ventas} ${celda.ventas === 1 ? 'venta' : 'ventas'}`}>
      <span className={`block text-right tabular-nums ${fuerte ? 'font-bold text-carbon' : 'text-carbon/85'}`}>{euros(celda.cobrado_centimos)}</span>
      <span className="mt-0.5 block h-[5px] rounded-full bg-carbon/[0.06]" aria-hidden="true">
        <span className="block h-[5px] rounded-full" style={{ width: `${ancho}%`, backgroundColor: BARRA }} />
      </span>
    </span>
  );
}

/**
 * Panel → Informes → «Días y horas»: las horas en vertical y los días de la semana en horizontal. En cada
 * casilla, la suma vendida con su barra. Abajo, el total de cada día con el que más y el que menos vende.
 * Se puede ver todo el periodo o una semana concreta.
 */
export function DiasHoras({ datos, desde, hasta, sufijo }: { datos: InformeTiempo; desde: string; hasta: string; sufijo: string }) {
  const [semana, setSemana] = useState<string>('todo');
  const [datosSemana, setDatosSemana] = useState<InformeTiempo | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const tabla = useMemo(() => {
    if (!fuente) return null;
    const celdas = new Map(fuente.por_dia_hora.map((c) => [`${c.dia}-${c.hora}`, { ventas: c.ventas, cobrado_centimos: c.cobrado_centimos }]));
    const celda = (dia: number, hora: number) => celdas.get(`${dia}-${hora}`) ?? VACIA;
    const dias = [1, 2, 3, 4, 5, 6, 7];
    // Las horas con alguna venta, en orden de jornada (de las 8:00 al cierre).
    const horas = [...new Set(fuente.por_dia_hora.map((c) => c.hora))].sort((a, b) => ordenHora(a) - ordenHora(b));
    const filas = horas.map((h) => ({ hora: h, porDia: dias.map((d) => celda(d, h)) }));
    const totalDia = dias.map((d) =>
      horas.reduce((s, h) => ({ ventas: s.ventas + celda(d, h).ventas, cobrado_centimos: s.cobrado_centimos + celda(d, h).cobrado_centimos }), VACIA)
    );
    const maxCelda = Math.max(0, ...filas.flatMap((r) => r.porDia.map((c) => c.cobrado_centimos)));
    const importes = totalDia.map((c) => c.cobrado_centimos);
    const maxDia = Math.max(0, ...importes);
    const minDia = Math.min(...importes);
    return {
      filas,
      totalDia,
      total: importes.reduce((s, c) => s + c, 0),
      maxCelda,
      maxDia,
      mejorDia: maxDia > 0 ? importes.indexOf(maxDia) + 1 : null,
      peorDia: maxDia > 0 && minDia < maxDia ? importes.indexOf(minDia) + 1 : null,
    };
  }, [fuente]);

  const descargar = () => {
    if (!tabla) return;
    downloadTablaCsv(
      `informe-dias-horas-${semana === 'todo' ? sufijo : semana}`,
      ['Hora', ...DIAS.map((d) => `${d} (€)`)],
      [
        ...tabla.filas.map((r) => [textoTramo(r.hora), ...r.porDia.map((c) => csvEuros(c.cobrado_centimos))]),
        ['Total del día', ...tabla.totalDia.map((c) => csvEuros(c.cobrado_centimos))],
      ]
    );
  };

  // Semanas del periodo (de lunes a domingo) para verlas por separado.
  const semanas = datos.por_semana.map((s) => s.semana);
  const celdaTd = 'px-2 py-1.5 align-top';

  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label="Días y horas">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">Días y horas</h3>
          <p className="text-xs text-carbon/55">Suma vendida por hora (de arriba abajo) y día de la semana (de izquierda a derecha).</p>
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
          <button type="button" onClick={descargar} disabled={!tabla} className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino disabled:opacity-40 ${focusRing}`}>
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
        ) : !tabla || tabla.total === 0 ? (
          <p className="py-8 text-center text-sm text-carbon/55">Sin ventas {semana === 'todo' ? 'en el periodo' : 'esa semana'}.</p>
        ) : (
          <>
            <div className={`overflow-x-auto ${cargando ? 'opacity-60' : ''}`}>
              <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-xs text-carbon/60">
                    <th scope="col" className="sticky left-0 z-[1] bg-white px-2 py-2 text-left font-semibold">Hora</th>
                    {DIAS.map((d, i) => (
                      <th key={d} scope="col" className="px-2 py-2 text-right font-semibold">
                        <span className="lg:hidden">{DIAS_CORTOS[i]}</span>
                        <span className="hidden lg:inline">{d}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tabla.filas.map((r) => (
                    <tr key={r.hora}>
                      <th scope="row" className="sticky left-0 z-[1] border-t border-carbon/[0.06] bg-white px-2 py-1.5 text-left text-xs font-normal tabular-nums text-carbon/70">
                        {textoTramo(r.hora)}
                      </th>
                      {r.porDia.map((c, i) => (
                        <td key={i} className={`${celdaTd} border-t border-carbon/[0.06] text-xs`}>
                          <Valor celda={c} max={tabla.maxCelda} titulo={`${DIAS[i]} · ${textoTramo(r.hora)}`} />
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="sticky left-0 z-[1] border-t-2 border-carbon/20 bg-white px-2 py-2 text-left font-bold text-carbon">
                      Total del día
                    </th>
                    {tabla.totalDia.map((c, i) => (
                      <td key={i} className={`${celdaTd} border-t-2 border-carbon/20`}>
                        <Valor celda={c} max={tabla.maxDia} titulo={`${DIAS[i]}, todo el día`} fuerte />
                        {tabla.mejorDia === i + 1 && (
                          <span className="mt-1 flex items-center justify-end gap-0.5 text-[0.65rem] font-semibold text-[#1f4a2b]">
                            <Star size={11} className="fill-piedra text-piedra" aria-hidden="true" /> más vende
                          </span>
                        )}
                        {tabla.peorDia === i + 1 && (
                          <span className="mt-1 flex items-center justify-end gap-0.5 text-[0.65rem] font-semibold text-vino">
                            <TrendingDown size={11} aria-hidden="true" /> menos vende
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-xs text-carbon/50">
              {semana === 'todo' ? `Periodo: ${euros(tabla.total)} en total.` : `Semana ${textoSemana(semana)}: ${euros(tabla.total)} en total.`} El día es la jornada del
              bar (la 1:30 del sábado cuenta como viernes) y la hora, la del cobro. Pasa por encima de una casilla para ver cuántas ventas fueron.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
