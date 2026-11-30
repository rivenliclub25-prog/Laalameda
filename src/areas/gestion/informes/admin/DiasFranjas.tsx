import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Download, Loader2, Star, Table2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { addDays, formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import {
  DIAS,
  DIAS_CORTOS,
  FRANJAS,
  fetchInformeTiempo,
  lunesDe,
  porDiaYFranja,
  type DiaFranjas,
  type Franja,
  type InformeTiempo,
} from '@/areas/gestion/informes/informeTiempo';

/**
 * Colores de las franjas: rampa de un solo tono (el vino de la marca) de claro a oscuro, porque las
 * franjas tienen orden (mañana → noche). Texto dentro de cada tramo con el mejor contraste (APCA):
 * carbón sobre el más claro, blanco sobre los otros tres. Validado con la guía de dataviz.
 */
const COLOR: Record<Franja['id'], { fondo: string; texto: string }> = {
  manana: { fondo: '#E3AEB6', texto: '#1B1815' },
  mediodia: { fondo: '#CC7483', texto: '#FFFFFF' },
  tarde: { fondo: '#A3283A', texto: '#FFFFFF' },
  noche: { fondo: '#6E1423', texto: '#FFFFFF' },
};
/** Textura de la semana con la que se compara (identidad por textura y posición, no solo por color). */
const RAYADO = 'repeating-linear-gradient(135deg, rgba(255,255,255,0.42) 0 3px, transparent 3px 7px)';
const ALTO = 260; // px del área de barras
const MIN_ETIQUETA = 14; // px mínimos de un tramo para escribir su importe dentro (etiqueta de datos)

type Modo = 'periodo' | 'comparar';
type Medida = 'media' | 'total';
type Foco = { grupo: 'A' | 'B'; dia: number; franja: Franja['id'] } | null;

const eurosCortos = (c: number) =>
  c >= 100000 ? `${(c / 100000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} mil €` : `${Math.round(c / 100).toLocaleString('es-ES')} €`;
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
};
const textoSemana = (lunes: string) => `${fechaCorta(lunes)} – ${fechaCorta(addDays(lunes, 6))}`;

/** Una barra apilada (un día de una semana o del periodo). */
function Barra({
  dia,
  valor,
  max,
  grupo,
  rayada,
  foco,
  onFoco,
  etiquetaAbajo,
}: {
  dia: DiaFranjas;
  valor: (cobrado: number) => number;
  max: number;
  grupo: 'A' | 'B';
  rayada: boolean;
  foco: Foco;
  onFoco: (f: Foco) => void;
  etiquetaAbajo?: string;
}) {
  const total = valor(dia.cobrado_centimos);
  const altoTotal = max > 0 ? (total / max) * ALTO : 0;
  const tramos = dia.franjas.filter((f) => f.cobrado_centimos > 0);
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center">
      <div className="relative flex w-full max-w-[3.25rem] flex-col justify-end" style={{ height: ALTO }}>
        {total > 0 && (
          <span className="mb-1 whitespace-nowrap text-center text-[0.68rem] font-semibold tabular-nums text-carbon/80">{eurosCortos(total)}</span>
        )}
        <div className="flex flex-col-reverse overflow-hidden rounded-t-[4px]" style={{ height: altoTotal }}>
          {tramos.map((t, i) => {
            const alto = total > 0 ? (valor(t.cobrado_centimos) / total) * altoTotal : 0;
            const activo = foco?.grupo === grupo && foco.dia === dia.dia && foco.franja === t.id;
            const franja = FRANJAS.find((f) => f.id === t.id)!;
            return (
              <button
                key={t.id}
                type="button"
                onMouseEnter={() => onFoco({ grupo, dia: dia.dia, franja: t.id })}
                onFocus={() => onFoco({ grupo, dia: dia.dia, franja: t.id })}
                onClick={() => onFoco({ grupo, dia: dia.dia, franja: t.id })}
                aria-label={`${DIAS[dia.dia - 1]}, ${franja.nombre}: ${formatEuros(valor(t.cobrado_centimos))}`}
                className={`relative flex w-full shrink-0 items-center justify-center overflow-hidden text-[0.62rem] font-bold tabular-nums outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-carbon ${
                  activo ? 'ring-2 ring-inset ring-carbon' : ''
                }`}
                style={{
                  height: alto,
                  backgroundColor: COLOR[t.id].fondo,
                  color: COLOR[t.id].texto,
                  // 2 px de separación entre tramos (el de abajo no lleva).
                  borderTop: i < tramos.length - 1 ? '2px solid #fff' : undefined,
                  backgroundImage: rayada ? RAYADO : undefined,
                }}
              >
                {alto >= MIN_ETIQUETA && <span className="pointer-events-none">{eurosCortos(valor(t.cobrado_centimos))}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {etiquetaAbajo && <span className="mt-1 text-[0.6rem] text-carbon/50">{etiquetaAbajo}</span>}
    </div>
  );
}

function Leyenda({ comparar, semanaA, semanaB }: { comparar: boolean; semanaA: string; semanaB: string }) {
  return (
    <ul
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-carbon/75 lg:flex-col lg:flex-nowrap lg:items-start lg:gap-y-2.5"
      aria-label="Leyenda"
    >
      <li className="hidden text-[0.65rem] font-semibold uppercase tracking-wider text-carbon/50 lg:block">Horas del día</li>
      {FRANJAS.map((f) => (
        <li key={f.id} className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px]" style={{ backgroundColor: COLOR[f.id].fondo }} aria-hidden="true" />
          <span>
            <strong className="font-semibold text-carbon/85">{f.nombre}</strong> <span className="text-carbon/50">{f.horario}</span>
          </span>
        </li>
      ))}
      {comparar && (
        <>
          <li className="flex items-center gap-1.5 sm:ml-2 lg:ml-0 lg:mt-2">
            <span className="h-3 w-5 rounded-[3px] bg-[#A3283A]" aria-hidden="true" /> Semana {textoSemana(semanaA)}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-5 rounded-[3px] bg-[#A3283A]" style={{ backgroundImage: RAYADO }} aria-hidden="true" /> Semana{' '}
            {textoSemana(semanaB)} (rayada)
          </li>
        </>
      )}
    </ul>
  );
}

/**
 * Panel → Informes → «Días y franjas»: una barra por día de la semana partida en mañana, mediodía,
 * tarde y noche, con lo vendido dentro. Modo «Comparar semanas»: dos barras por día (una lisa y otra rayada).
 */
export function DiasFranjas({ datos, hasta, sufijo }: { datos: InformeTiempo; hasta: string; sufijo: string }) {
  const [modo, setModo] = useState<Modo>('periodo');
  const [medida, setMedida] = useState<Medida>('media');
  const [verTabla, setVerTabla] = useState(false);
  const [foco, setFoco] = useState<Foco>(null);

  // Semanas para comparar: las 12 últimas hasta la del final del periodo.
  const semanas = useMemo(() => Array.from({ length: 12 }, (_, i) => addDays(lunesDe(hasta), -7 * i)), [hasta]);
  const [semanaA, setSemanaA] = useState(semanas[0]);
  const [semanaB, setSemanaB] = useState(semanas[1]);
  const [comparacion, setComparacion] = useState<{ A: InformeTiempo; B: InformeTiempo } | null>(null);
  const [cargandoComp, setCargandoComp] = useState(false);
  const [errorComp, setErrorComp] = useState<string | null>(null);

  useEffect(() => {
    setSemanaA(semanas[0]);
    setSemanaB(semanas[1]);
  }, [semanas]);

  useEffect(() => {
    if (modo !== 'comparar') return;
    let activo = true;
    setCargandoComp(true);
    setErrorComp(null);
    Promise.all([fetchInformeTiempo(semanaA, addDays(semanaA, 6)), fetchInformeTiempo(semanaB, addDays(semanaB, 6))]).then(([a, b]) => {
      if (!activo) return;
      setCargandoComp(false);
      if (a.error || b.error || !a.data || !b.data) return setErrorComp(a.error ?? b.error ?? 'No se ha podido cargar la comparación.');
      setComparacion({ A: a.data, B: b.data });
    });
    return () => {
      activo = false;
    };
  }, [modo, semanaA, semanaB]);

  const periodo = useMemo(() => porDiaYFranja(datos), [datos]);
  const compA = useMemo(() => (comparacion ? porDiaYFranja(comparacion.A) : null), [comparacion]);
  const compB = useMemo(() => (comparacion ? porDiaYFranja(comparacion.B) : null), [comparacion]);

  const comparar = modo === 'comparar';
  // En el periodo, «media por jornada» divide cada día entre cuántos de ese día tiene el periodo.
  const valorPeriodo = (d: DiaFranjas) => (c: number) => (medida === 'media' && d.jornadas ? Math.round(c / d.jornadas) : c);
  const identidad = () => (c: number) => c;

  const max = comparar
    ? Math.max(0, ...(compA ?? []).map((d) => d.cobrado_centimos), ...(compB ?? []).map((d) => d.cobrado_centimos))
    : Math.max(0, ...periodo.map((d) => valorPeriodo(d)(d.cobrado_centimos)));
  const mejor = !comparar && max > 0 ? periodo.find((d) => valorPeriodo(d)(d.cobrado_centimos) === max)?.dia ?? null : null;
  // Semana en curso: los días que aún no han llegado no cuentan, y la otra semana se compara hasta el mismo día.
  const futuro = (i: number) => comparar && addDays(semanaA, i) > hasta;
  const diasComparables = comparar ? Array.from({ length: 7 }, (_, i) => i).filter((i) => !futuro(i)).length : 7;
  const totalA = (compA ?? []).slice(0, diasComparables).reduce((s, d) => s + d.cobrado_centimos, 0);
  const totalB = (compB ?? []).slice(0, diasComparables).reduce((s, d) => s + d.cobrado_centimos, 0);
  const variacion = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

  // Detalle de lo señalado (debajo de la gráfica).
  const detalle = (() => {
    if (!foco) return null;
    const fuente = comparar ? (foco.grupo === 'A' ? compA : compB) : periodo;
    const d = fuente?.find((x) => x.dia === foco.dia);
    const t = d?.franjas.find((f) => f.id === foco.franja);
    if (!d || !t) return null;
    const v = comparar ? identidad() : valorPeriodo(d);
    const franja = FRANJAS.find((f) => f.id === foco.franja)!;
    return {
      titulo: `${DIAS[d.dia - 1]} · ${franja.nombre} (${franja.horario})${comparar ? ` · semana ${textoSemana(foco.grupo === 'A' ? semanaA : semanaB)}` : ''}`,
      importe: v(t.cobrado_centimos),
      ventas: comparar || medida === 'total' || !d.jornadas ? t.ventas : Math.round((t.ventas / d.jornadas) * 10) / 10,
      pct: d.cobrado_centimos ? Math.round((t.cobrado_centimos / d.cobrado_centimos) * 100) : 0,
    };
  })();

  const descargar = () => {
    if (comparar && compA && compB) {
      downloadTablaCsv(
        `informe-comparar-semanas-${semanaA}_${semanaB}`,
        ['Día', ...FRANJAS.map((f) => `${f.nombre} ${textoSemana(semanaA)} (€)`), `Total ${textoSemana(semanaA)} (€)`, ...FRANJAS.map((f) => `${f.nombre} ${textoSemana(semanaB)} (€)`), `Total ${textoSemana(semanaB)} (€)`, 'Variación (%)'],
        compA.map((a, i) => {
          const b = compB[i];
          return [DIAS[a.dia - 1], ...a.franjas.map((f) => csvEuros(f.cobrado_centimos)), csvEuros(a.cobrado_centimos), ...b.franjas.map((f) => csvEuros(f.cobrado_centimos)), csvEuros(b.cobrado_centimos), variacion(a.cobrado_centimos, b.cobrado_centimos) ?? ''];
        })
      );
    } else {
      downloadTablaCsv(
        `informe-dias-franjas-${sufijo}`,
        ['Día', 'Jornadas', ...FRANJAS.map((f) => `${f.nombre} (€)`), 'Total (€)', 'Media por jornada (€)', 'Ventas'],
        periodo.map((d) => [DIAS[d.dia - 1], d.jornadas, ...d.franjas.map((f) => csvEuros(f.cobrado_centimos)), csvEuros(d.cobrado_centimos), csvEuros(d.jornadas ? Math.round(d.cobrado_centimos / d.jornadas) : 0), d.ventas])
      );
    }
  };

  const boton = (activo: boolean) =>
    `rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${focusRing} ${
      activo ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/75 hover:border-vino hover:text-vino'
    }`;

  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label="Días y franjas">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">Días y franjas</h3>
          <p className="text-xs text-carbon/55">Lo cobrado cada día de la semana (de la jornada del bar), partido por franjas del día.</p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" aria-pressed={verTabla} onClick={() => setVerTabla((v) => !v)} className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino ${focusRing}`}>
            <Table2 size={14} aria-hidden="true" /> {verTabla ? 'Ver gráfica' : 'Ver tabla'}
          </button>
          <button type="button" onClick={descargar} disabled={comparar && !compA} className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino disabled:opacity-40 ${focusRing}`}>
            <Download size={14} aria-hidden="true" /> CSV
          </button>
        </div>
      </header>

      <div className="space-y-4 px-4 py-4">
        {/* Controles en una fila, encima de la gráfica */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5" role="group" aria-label="Qué ver">
            <button type="button" aria-pressed={!comparar} onClick={() => setModo('periodo')} className={boton(!comparar)}>
              Periodo elegido
            </button>
            <button type="button" aria-pressed={comparar} onClick={() => setModo('comparar')} className={boton(comparar)}>
              Comparar semanas
            </button>
          </div>
          {!comparar ? (
            <div className="flex gap-1.5 sm:ml-auto" role="group" aria-label="Medida">
              <button type="button" aria-pressed={medida === 'media'} onClick={() => setMedida('media')} className={boton(medida === 'media')}>
                Media por jornada
              </button>
              <button type="button" aria-pressed={medida === 'total'} onClick={() => setMedida('total')} className={boton(medida === 'total')}>
                Total del periodo
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs sm:ml-auto">
              <label className="flex items-center gap-1.5">
                <span className="font-semibold text-carbon/70">Semana</span>
                <select value={semanaA} onChange={(e) => setSemanaA(e.target.value)} className="rounded-r-sm border border-carbon/25 bg-white px-2 py-1.5 text-sm outline-none focus:border-vino">
                  {semanas.map((s) => (
                    <option key={s} value={s}>{textoSemana(s)}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <span className="font-semibold text-carbon/70">frente a</span>
                <select value={semanaB} onChange={(e) => setSemanaB(e.target.value)} className="rounded-r-sm border border-carbon/25 bg-white px-2 py-1.5 text-sm outline-none focus:border-vino">
                  {semanas.map((s) => (
                    <option key={s} value={s}>{textoSemana(s)}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {comparar && compA && compB && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-r-sm bg-piedra-suave/50 px-2 py-2">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-carbon/55">{textoSemana(semanaA)}</p>
              <p className="font-display text-xl font-bold tabular-nums">{formatEuros(totalA)}</p>
            </div>
            <div className="rounded-r-sm bg-piedra-suave/50 px-2 py-2">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-carbon/55">{textoSemana(semanaB)}</p>
              <p className="font-display text-xl font-bold tabular-nums">{formatEuros(totalB)}</p>
            </div>
            <div className="rounded-r-sm bg-piedra-suave/50 px-2 py-2">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-carbon/55">Diferencia</p>
              <p className="flex items-center justify-center gap-1 font-display text-xl font-bold tabular-nums">
                {variacion(totalA, totalB) === null ? '—' : (
                  <>
                    {(variacion(totalA, totalB) ?? 0) >= 0 ? <ArrowUpRight size={18} aria-hidden="true" /> : <ArrowDownRight size={18} aria-hidden="true" />}
                    {variacion(totalA, totalB)! > 0 ? '+' : ''}
                    {variacion(totalA, totalB)} %
                  </>
                )}
              </p>
            </div>
            {diasComparables < 7 && (
              <p className="col-span-3 text-left text-xs text-carbon/60">
                {diasComparables === 0
                  ? 'Esa semana aún no ha empezado.'
                  : `Semana en curso: las dos se comparan de lunes a ${DIAS[diasComparables - 1].toLowerCase()}. Los días que faltan salen como «aún no».`}
              </p>
            )}
          </div>
        )}

        {comparar && cargandoComp && !comparacion ? (
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-carbon/60" role="status">
            <Loader2 size={18} className="animate-spin text-vino" aria-hidden="true" /> Cargando las dos semanas…
          </p>
        ) : comparar && errorComp ? (
          <Notice kind="error">{errorComp}</Notice>
        ) : max <= 0 ? (
          <p className="py-10 text-center text-sm text-carbon/55">Sin ventas {comparar ? 'en esas semanas' : 'en el periodo'}.</p>
        ) : verTabla ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-carbon/55">
                  <th scope="col" className="px-2 py-2 font-semibold">Día</th>
                  {comparar ? (
                    <>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">{textoSemana(semanaA)}</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">{textoSemana(semanaB)}</th>
                      <th scope="col" className="px-2 py-2 text-right font-semibold">Variación</th>
                    </>
                  ) : (
                    <>
                      {FRANJAS.map((f) => (
                        <th key={f.id} scope="col" className="px-2 py-2 text-right font-semibold">{f.nombre}</th>
                      ))}
                      <th scope="col" className="px-2 py-2 text-right font-semibold">{medida === 'media' ? 'Media/jornada' : 'Total'}</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-carbon/10">
                {(comparar ? compA ?? [] : periodo).map((d, i) => {
                  const v = comparar ? identidad() : valorPeriodo(d);
                  const b = compB?.[i];
                  const var_ = b && !futuro(i) ? variacion(d.cobrado_centimos, b.cobrado_centimos) : null;
                  return (
                    <tr key={d.dia}>
                      <th scope="row" className="px-2 py-1.5 text-left font-semibold">{DIAS[d.dia - 1]}</th>
                      {comparar ? (
                        <>
                          <td className="px-2 py-1.5 text-right tabular-nums">{formatEuros(d.cobrado_centimos)}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{b ? formatEuros(b.cobrado_centimos) : '—'}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{var_ === null ? '—' : `${var_ > 0 ? '+' : ''}${var_} %`}</td>
                        </>
                      ) : (
                        <>
                          {d.franjas.map((f) => (
                            <td key={f.id} className="px-2 py-1.5 text-right tabular-nums">{f.cobrado_centimos ? formatEuros(v(f.cobrado_centimos)) : '—'}</td>
                          ))}
                          <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{formatEuros(v(d.cobrado_centimos))}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            {/* Días en la base y, a la derecha, las horas del día (en el móvil la leyenda va encima) */}
            <div className="flex flex-col gap-4 lg:flex-row-reverse lg:items-start">
            <div className="lg:w-48 lg:shrink-0 lg:border-l lg:border-carbon/10 lg:pl-4 lg:pt-5">
              <Leyenda comparar={comparar} semanaA={semanaA} semanaB={semanaB} />
            </div>
            <div className={`relative min-w-0 flex-1 ${comparar && cargandoComp ? 'opacity-60' : ''}`} onMouseLeave={() => setFoco(null)}>
              {/* Rejilla discreta: la mitad y el máximo */}
              <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: ALTO + 18 }} aria-hidden="true">
                {[1, 0.5, 0].map((p) => (
                  <div key={p} className="flex items-center gap-2 border-t border-dashed border-carbon/10 text-[0.6rem] text-carbon/40" style={{ marginTop: p === 1 ? 18 : 0 }}>
                    <span className="-mt-3 bg-white pr-1">{p > 0 ? eurosCortos(max * p) : ''}</span>
                  </div>
                ))}
              </div>
              <div className="relative grid grid-cols-7 gap-1.5 pt-[18px] sm:gap-3">
                {(comparar ? compA ?? [] : periodo).map((d, i) => {
                  const b = comparar ? compB?.[i] : null;
                  const aunNo = futuro(i);
                  const var_ = b && !aunNo ? variacion(d.cobrado_centimos, b.cobrado_centimos) : null;
                  return (
                    <div key={d.dia} className="flex flex-col items-center">
                      <div className="flex w-full items-end justify-center gap-1">
                        <Barra
                          dia={d}
                          valor={comparar ? identidad() : valorPeriodo(d)}
                          max={max}
                          grupo="A"
                          rayada={false}
                          foco={foco}
                          onFoco={setFoco}
                          etiquetaAbajo={comparar ? fechaCorta(addDays(semanaA, i)) : undefined}
                        />
                        {b && (
                          <Barra dia={b} valor={identidad()} max={max} grupo="B" rayada foco={foco} onFoco={setFoco} etiquetaAbajo={fechaCorta(addDays(semanaB, i))} />
                        )}
                      </div>
                      <span className="mt-1.5 flex items-center gap-0.5 text-xs font-semibold text-carbon/80">
                        <span className="sm:hidden">{DIAS_CORTOS[d.dia - 1]}</span>
                        <span className="hidden sm:inline">{DIAS[d.dia - 1]}</span>
                        {d.dia === mejor && (
                          <>
                            <Star size={12} className="fill-piedra text-piedra" aria-hidden="true" />
                            <span className="sr-only">(el día más fuerte)</span>
                          </>
                        )}
                      </span>
                      {aunNo ? (
                        <span className="text-[0.65rem] text-carbon/45">aún no</span>
                      ) : (
                        var_ !== null && (
                          <span className={`text-[0.65rem] font-semibold tabular-nums ${var_ >= 0 ? 'text-[#1f4a2b]' : 'text-vino'}`}>
                            {var_ >= 0 ? '▲' : '▼'} {var_ > 0 ? '+' : ''}
                            {var_} %
                          </span>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            </div>

            <p className="min-h-[1.25rem] text-sm text-carbon/80" aria-live="polite">
              {detalle ? (
                <>
                  <strong>{detalle.titulo}</strong>: <strong className="tabular-nums">{formatEuros(detalle.importe)}</strong>
                  {!comparar && medida === 'media' ? ' de media' : ''} · {detalle.ventas.toLocaleString('es-ES')} ventas · {detalle.pct} % del día
                </>
              ) : (
                <span className="text-carbon/50">Toca o pasa por encima de un tramo para ver el detalle.</span>
              )}
            </p>
            {mejor && (
              <p className="flex items-center gap-1.5 text-xs text-carbon/70">
                <Star size={13} className="fill-piedra text-piedra" aria-hidden="true" />
                Día más fuerte del periodo: <strong>{DIAS[mejor - 1]}</strong>
                {(() => {
                  const d = periodo.find((x) => x.dia === mejor)!;
                  const top = [...d.franjas].sort((a, b) => b.cobrado_centimos - a.cobrado_centimos)[0];
                  const f = FRANJAS.find((x) => x.id === top.id)!;
                  return (
                    <>
                      , sobre todo <strong>{f.cuando}</strong> ({Math.round((top.cobrado_centimos / Math.max(1, d.cobrado_centimos)) * 100)} % de ese día).
                    </>
                  );
                })()}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
