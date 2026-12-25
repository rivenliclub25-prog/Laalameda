import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, Trash2, X } from 'lucide-react';
import { Modal } from '@/plataforma/ui/Modal';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import {
  confirmarRecuento,
  descartarRecuento,
  fetchRecuentos,
  fetchRevision,
  quitarDelRecuento,
  volverAContar,
} from '@/areas/gestion/inventario/api';
import { RecuentoCiego } from '@/areas/gestion/inventario/components/RecuentoCiego';
import { fechaHora, textoCantidad } from '@/areas/gestion/inventario/logica';
import {
  AVISO_MERMA_PCT,
  ESTADOS_RECUENTO,
  type LineaRevision,
  type Recuento,
  type RecuentoHistorial,
  type RecuentoRevision,
  type StockIngrediente,
} from '@/areas/gestion/inventario/types';

const pct = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

function filtroTexto(r: Recuento): string {
  const partes = [...(r.filtro.categorias ?? []), ...(r.filtro.ubicaciones ?? [])];
  return partes.length ? partes.join(', ') : 'Todo';
}

/** Diferencia con signo: «−2 ud» (falta) o «+1 ud» (sobra). */
function conSigno(n: number, l: LineaRevision): string {
  if (n === 0) return '0';
  return `${n > 0 ? '+' : '−'}${textoCantidad(Math.abs(n), l)}`;
}

/**
 * Revisión de un recuento (INVENTARIO.md §6): lo contado frente a lo que esperaba la web, la pérdida explicada (bajas)
 * y sin explicar, en cantidad, euros y merma real %. Mientras está abierto o por revisar se puede pedir volver a contar,
 * quitar ingredientes, confirmar o descartar. Solo admins.
 */
function Revision({ id, onCambiado }: { id: string; onCambiado: () => void }) {
  const [datos, setDatos] = useState<RecuentoRevision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [ocupado, setOcupado] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [motivo, setMotivo] = useState('');

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchRevision(id);
    setDatos(data);
    setError(err);
  }, [id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const r = datos?.recuento;
  const activo = r?.estado === 'abierto' || r?.estado === 'pendiente';

  const totales = useMemo(() => {
    let sin = 0;
    let perdida = 0;
    let avisos = 0;
    for (const l of datos?.lineas ?? []) {
      sin += l.valor_sin_explicar_centimos ?? 0;
      perdida += l.valor_perdida_centimos ?? 0;
      if (l.aviso) avisos++;
    }
    return { sin, perdida, avisos };
  }, [datos]);

  const accion = async (fn: () => Promise<{ data: RecuentoRevision | null; error: string | null }>) => {
    setOcupado(true);
    setError(null);
    const { data, error: err } = await fn();
    setOcupado(false);
    if (err) return setError(err);
    if (data) setDatos(data);
    setMarcados(new Set());
    onCambiado();
  };

  const descartar = async () => {
    if (!motivo.trim()) return setError('Escribe por qué se descarta.');
    setOcupado(true);
    const { error: err } = await descartarRecuento(id, motivo.trim());
    setOcupado(false);
    if (err) return setError(err);
    setDescartando(false);
    setMotivo('');
    await cargar();
    onCambiado();
  };

  const alternar = (insumo: number) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(insumo)) n.delete(insumo);
      else n.add(insumo);
      return n;
    });

  if (!datos) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="flex items-center gap-2 text-sm text-carbon/60" role="status">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando…
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-carbon/75">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ESTADOS_RECUENTO[r!.estado].clase}`}>{ESTADOS_RECUENTO[r!.estado].label}</span>
        <span>
          {r!.origen === 'importacion' ? 'Importado del Excel' : 'Recuento'} del {fechaHora(r!.empezado_at)} · {filtroTexto(r!)} · {r!.contadas} de {r!.lineas} contados
        </span>
        {r!.confirmado_at && <span>Confirmado {fechaHora(r!.confirmado_at)}{r!.confirmado_por_nombre && ` por ${r!.confirmado_por_nombre}`}</span>}
        {r!.descartado_motivo && <span>Descartado: {r!.descartado_motivo}</span>}
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-r-md border border-piedra/60 bg-piedra-suave/40 px-4 py-2.5 text-sm">
        <span>
          Sin explicar: <strong className="tabular-nums">{formatEuros(totales.sin)}</strong>
        </span>
        <span>
          Pérdida total (con bajas): <strong className="tabular-nums">{formatEuros(totales.perdida)}</strong>
        </span>
        {totales.avisos > 0 && (
          <span className="inline-flex items-center gap-1 font-semibold text-amber-900">
            <AlertTriangle size={15} aria-hidden="true" /> {totales.avisos} por encima del {AVISO_MERMA_PCT} %
          </span>
        )}
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      <div className="overflow-x-auto rounded-r-md border border-carbon/10 bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-carbon/[0.03] text-left text-xs text-carbon/60">
            <tr>
              {activo && <th className="w-8 px-2 py-2" aria-label="Marcar" />}
              <th className="px-3 py-2">Ingrediente</th>
              <th className="px-3 py-2 text-right">Contado</th>
              <th className="px-3 py-2 text-right">Esperado</th>
              <th className="px-3 py-2 text-right">Diferencia</th>
              <th className="px-3 py-2 text-right">Bajas</th>
              <th className="px-3 py-2 text-right">Sin explicar</th>
              <th className="px-3 py-2 text-right">Merma real</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-carbon/10">
            {datos.lineas.map((l) => (
              <tr key={l.insumo_id} className={l.aviso ? 'bg-amber-50/60' : l.volver_a_contar ? 'bg-sky-50/60' : ''}>
                {activo && (
                  <td className="px-2 py-2">
                    <input
                      type="checkbox"
                      checked={marcados.has(l.insumo_id)}
                      onChange={() => alternar(l.insumo_id)}
                      aria-label={`Marcar ${l.nombre}`}
                      className="h-4 w-4 accent-vino"
                    />
                  </td>
                )}
                <td className="px-3 py-2">
                  <span className="font-semibold">{l.nombre}</span>
                  {l.volver_a_contar && <span className="ml-2 text-xs font-semibold text-sky-800">Volviendo a contar</span>}
                  {!l.base_at && <span className="ml-2 text-xs text-carbon/50">primer recuento</span>}
                  {l.contado_por_nombre && <span className="block text-xs text-carbon/50">{l.contado_por_nombre}</span>}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{l.contado === null ? '—' : l.contado_texto ?? textoCantidad(l.contado, l)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-carbon/70">{textoCantidad(l.esperado, l)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${l.diferencia !== null && l.diferencia < 0 ? 'text-red-700' : ''}`}>
                  {l.diferencia === null ? '—' : conSigno(l.diferencia, l)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-carbon/70">{l.bajas ? textoCantidad(l.bajas, l) : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {l.sin_explicar === null ? '—' : textoCantidad(l.sin_explicar, l)}
                  {l.valor_sin_explicar_centimos !== null && l.valor_sin_explicar_centimos !== 0 && (
                    <span className="block text-xs text-carbon/55">{formatEuros(l.valor_sin_explicar_centimos)}</span>
                  )}
                </td>
                <td className={`px-3 py-2 text-right tabular-nums ${l.aviso ? 'font-semibold text-amber-900' : ''}`}>
                  {l.merma_pct === null ? <span className="text-xs text-carbon/45">sin ventas</span> : `${pct.format(l.merma_pct)} %`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-carbon/55">
        Merma real = (bajas + sin explicar) / (consumido + pérdida). Las ventas empiezan a restar en INV4: hasta entonces sale «sin ventas». Si se registra
        tarde algo con una hora anterior al recuento, la pérdida se recalcula sola.
      </p>

      {activo && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => accion(() => volverAContar(id, [...marcados]))}
            disabled={ocupado || marcados.size === 0}
            className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}
          >
            <RotateCcw size={16} aria-hidden="true" /> Volver a contar ({marcados.size})
          </button>
          <button
            type="button"
            onClick={() => accion(() => quitarDelRecuento(id, [...marcados]))}
            disabled={ocupado || marcados.size === 0}
            className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}
          >
            <X size={16} aria-hidden="true" /> Quitar del recuento ({marcados.size})
          </button>
          <button
            type="button"
            onClick={() => accion(() => confirmarRecuento(id))}
            disabled={ocupado || r!.estado !== 'pendiente'}
            title={r!.estado !== 'pendiente' ? 'Primero hay que terminar de contar' : undefined}
            className={`btn-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}
          >
            {ocupado ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />} Confirmar: el stock
            queda en lo contado
          </button>
          <button type="button" onClick={() => setDescartando(true)} disabled={ocupado} className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
            <Trash2 size={16} aria-hidden="true" /> Descartar
          </button>
        </div>
      )}
      {descartando && (
        <div className="flex flex-wrap items-end gap-2 rounded-r-md border border-carbon/10 bg-white p-3">
          <label className="min-w-[240px] flex-1 text-xs font-semibold text-carbon/75">
            ¿Por qué se descarta? (el stock no cambia)
            <input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={200}
              className={`mt-1 block h-10 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-sm outline-none focus:border-vino ${focusRing}`}
            />
          </label>
          <button type="button" onClick={descartar} disabled={ocupado} className={`btn-vino px-4 py-2 text-sm ${focusRing}`}>
            Descartar recuento
          </button>
          <button type="button" onClick={() => setDescartando(false)} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
            Cancelar
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Pestaña «Recuentos» del panel (INV3): contar (el admin también cuenta a ciegas), revisar el recuento activo
 * y el historial con su pérdida. Solo admins.
 */
export function RecuentosView({ stock, onCambiado }: { stock: StockIngrediente[]; onCambiado: () => void }) {
  const [historial, setHistorial] = useState<RecuentoHistorial[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viendo, setViendo] = useState<RecuentoHistorial | null>(null);
  const [vuelta, setVuelta] = useState(0);

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchRecuentos();
    setHistorial(data);
    setError(err);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const cambiado = () => {
    cargar();
    setVuelta((v) => v + 1);
    onCambiado();
  };

  const activo = historial?.find((r) => r.estado === 'abierto' || r.estado === 'pendiente') ?? null;
  const pasados = historial?.filter((r) => r !== activo) ?? [];

  return (
    <div className="space-y-8">
      {error && <Notice kind="error">{error}</Notice>}

      <section aria-labelledby="rec-contar" className="max-w-[720px]">
        <h3 id="rec-contar" className="font-display text-lg font-semibold text-vino">
          Contar
        </h3>
        <div className="mt-2">
          <RecuentoCiego key={vuelta} stock={stock} onCambiado={cambiado} />
        </div>
      </section>

      {activo && (
        <section aria-labelledby="rec-revisar">
          <h3 id="rec-revisar" className="font-display text-lg font-semibold text-vino">
            Revisar el recuento
          </h3>
          <p className="mb-3 mt-1 text-sm text-carbon/70">
            Lo que esperaba la web solo lo ves tú. Marca lo que no cuadre para que lo vuelvan a contar, o quítalo si no se llegó a contar.
          </p>
          <Revision key={`${activo.id}-${vuelta}`} id={activo.id} onCambiado={cambiado} />
        </section>
      )}

      <section aria-labelledby="rec-historial">
        <h3 id="rec-historial" className="font-display text-lg font-semibold text-vino">
          Historial
        </h3>
        {!historial && !error && (
          <p className="mt-2 flex items-center gap-2 text-sm text-carbon/60" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando…
          </p>
        )}
        {historial && pasados.length === 0 && <p className="mt-2 text-sm text-carbon/60">Todavía no hay recuentos cerrados.</p>}
        {pasados.length > 0 && (
          <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
            {pasados.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setViendo(r)} className={`flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2.5 text-left text-sm ${focusRing}`}>
                  <span className="w-28 tabular-nums text-carbon/70">{fechaHora(r.empezado_at)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ESTADOS_RECUENTO[r.estado].clase}`}>{ESTADOS_RECUENTO[r.estado].label}</span>
                  <span className="min-w-0 flex-1">
                    {r.origen === 'importacion' ? 'Importado del Excel' : filtroTexto(r)} · {r.lineas} {r.lineas === 1 ? 'ingrediente' : 'ingredientes'}
                  </span>
                  {r.estado === 'confirmado' && (
                    <span className="tabular-nums">
                      Pérdida {formatEuros(r.valor_perdida_centimos ?? 0)}
                      {(r.avisos ?? 0) > 0 && (
                        <span className="ml-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-900">
                          <AlertTriangle size={13} aria-hidden="true" /> {r.avisos}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {viendo && (
        <Modal open title={`Recuento del ${fechaHora(viendo.empezado_at)}`} onClose={() => setViendo(null)} maxWidth="960px">
          <Revision id={viendo.id} onCambiado={cambiado} />
        </Modal>
      )}
    </div>
  );
}
