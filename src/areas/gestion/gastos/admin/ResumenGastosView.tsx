import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { fetchEspacio, fetchGastos } from '@/areas/gestion/gastos/api';
import { DIAS_ENLACE, exportarGastosExcel } from '@/areas/gestion/gastos/exportarGastos';
import { formatoBytes, periodoAnterior, resumir, type Partida } from '@/areas/gestion/gastos/logica';
import { METODOS_PAGO, ZONAS, type Gasto } from '@/areas/gestion/gastos/types';

/** Límite de Storage del plan gratuito de Supabase (GASTOS.md §12). */
const LIMITE_BYTES = 1024 * 1024 * 1024;

const fechaEs = (iso: string) => iso.split('-').reverse().join('/');

/** Resumen del periodo (GASTOS.md §6): por tipo, categoría, zona, fijo o variable, proveedor y método; Respaldo aparte. */
export function ResumenGastosView({
  gastos,
  desde,
  hasta,
  nombresTipo,
}: {
  gastos: Gasto[];
  desde: string;
  hasta: string;
  nombresTipo: Record<string, string>;
}) {
  const [anterior, setAnterior] = useState<Gasto[] | null>(null);
  const [espacio, setEspacio] = useState<{ archivos: number; bytes: number } | null>(null);
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [desdeAnt, hastaAnt] = useMemo(() => periodoAnterior(desde, hasta), [desde, hasta]);

  useEffect(() => {
    let vivo = true;
    fetchGastos(desdeAnt, hastaAnt).then(({ data }) => {
      if (vivo) setAnterior(data ? data.filter((g) => g.fecha >= desdeAnt && g.fecha <= hastaAnt) : null);
    });
    return () => {
      vivo = false;
    };
  }, [desdeAnt, hastaAnt]);

  useEffect(() => {
    fetchEspacio().then(({ data }) => setEspacio(data));
  }, []);

  const r = useMemo(() => resumir(gastos, nombresTipo, ZONAS, METODOS_PAGO), [gastos, nombresTipo]);
  const rAnt = useMemo(() => (anterior ? resumir(anterior, nombresTipo, ZONAS, METODOS_PAGO) : null), [anterior, nombresTipo]);
  const dif = rAnt ? r.bar_centimos - rAnt.bar_centimos : null;

  const exportar = async () => {
    setExportando(true);
    setError(null);
    try {
      await exportarGastosExcel(gastos, desde, hasta, nombresTipo);
    } catch (e) {
      console.error(e);
      setError('No se ha podido crear el Excel.');
    }
    setExportando(false);
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-r-sm border border-carbon/15 bg-white px-4 py-3">
          <p className="text-xs text-carbon/60">Gastos del bar · {fechaEs(desde)} – {fechaEs(hasta)}</p>
          <p className="font-display text-3xl font-semibold text-vino">{formatEuros(r.bar_centimos)}</p>
          {dif !== null && rAnt && (
            <p className="text-xs text-carbon/65">
              {dif === 0 ? 'Igual que' : dif > 0 ? `${formatEuros(dif)} más que` : `${formatEuros(-dif)} menos que`} el periodo anterior ({formatEuros(rAnt.bar_centimos)})
            </p>
          )}
        </div>
        <div className="rounded-r-sm border border-carbon/15 bg-white px-4 py-3">
          <p className="text-xs text-carbon/60">Fijos · Variables</p>
          <p className="text-lg font-semibold tabular-nums">
            {formatEuros(r.fijo_centimos)} · {formatEuros(r.variable_centimos)}
          </p>
          {r.porRepartir_centimos > 0 && <p className="text-xs font-semibold text-[#7a4e00]">Sin repartir: {formatEuros(r.porRepartir_centimos)}</p>}
          {r.pendiente_centimos > 0 && <p className="text-xs text-carbon/65">Pendiente de pagar: {formatEuros(r.pendiente_centimos)}</p>}
        </div>
        <div className="rounded-r-sm border border-carbon/15 bg-piedra-suave/50 px-4 py-3">
          <p className="text-xs text-carbon/60">Respaldo (dinero de fuera del bar)</p>
          <p className="text-lg font-semibold tabular-nums">Respaldo: {formatEuros(r.respaldo_centimos)} en este periodo</p>
          <p className="text-xs text-carbon/60">No resta del beneficio del bar.</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Tabla titulo="Por tipo" partidas={r.porTipo} total={r.bar_centimos - r.porRepartir_centimos} anterior={rAnt?.porTipo} />
        <Tabla titulo="Por zona" partidas={r.porZona} total={r.bar_centimos - r.porRepartir_centimos} anterior={rAnt?.porZona} />
        <Tabla titulo="Por categoría" partidas={r.porCategoria} total={r.bar_centimos - r.porRepartir_centimos} anterior={rAnt?.porCategoria} max={15} />
        <Tabla titulo="Por proveedor" partidas={r.porProveedor} total={r.bar_centimos} anterior={rAnt?.porProveedor} max={15} />
        <Tabla titulo="Por método de pago" partidas={r.porMetodo} total={r.bar_centimos} anterior={rAnt?.porMetodo} />
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-carbon/10 pt-4">
        <button type="button" onClick={exportar} disabled={exportando || gastos.length === 0} className={`btn-vino inline-flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-60 ${focusRing}`}>
          {exportando ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />} Exportar a Excel
        </button>
        <p className="text-xs text-carbon/60">
          Para la gestoría: un gasto por fila y sus líneas, con enlace a cada foto (válido {DIAS_ENLACE} días). Incluye los anulados, marcados.
        </p>
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      {espacio && (
        <p className="text-xs text-carbon/60">
          Fotos guardadas: {espacio.archivos} · {formatoBytes(espacio.bytes)} de 1 GB del plan gratuito (
          {Math.round((espacio.bytes / LIMITE_BYTES) * 100)} %).
          {espacio.bytes > LIMITE_BYTES * 0.8 && <strong className="text-vino"> Queda poco espacio: ver GASTOS.md §12.</strong>}
        </p>
      )}
    </div>
  );
}

function Tabla({ titulo, partidas, total, anterior, max }: { titulo: string; partidas: Partida[]; total: number; anterior?: Partida[]; max?: number }) {
  const ant = new Map((anterior ?? []).map((p) => [p.clave, p.centimos]));
  const filas = max ? partidas.slice(0, max) : partidas;
  return (
    <section className="rounded-r-sm border border-carbon/15 bg-white p-3">
      <h3 className="mb-2 text-sm font-semibold text-carbon/85">{titulo}</h3>
      {filas.length === 0 ? (
        <p className="text-xs text-carbon/55">Sin gastos repartidos.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="sr-only">
            <tr>
              <th>Partida</th>
              <th>Importe</th>
              <th>Periodo anterior</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((p) => {
              const pct = total > 0 ? Math.round((p.centimos / total) * 100) : 0;
              const a = ant.get(p.clave);
              return (
                <tr key={p.clave} className="border-t border-carbon/5">
                  <td className="py-1 pr-2">
                    <span className="block">{p.nombre}</span>
                    <span className="mt-0.5 block h-1.5 rounded-full bg-vino/70" style={{ width: `${Math.max(2, pct)}%` }} aria-hidden="true" />
                  </td>
                  <td className="py-1 text-right font-semibold tabular-nums">
                    {formatEuros(p.centimos)} <span className="text-xs font-normal text-carbon/55">{pct} %</span>
                  </td>
                  <td className="w-24 py-1 text-right text-xs tabular-nums text-carbon/55">{anterior ? (a === undefined ? '—' : formatEuros(a)) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {max && partidas.length > max && <p className="mt-1 text-xs text-carbon/55">Y {partidas.length - max} más.</p>}
      {anterior && <p className="mt-1 text-right text-[11px] text-carbon/45">gris: periodo anterior</p>}
    </section>
  );
}
