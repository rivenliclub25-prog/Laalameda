import { useMemo } from 'react';
import { Download, Pin } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, ordenHora, textoHora, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';
import { COLOR, textoVariacion, variacion } from '@/areas/gestion/informes/admin/ventasDias';

type Fila = { hora: number; ventas: number; cobrado: number; previo: number | null };

/**
 * «Por hora»: barras horizontales por hora, en orden de jornada (de las 8:00 al cierre). Enseña el día que se
 * está mirando arriba (o todos) y, si se compara, una marca fina con lo de la semana anterior.
 */
export function PorHora({
  fuente,
  previa,
  dia,
  fijado,
  media,
  contexto,
  sufijo,
}: {
  fuente: InformeTiempo | null;
  previa: InformeTiempo | null;
  /** 1 = lunes … 7 = domingo; null = todos los días. */
  dia: number | null;
  fijado: boolean;
  /** Media por jornada (solo con todo el periodo): se divide por las jornadas de ese día. */
  media: boolean;
  /** «Semana 2 · 10–16 nov» o «Todo el periodo». */
  contexto: string;
  sufijo: string;
}) {
  const { filas, max, divisor } = useMemo(() => {
    const divisor = !media || !fuente
      ? 1
      : Math.max(1, dia ? (fuente.por_dia.find((d) => d.dia === dia)?.jornadas ?? 1) : fuente.por_dia.reduce((s, d) => s + d.jornadas, 0));
    const porHora = new Map<number, Fila>();
    const celda = (hora: number) => {
      let f = porHora.get(hora);
      if (!f) porHora.set(hora, (f = { hora, ventas: 0, cobrado: 0, previo: previa ? 0 : null }));
      return f;
    };
    for (const c of fuente?.por_dia_hora ?? []) {
      if (dia && c.dia !== dia) continue;
      const f = celda(c.hora);
      f.ventas += c.ventas;
      f.cobrado += c.cobrado_centimos;
    }
    for (const c of previa?.por_dia_hora ?? []) {
      if (dia && c.dia !== dia) continue;
      celda(c.hora).previo! += c.cobrado_centimos;
    }
    const filas = [...porHora.values()]
      .map((f) => ({ ...f, cobrado: Math.round(f.cobrado / divisor) }))
      .sort((a, b) => ordenHora(a.hora) - ordenHora(b.hora));
    const max = Math.max(1, ...filas.map((f) => Math.max(f.cobrado, f.previo ?? 0)));
    return { filas, max, divisor };
  }, [fuente, previa, dia, media]);

  const titulo = `Por hora · ${dia ? DIAS[dia - 1] : 'Todos los días'}`;

  return (
    <section className="rounded-r-lg border border-piedra/50 bg-white shadow-sm" aria-label={titulo}>
      <header className="flex items-start justify-between gap-3 border-b border-carbon/10 px-4 py-3">
        <div>
          <h3 className="flex items-center gap-1.5 font-display text-xl font-semibold text-vino">
            {titulo}
            {fijado && <Pin size={15} aria-label="(fijado)" />}
          </h3>
          <p className="text-xs text-carbon/55">
            {contexto}
            {media ? ` · media por jornada${divisor > 1 ? ` (${divisor} jornadas)` : ''}` : ''}
            {previa ? ' · la marca fina es la semana anterior' : ''}
          </p>
        </div>
        <button
          type="button"
          disabled={filas.length === 0}
          onClick={() =>
            downloadTablaCsv(
              `informe-horas-${dia ? DIAS[dia - 1].toLowerCase() : 'todos'}-${sufijo}`,
              ['Hora', 'Ventas', media ? 'Media por jornada (€)' : 'Cobrado (€)', ...(previa ? ['Semana anterior (€)', 'Variación'] : [])],
              filas.map((f) => [
                textoHora(f.hora),
                f.ventas,
                csvEuros(f.cobrado),
                ...(previa ? [csvEuros(f.previo ?? 0), textoVariacion(variacion(f.cobrado, f.previo))] : []),
              ])
            )
          }
          className={`inline-flex items-center gap-1 rounded-r-sm text-xs font-semibold text-carbon/60 hover:text-vino disabled:opacity-40 ${focusRing}`}
        >
          <Download size={14} aria-hidden="true" /> CSV
        </button>
      </header>
      {filas.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-carbon/55">Sin ventas.</p>
      ) : (
        <ul className="space-y-1.5 px-4 py-3 text-sm">
          {filas.map((f) => {
            const v = previa ? variacion(f.cobrado, f.previo) : null;
            return (
              <li key={f.hora} className="grid grid-cols-[44px_1fr_auto] items-center gap-2">
                <span className="tabular-nums text-carbon/60">{textoHora(f.hora)}</span>
                <span className="relative h-4 rounded-sm" style={{ backgroundColor: COLOR.pista }}>
                  {f.cobrado > 0 && (
                    <span
                      className="absolute inset-y-0 left-0 rounded-sm transition-[width] duration-300 motion-reduce:transition-none"
                      style={{ width: `${Math.max(1.5, (f.cobrado / max) * 100)}%`, backgroundColor: COLOR.barra }}
                    />
                  )}
                  {previa && (f.previo ?? 0) > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -inset-y-0.5 w-0.5 rounded-full"
                      style={{ left: `calc(${((f.previo ?? 0) / max) * 100}% - 1px)`, backgroundColor: COLOR.carbon }}
                    />
                  )}
                </span>
                <span className="min-w-[5.5rem] text-right tabular-nums">
                  {formatEuros(f.cobrado)} <span className="text-xs text-carbon/50">({f.ventas})</span>
                  {v && (
                    <span className={`block text-[0.65rem] font-semibold ${v.tipo === 'pct' && v.pct < 0 ? 'text-vino' : 'text-carbon/65'}`}>
                      {textoVariacion(v)}
                      <span className="sr-only"> frente a la semana anterior ({formatEuros(f.previo ?? 0)})</span>
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
