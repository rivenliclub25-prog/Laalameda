import { useCallback, useEffect, useState } from 'react';
import { Loader2, Undo2 } from 'lucide-react';
import { Modal } from '@/plataforma/ui/Modal';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { anularMovimiento, fetchFicha } from '@/areas/gestion/inventario/api';
import { fechaHora, formatBase, textoCantidad } from '@/areas/gestion/inventario/logica';
import { ESTADOS_STOCK, TIPOS_MOVIMIENTO, etiquetaMotivo, type FichaIngrediente as Ficha, type Movimiento } from '@/areas/gestion/inventario/types';

/**
 * Ficha de un ingrediente (INVENTARIO.md §9): su stock y todos sus movimientos, con origen, hora y quién.
 * También sus recuentos confirmados (INV3). El admin puede anular una baja o una entrada sin factura (INV-D19): se crea el movimiento contrario.
 */
export function FichaIngrediente({ insumoId, nombre, onClose, onCambiado }: { insumoId: number; nombre: string; onClose: () => void; onCambiado: () => void }) {
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [anulando, setAnulando] = useState<Movimiento | null>(null);
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchFicha(insumoId);
    setFicha(data);
    setError(err);
  }, [insumoId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const anular = async () => {
    if (!anulando) return;
    if (!motivo.trim()) return setError('Escribe por qué se anula.');
    setGuardando(true);
    const { error: err } = await anularMovimiento(anulando.id, motivo.trim());
    setGuardando(false);
    if (err) return setError(err);
    setAnulando(null);
    setMotivo('');
    setError(null);
    await cargar();
    onCambiado();
  };

  const ing = ficha?.ingrediente ?? null;

  return (
    <Modal open title={nombre} onClose={onClose} busy={guardando} maxWidth="680px">
      {!ficha && !error && (
        <p className="flex items-center gap-2 text-sm text-carbon/60" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando…
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {ing && (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-r-md border border-piedra/60 bg-piedra-suave/40 px-4 py-3">
          <span className={`font-display text-2xl font-bold tabular-nums ${ing.stock < 0 ? 'text-red-700' : ''}`}>{textoCantidad(ing.stock, ing)}</span>
          {ing.cantidad_formato > 1 && <span className="text-sm tabular-nums text-carbon/60">{formatBase(ing.stock, ing.unidad_base)}</span>}
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ESTADOS_STOCK[ing.estado].clase}`}>{ESTADOS_STOCK[ing.estado].label}</span>
          {ing.valor_centimos !== null && <span className="text-sm text-carbon/70">Valor: {formatEuros(ing.valor_centimos)}</span>}
        </div>
      )}
      {ficha && !ing && <Notice kind="info">Este ingrediente tiene «Controlar stock» apagado: no deja movimientos nuevos.</Notice>}

      {ficha && ing && ficha.recuentos.length > 0 && (
        <div className="mt-3 text-sm text-carbon/75">
          <span className="font-semibold text-carbon">Recuentos confirmados:</span>{' '}
          {ficha.recuentos.slice(0, 5).map((r, n) => (
            <span key={r.recuento_id}>
              {n > 0 && ' · '}
              {fechaHora(r.empezado_at)} = {r.contado_texto ?? textoCantidad(r.contado, ing)}
              {r.esperado !== null && r.esperado !== r.contado && (
                <span className="text-xs text-carbon/55"> (esperaba {textoCantidad(r.esperado, ing)})</span>
              )}
            </span>
          ))}
          <p className="mt-0.5 text-xs text-carbon/55">El stock parte del último recuento: lo de antes ya no cuenta para el stock de hoy.</p>
        </div>
      )}
      {ficha && (
        <ul className="mt-4 divide-y divide-carbon/10">
          {ficha.movimientos.length === 0 && <li className="py-3 text-sm text-carbon/60">Sin movimientos todavía.</li>}
          {ficha.movimientos.map((m) => {
            const unidad = ing?.unidad_base ?? 'ud';
            const motivoTexto = etiquetaMotivo(m.tipo, m.motivo);
            return (
              <li key={m.id} className={`py-2.5 ${m.anulado ? 'opacity-60' : ''}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold text-carbon">
                    {TIPOS_MOVIMIENTO[m.tipo]}
                    {motivoTexto && <span className="font-normal text-carbon/70"> · {motivoTexto}</span>}
                    {m.anulado && <span className="ml-2 rounded-full bg-carbon/10 px-2 py-0.5 text-xs font-semibold text-carbon/70">Anulado</span>}
                  </span>
                  <span className={`font-semibold tabular-nums ${m.cantidad < 0 ? 'text-red-700' : 'text-emerald-800'}`}>
                    {m.cantidad > 0 ? '+' : '−'}
                    {formatBase(Math.abs(m.cantidad), unidad)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-carbon/60">
                  {fechaHora(m.efecto_at)}
                  {m.creado_at.slice(0, 16) !== m.efecto_at.slice(0, 16) && ` (apuntado el ${fechaHora(m.creado_at)})`}
                  {m.actor_nombre && ` · ${m.actor_nombre}`}
                  {m.cantidad_texto && ` · ${m.cantidad_texto}`}
                </p>
                {m.nota && <p className="mt-0.5 text-sm text-carbon/75">{m.nota}</p>}
                {m.anulable && anulando?.id !== m.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setAnulando(m);
                      setMotivo('');
                      setError(null);
                    }}
                    className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold text-vino hover:underline ${focusRing}`}
                  >
                    <Undo2 size={14} aria-hidden="true" /> {m.entrada_id ? 'Anular la entrada (todas sus líneas)' : 'Anular'}
                  </button>
                )}
                {anulando?.id === m.id && (
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="min-w-[220px] flex-1 text-xs font-semibold text-carbon/75">
                      Por qué se anula
                      <input
                        value={motivo}
                        maxLength={200}
                        onChange={(e) => setMotivo(e.target.value)}
                        className={`mt-1 block h-10 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-sm outline-none focus:border-vino ${focusRing}`}
                      />
                    </label>
                    <button type="button" disabled={guardando} onClick={anular} className={`btn-vino inline-flex min-h-10 items-center gap-2 px-4 text-sm ${focusRing}`}>
                      {guardando && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Anular
                    </button>
                    <button type="button" disabled={guardando} onClick={() => setAnulando(null)} className={`btn-outline-vino min-h-10 px-4 text-sm ${focusRing}`}>
                      Cancelar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-xs text-carbon/55">Nada se borra: anular crea el movimiento contrario, con la misma hora.</p>
    </Modal>
  );
}
