import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Download, Loader2, Star, TrendingDown } from 'lucide-react';
import { Notice, Switch, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { COLOR, eurosCorto, textoVariacion, textoVariacionLargo, type Variacion } from '@/areas/gestion/informes/admin/ventasDias';

// ---------------------------------------------------------------------
// Barras verticales (días o semanas). Cada barra es un botón: el ratón previsualiza, el clic (o un toque)
// fija y otro clic en la misma la suelta. Con las flechas se pasa de una a otra.
// ---------------------------------------------------------------------

export interface Barra {
  key: string;
  /** Debajo de la barra: «L», «S3». */
  etiqueta: string;
  /** Para el lector de pantalla y el tooltip: «Miércoles», «Semana 3». */
  nombre: string;
  valor: number;
  /** Lo de la semana anterior (barra fantasma detrás). */
  previo?: number | null;
  variacion?: Variacion;
  marca?: 'mas' | 'menos';
  /** Sin datos posibles (día que aún no ha llegado o fuera del periodo). */
  vacia?: boolean;
  /** Texto añadido al aria-label: «en 41 ventas». */
  detalle: string;
  tooltip: ReactNode;
}

export function Barras({
  barras,
  activa,
  fijada,
  comparar,
  onPrevia,
  onFijar,
  etiquetaGrupo,
}: {
  barras: Barra[];
  /** La que se ve ahora (ratón, foco o fijada): lleva tooltip. */
  activa: string | null;
  fijada: string | null;
  comparar: boolean;
  onPrevia: (key: string | null) => void;
  onFijar: (key: string) => void;
  etiquetaGrupo: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const max = Math.max(1, ...barras.map((b) => Math.max(b.valor, comparar ? (b.previo ?? 0) : 0)));
  const muchas = barras.length > 10;

  const mover = (e: KeyboardEvent, i: number) => {
    const destino =
      e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? barras.length - 1 : null;
    if (destino === null) return;
    e.preventDefault();
    refs.current[Math.max(0, Math.min(barras.length - 1, destino))]?.focus();
  };

  return (
    <div className={muchas ? 'overflow-x-auto pb-1' : ''}>
      <div role="group" aria-label={etiquetaGrupo} className={`flex gap-1 sm:gap-2 ${muchas ? 'min-w-max' : ''}`}>
        {barras.map((b, i) => {
          const pct = (b.valor / max) * 100;
          const pctPrevio = comparar && b.previo ? (b.previo / max) * 100 : 0;
          const fuerte = fijada === b.key || activa === b.key || b.marca === 'mas';
          const lado = i < 2 ? 'left-0' : i >= barras.length - 2 ? 'right-0' : 'left-1/2 -translate-x-1/2';
          const aria = [
            `${b.nombre}: ${b.vacia ? 'sin datos' : `${formatEuros(b.valor)} ${b.detalle}`}`,
            b.marca === 'mas' ? 'más vende' : b.marca === 'menos' ? 'menos vende' : '',
            comparar ? textoVariacionLargo(b.variacion ?? null) : '',
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <div key={b.key} className={`relative flex-1 ${muchas ? 'w-11 flex-none' : 'min-w-0'}`}>
              <button
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                aria-pressed={fijada === b.key}
                aria-label={aria}
                onPointerEnter={(e) => e.pointerType === 'mouse' && onPrevia(b.key)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && onPrevia(null)}
                // Solo con teclado: un toque en el móvil también da el foco y no debe dejar el día puesto.
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && onPrevia(b.key)}
                onBlur={() => onPrevia(null)}
                onClick={() => onFijar(b.key)}
                onKeyDown={(e) => mover(e, i)}
                className={`group flex w-full flex-col items-stretch rounded-r-sm pt-5 ${focusRing}`}
              >
                <span className="relative block h-40 overflow-hidden rounded-t-[4px]" style={{ backgroundColor: COLOR.pista }}>
                  {pctPrevio > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 rounded-t-[4px] transition-[height] duration-300 motion-reduce:transition-none"
                      style={{ height: `${pctPrevio}%`, backgroundColor: COLOR.fantasma }}
                    />
                  )}
                  {!b.vacia && b.valor > 0 && (
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-0 rounded-t-[4px] transition-[height] duration-300 motion-reduce:transition-none ${comparar ? 'inset-x-[18%]' : 'inset-x-[8%]'}`}
                      style={{ height: `${Math.max(1.5, pct)}%`, backgroundColor: fuerte ? COLOR.fuerte : COLOR.barra }}
                    />
                  )}
                </span>
                <span
                  className={`mt-1 block text-center text-xs font-semibold ${fijada === b.key ? 'rounded-full bg-vino text-white' : 'text-carbon/75'}`}
                  aria-hidden="true"
                >
                  {b.etiqueta}
                </span>
                {comparar && (
                  <span
                    aria-hidden="true"
                    className={`block whitespace-nowrap text-center text-[0.6rem] font-semibold tabular-nums sm:text-[0.65rem] ${b.variacion?.tipo === 'pct' && b.variacion.pct < 0 ? 'text-vino' : 'text-carbon/70'}`}
                  >
                    {b.vacia ? '' : textoVariacion(b.variacion ?? null).replace(/ /g, '') || '—'}
                  </span>
                )}
              </button>
              {/* Importe encima de la barra (fuera del botón para que no lo tape el recorte de la pista). */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-x-1 flex flex-col items-center whitespace-nowrap text-[0.6rem] font-semibold leading-tight tabular-nums text-carbon sm:flex-row sm:justify-center sm:gap-0.5 sm:text-xs"
                style={{ bottom: `calc(${comparar ? '2.4rem' : '1.4rem'} + ${(Math.max(pct, pctPrevio) / 100) * 10}rem + 2px)` }}
              >
                {b.marca === 'mas' && <Star size={11} fill={COLOR.estrella} stroke={COLOR.estrella} />}
                {b.marca === 'menos' && <TrendingDown size={11} className="text-vino" />}
                {b.vacia ? '—' : eurosCorto(b.valor)}
              </span>
              {activa === b.key && (
                <div
                  role="tooltip"
                  className={`pointer-events-none absolute top-6 z-20 w-48 rounded-r-sm border border-piedra/60 bg-white px-3 py-2 text-xs text-carbon shadow-lg ${lado}`}
                >
                  {b.tooltip}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Tarjeta «Ventas por día» con sus controles
// ---------------------------------------------------------------------

export type Vista = 'dias' | 'semanas';
export type Metrica = 'media' | 'total';

function Segmentos<T extends string>({ valor, opciones, onChange, etiqueta }: { valor: T; opciones: { id: T; label: string }[]; onChange: (v: T) => void; etiqueta: string }) {
  return (
    <div role="group" aria-label={etiqueta} className="inline-flex rounded-r-sm bg-piedra-suave p-0.5">
      {opciones.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={valor === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-r-sm px-3 py-1.5 text-xs font-semibold ${focusRing} ${valor === o.id ? 'bg-vino text-white shadow-sm' : 'text-carbon/70 hover:text-vino'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function TarjetaVentasPorDia({
  vista,
  onVista,
  metrica,
  onMetrica,
  mostrarMetrica,
  chips,
  comparar,
  onComparar,
  compararBloqueado,
  nota,
  resumen,
  loading,
  error,
  sinVentas,
  onCsv,
  children,
}: {
  vista: Vista;
  onVista: (v: Vista) => void;
  metrica: Metrica;
  onMetrica: (m: Metrica) => void;
  mostrarMetrica: boolean;
  /** Los chips de semana (solo en «Por días»). */
  chips: ReactNode;
  comparar: boolean;
  onComparar: (v: boolean) => void;
  /** Por qué no se puede comparar ahora (null = sí se puede). */
  compararBloqueado: string | null;
  nota: ReactNode;
  resumen: string;
  loading: boolean;
  error: string | null;
  sinVentas: boolean;
  onCsv: () => void;
  children: ReactNode;
}) {
  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label="Ventas por día">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-vino">Ventas por día</h3>
          <p className="text-xs text-carbon/55">
            {vista === 'dias' ? 'Qué días se vende más y cuáles menos. Pasa por un día (o tócalo) para ver sus horas.' : 'Cobrado cada semana, de lunes a domingo. Toca una semana para ver sus días.'}
          </p>
        </div>
        <button type="button" onClick={onCsv} className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino ${focusRing}`}>
          <Download size={14} aria-hidden="true" /> CSV
        </button>
      </header>

      <div className="space-y-3 px-4 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmentos etiqueta="Vista" valor={vista} onChange={onVista} opciones={[{ id: 'dias', label: 'Por días' }, { id: 'semanas', label: 'Por semanas' }]} />
          {mostrarMetrica && (
            <Segmentos etiqueta="Qué se mide" valor={metrica} onChange={onMetrica} opciones={[{ id: 'media', label: 'Media por jornada' }, { id: 'total', label: 'Total' }]} />
          )}
          <span className="ml-auto inline-flex items-center gap-2 text-xs font-semibold text-carbon/75">
            <span id="comparar-label" className={compararBloqueado ? 'text-carbon/45' : ''}>Comparar con la semana anterior</span>
            <Switch checked={comparar && !compararBloqueado} onChange={onComparar} label="Comparar con la semana anterior" disabled={!!compararBloqueado} />
          </span>
        </div>
        {compararBloqueado && <p className="text-right text-[0.7rem] text-carbon/50">{compararBloqueado}</p>}
        {vista === 'dias' && chips}
        {nota}
      </div>

      <div className={`relative px-4 pb-4 pt-16 ${loading ? 'opacity-60' : ''}`}>
        {loading && (
          <Loader2 size={18} className="absolute right-4 top-4 animate-spin text-vino" aria-label="Cargando" />
        )}
        {error ? <Notice kind="error">{error}</Notice> : sinVentas ? <p className="py-10 text-center text-sm text-carbon/55">Sin ventas en este periodo.</p> : children}
        {comparar && !compararBloqueado && !error && !sinVentas && (
          <p className="mt-2 flex items-center gap-2 text-[0.7rem] text-carbon/55">
            <span className="inline-block h-2.5 w-3 rounded-sm" style={{ backgroundColor: COLOR.fantasma }} aria-hidden="true" /> Semana anterior
            <span className="inline-block h-2.5 w-3 rounded-sm" style={{ backgroundColor: COLOR.barra }} aria-hidden="true" /> Esta
          </p>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {resumen}
      </p>
    </section>
  );
}
