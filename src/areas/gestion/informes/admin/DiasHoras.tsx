import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Loader2, Star } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { addDays, formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, DIAS_CORTOS, FRANJAS, fetchInformeTiempo, textoHora, type Franja, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

/** Barra de datos: un solo tono, el vino validado de la marca (como el resto de informes). */
const BARRA = '#A3283A';

type Celda = { ventas: number; cobrado_centimos: number };
const VACIA: Celda = { ventas: 0, cobrado_centimos: 0 };
const sumar = (a: Celda, b: Celda): Celda => ({ ventas: a.ventas + b.ventas, cobrado_centimos: a.cobrado_centimos + b.cobrado_centimos });

const euros = (c: number) => `${Math.round(c / 100).toLocaleString('es-ES')} €`;
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
};
const textoSemana = (lunes: string) => `${fechaCorta(lunes)} – ${fechaCorta(addDays(lunes, 6))}`;
const textoTramo = (hora: number) => `${textoHora(hora)}–${textoHora((hora + 1) % 24)}`;

/** Una casilla: la suma vendida y, debajo, su barra (largo proporcional al mayor de su nivel). */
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
 * Panel → Informes → «Días y horas»: las horas en vertical (agrupadas en mañana, tarde y noche, que se abren
 * y se cierran) y los días de la semana en horizontal. En cada casilla, la suma vendida con su barra.
 */
export function DiasHoras({ datos, desde, hasta, sufijo }: { datos: InformeTiempo; desde: string; hasta: string; sufijo: string }) {
  const [semana, setSemana] = useState<string>('todo');
  const [datosSemana, setDatosSemana] = useState<InformeTiempo | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [abiertas, setAbiertas] = useState<Set<Franja['id']>>(new Set());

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

    const franjas = FRANJAS.map((f) => {
      // Solo las horas de la franja que tienen alguna venta (para que la tabla no sea eterna).
      const horas = f.horas.filter((h) => dias.some((d) => celda(d, h).cobrado_centimos > 0));
      const porDia = dias.map((d) => f.horas.reduce((s, h) => sumar(s, celda(d, h)), VACIA));
      const total = porDia.reduce(sumar, VACIA);
      const filas = horas.map((h) => {
        const porDiaHora = dias.map((d) => celda(d, h));
        return { hora: h, porDia: porDiaHora, total: porDiaHora.reduce(sumar, VACIA) };
      });
      return { franja: f, porDia, total, filas };
    });
    const totalDia = dias.map((_, i) => franjas.reduce((s, f) => sumar(s, f.porDia[i]), VACIA));
    const total = totalDia.reduce(sumar, VACIA);

    const maxDe = (valores: Celda[]) => Math.max(0, ...valores.map((c) => c.cobrado_centimos));
    return {
      franjas,
      totalDia,
      total,
      max: {
        franjaDia: maxDe(franjas.flatMap((f) => f.porDia)),
        franjaTotal: maxDe(franjas.map((f) => f.total)),
        horaDia: maxDe(franjas.flatMap((f) => f.filas.flatMap((r) => r.porDia))),
        horaTotal: maxDe(franjas.flatMap((f) => f.filas.map((r) => r.total))),
        dia: maxDe(totalDia),
      },
      mejorDia: maxDe(totalDia) > 0 ? totalDia.findIndex((c) => c.cobrado_centimos === maxDe(totalDia)) + 1 : null,
    };
  }, [fuente]);

  const alternar = (id: Franja['id']) =>
    setAbiertas((a) => {
      const n = new Set(a);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const todasAbiertas = abiertas.size === FRANJAS.length;

  const descargar = () => {
    if (!tabla) return;
    const filas: (string | number)[][] = [];
    for (const f of tabla.franjas) {
      filas.push([`${f.franja.nombre} (${f.franja.horario})`, ...f.porDia.map((c) => csvEuros(c.cobrado_centimos)), csvEuros(f.total.cobrado_centimos)]);
      for (const r of f.filas) filas.push([`  ${textoTramo(r.hora)}`, ...r.porDia.map((c) => csvEuros(c.cobrado_centimos)), csvEuros(r.total.cobrado_centimos)]);
    }
    filas.push(['Total', ...tabla.totalDia.map((c) => csvEuros(c.cobrado_centimos)), csvEuros(tabla.total.cobrado_centimos)]);
    downloadTablaCsv(`informe-dias-horas-${semana === 'todo' ? sufijo : semana}`, ['Hora', ...DIAS.map((d) => `${d} (€)`), 'Total (€)'], filas);
  };

  // Semanas del periodo (de lunes a domingo) para verlas por separado.
  const semanas = datos.por_semana.map((s) => s.semana);

  const celdaTd = 'px-2 py-1.5 align-top';

  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label="Días y horas">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">Días y horas</h3>
          <p className="text-xs text-carbon/55">Suma vendida por hora (de arriba abajo) y día de la semana (de izquierda a derecha). Abre cada franja para verla hora a hora.</p>
        </div>
        <button type="button" onClick={descargar} disabled={!tabla} className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino disabled:opacity-40 ${focusRing}`}>
          <Download size={14} aria-hidden="true" /> CSV
        </button>
      </header>

      <div className="space-y-3 px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs">
            <span className="font-semibold text-carbon/70">Ver</span>
            <select value={semana} onChange={(e) => setSemana(e.target.value)} className="rounded-r-sm border border-carbon/25 bg-white px-2 py-1.5 text-sm outline-none focus:border-vino">
              <option value="todo">Todo el periodo</option>
              {semanas.map((s) => (
                <option key={s} value={s}>Semana {textoSemana(s)}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setAbiertas(todasAbiertas ? new Set() : new Set(FRANJAS.map((f) => f.id)))}
            className={`rounded-full border border-carbon/25 bg-white px-3 py-1.5 text-xs font-semibold text-carbon/75 hover:border-vino hover:text-vino sm:ml-auto ${focusRing}`}
          >
            {todasAbiertas ? 'Cerrar las franjas' : 'Abrir todas las horas'}
          </button>
        </div>

        {semana !== 'todo' && cargando && !datosSemana ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-carbon/60" role="status">
            <Loader2 size={18} className="animate-spin text-vino" aria-hidden="true" /> Cargando la semana…
          </p>
        ) : error ? (
          <Notice kind="error">{error}</Notice>
        ) : !tabla || tabla.total.cobrado_centimos === 0 ? (
          <p className="py-8 text-center text-sm text-carbon/55">Sin ventas {semana === 'todo' ? 'en el periodo' : 'esa semana'}.</p>
        ) : (
          <div className={`overflow-x-auto ${cargando ? 'opacity-60' : ''}`}>
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-xs text-carbon/60">
                  <th scope="col" className="sticky left-0 z-[1] bg-white px-2 py-2 text-left font-semibold">Hora</th>
                  {DIAS.map((d, i) => (
                    <th key={d} scope="col" className="px-2 py-2 text-right font-semibold">
                      <span className="inline-flex items-center gap-0.5">
                        {tabla.mejorDia === i + 1 && (
                          <>
                            <Star size={11} className="fill-piedra text-piedra" aria-hidden="true" />
                            <span className="sr-only">(el día que más vende)</span>
                          </>
                        )}
                        <span className="lg:hidden">{DIAS_CORTOS[i]}</span>
                        <span className="hidden lg:inline">{d}</span>
                      </span>
                    </th>
                  ))}
                  <th scope="col" className="border-l border-carbon/10 px-2 py-2 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                {tabla.franjas.map((f) => {
                  const abierta = abiertas.has(f.franja.id);
                  return (
                    <Fragment key={f.franja.id}>
                      <tr className="bg-piedra-suave/40">
                        <th scope="row" className="sticky left-0 z-[1] border-t border-carbon/10 bg-[#f7efe1] px-2 py-1.5 text-left">
                          <button
                            type="button"
                            aria-expanded={abierta}
                            onClick={() => alternar(f.franja.id)}
                            disabled={f.filas.length === 0}
                            className={`flex items-center gap-1 rounded-r-sm text-left font-semibold text-carbon disabled:cursor-default disabled:opacity-60 ${focusRing}`}
                          >
                            {abierta ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
                            <span>
                              {f.franja.nombre}
                              <span className="block text-[0.65rem] font-normal text-carbon/50">{f.franja.horario}</span>
                            </span>
                          </button>
                        </th>
                        {f.porDia.map((c, i) => (
                          <td key={i} className={`${celdaTd} border-t border-carbon/10`}>
                            <Valor celda={c} max={tabla.max.franjaDia} titulo={`${DIAS[i]} · ${f.franja.nombre}`} fuerte />
                          </td>
                        ))}
                        <td className={`${celdaTd} border-l border-t border-carbon/10`}>
                          <Valor celda={f.total} max={tabla.max.franjaTotal} titulo={`${f.franja.nombre}, todos los días`} fuerte />
                        </td>
                      </tr>
                      {abierta &&
                        f.filas.map((r) => (
                          <tr key={r.hora}>
                            <th scope="row" className="sticky left-0 z-[1] bg-white py-1.5 pl-7 pr-2 text-left text-xs font-normal tabular-nums text-carbon/70">
                              {textoTramo(r.hora)}
                            </th>
                            {r.porDia.map((c, i) => (
                              <td key={i} className={`${celdaTd} text-xs`}>
                                <Valor celda={c} max={tabla.max.horaDia} titulo={`${DIAS[i]} · ${textoTramo(r.hora)}`} />
                              </td>
                            ))}
                            <td className={`${celdaTd} border-l border-carbon/10 text-xs`}>
                              <Valor celda={r.total} max={tabla.max.horaTotal} titulo={`${textoTramo(r.hora)}, todos los días`} />
                            </td>
                          </tr>
                        ))}
                    </Fragment>
                  );
                })}
                <tr>
                  <th scope="row" className="sticky left-0 z-[1] border-t-2 border-carbon/20 bg-white px-2 py-2 text-left font-bold text-carbon">
                    Total
                  </th>
                  {tabla.totalDia.map((c, i) => (
                    <td key={i} className={`${celdaTd} border-t-2 border-carbon/20`}>
                      <Valor celda={c} max={tabla.max.dia} titulo={`${DIAS[i]}, todo el día`} fuerte />
                    </td>
                  ))}
                  <td className={`${celdaTd} border-l border-t-2 border-carbon/10 border-t-carbon/20 text-right font-bold tabular-nums`}>
                    {euros(tabla.total.cobrado_centimos)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-carbon/50">
          El día es la jornada del bar (la 1:30 del sábado cuenta como viernes) y la hora, la del cobro. Pasa por encima de una casilla para ver también cuántas ventas fueron.
        </p>
      </div>
    </section>
  );
}
