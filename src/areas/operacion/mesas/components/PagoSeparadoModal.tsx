import { useRef, useState } from 'react';
import { Check, Loader2, Minus, Plus } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import {
  CambioEfectivo,
  METODOS,
  efectivoInsuficiente,
  newRequestId,
  type LineaCuenta,
  type Metodo,
  type VentaResultado,
} from '@/areas/operacion/tpv';
import { formatEuros } from '@/plataforma/lib/formato';

// TPV, Mesas (ARQUITECTURA.md, A4c; antes dentro de MesasPanel.tsx).

// ---------------------------------------------------------------------
// Cobrar por separado: lo que paga una persona
// ---------------------------------------------------------------------

export function PagoSeparadoModal({
  lineas,
  mesaNombre,
  titulo,
  preseleccionar = false,
  onClose,
  onPaid,
  onError,
  cobrar,
}: {
  lineas: LineaCuenta[];
  mesaNombre: string;
  /** Título propio (cobrar un plazo de evento). */
  titulo?: string;
  /** Empieza con todo marcado (cobrar un plazo: solo falta elegir cómo paga). */
  preseleccionar?: boolean;
  onClose: () => void;
  /** entregado: en efectivo, lo que dio el cliente (para el cambio). */
  onPaid: (venta: VentaResultado, clientTotal: number, entregado: number | null) => void;
  onError: () => Promise<void> | void;
  cobrar: (items: { item_id: string; cantidad: number }[], metodo: Metodo, requestId: string) => Promise<{ data: VentaResultado | null; error: string | null }>;
}) {
  /** Unidades elegidas de cada línea (0 = no la paga esta persona). */
  const [elegidas, setElegidas] = useState<Record<string, number>>(() =>
    preseleccionar ? Object.fromEntries(lineas.map((l) => [l.id, l.cantidad])) : {}
  );
  const [metodo, setMetodo] = useState<Metodo | null>(null);
  const [entregado, setEntregado] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Un mismo id para los reintentos de este pago: si llega dos veces, se cobra una.
  const [requestId] = useState(newRequestId);
  const busyRef = useRef(false);

  const cant = (l: LineaCuenta) => Math.min(elegidas[l.id] ?? 0, l.cantidad);
  const set = (l: LineaCuenta, n: number) => setElegidas((e) => ({ ...e, [l.id]: Math.max(0, Math.min(l.cantidad, n)) }));
  const items = lineas.filter((l) => cant(l) > 0).map((l) => ({ item_id: l.id, cantidad: cant(l) }));
  const importe = lineas.reduce((sum, l) => sum + l.precio_unitario_centimos * cant(l), 0);
  const todas = lineas.length > 0 && lineas.every((l) => cant(l) === l.cantidad);

  const pagar = async () => {
    if (!metodo || items.length === 0 || busyRef.current) return;
    if (metodo === 'efectivo' && efectivoInsuficiente(importe, entregado)) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const { data, error: err } = await cobrar(items, metodo, requestId);
    busyRef.current = false;
    setBusy(false);
    if (!data) {
      setError(err);
      await onError();
      return;
    }
    onPaid(data, importe, metodo === 'efectivo' ? entregado : null);
  };

  return (
    <Modal open title={titulo ?? `Cobrar por separado · ${mesaNombre}`} onClose={onClose} busy={busy} maxWidth="560px">
      <p className="text-sm text-carbon/70">
        {preseleccionar ? 'Elige cómo paga. Lo demás se queda en la cuenta.' : 'Marca lo que paga esta persona. El resto se queda en la cuenta.'}
      </p>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => setElegidas(todas ? {} : Object.fromEntries(lineas.map((l) => [l.id, l.cantidad])))}
          className={`text-sm font-semibold text-vino underline-offset-2 hover:underline ${focusRing}`}
        >
          {todas ? 'Quitar todo' : 'Marcar todo'}
        </button>
      </div>
      <ul className="mt-1 divide-y divide-carbon/10 rounded-r-md border border-carbon/10">
        {lineas.map((l) => {
          const n = cant(l);
          return (
            <li key={l.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 ${n > 0 ? 'bg-vino/5' : ''}`}>
              <button
                type="button"
                disabled={busy}
                onClick={() => set(l, n > 0 ? 0 : l.cantidad)}
                aria-pressed={n > 0}
                className={`flex min-w-[160px] flex-1 items-center gap-3 text-left ${focusRing}`}
              >
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-r-sm border-2 ${n > 0 ? 'border-vino bg-vino text-white' : 'border-carbon/30 bg-white'}`}>
                  {n > 0 && <Check size={16} aria-hidden="true" />}
                </span>
                <span>
                  <span className="block text-sm font-semibold text-carbon">
                    {l.cantidad} × {l.nombre}
                  </span>
                  <span className="block text-xs text-carbon/60">{formatEuros(l.precio_unitario_centimos)} c/u</span>
                </span>
              </button>
              {l.cantidad > 1 && (
                <div className="flex items-center gap-1.5" role="group" aria-label={`Unidades de ${l.nombre} que paga`}>
                  <button type="button" disabled={busy || n === 0} onClick={() => set(l, n - 1)} aria-label={`Una ${l.nombre} menos`} className={`flex h-10 w-10 items-center justify-center rounded-full border border-carbon/25 disabled:opacity-40 ${focusRing}`}>
                    <Minus size={16} />
                  </button>
                  <span className="w-12 text-center text-sm font-bold tabular-nums">
                    {n}/{l.cantidad}
                  </span>
                  <button type="button" disabled={busy || n === l.cantidad} onClick={() => set(l, n + 1)} aria-label={`Una ${l.nombre} más`} className={`flex h-10 w-10 items-center justify-center rounded-full border border-carbon/25 disabled:opacity-40 ${focusRing}`}>
                    <Plus size={16} />
                  </button>
                </div>
              )}
              <span className="w-16 text-right text-sm font-semibold tabular-nums">{formatEuros(l.precio_unitario_centimos * n)}</span>
            </li>
          );
        })}
      </ul>

      <h3 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wider text-carbon/60">Cómo paga</h3>
      <div className="grid grid-cols-3 gap-2">
        {(Object.keys(METODOS) as Metodo[]).map((m) => (
          <button key={m} type="button" aria-pressed={metodo === m} onClick={() => { setMetodo(m); if (m !== 'efectivo') setEntregado(null); }} disabled={busy} className={`min-h-12 rounded-r-sm border text-sm font-semibold transition-colors ${focusRing} ${metodo === m ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/75 hover:border-vino'}`}>
            {METODOS[m]}
          </button>
        ))}
      </div>

      {metodo === 'efectivo' && importe > 0 && <CambioEfectivo total={importe} entregado={entregado} onEntregado={setEntregado} disabled={busy} />}

      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      <button
        type="button"
        onClick={pagar}
        disabled={busy || !metodo || items.length === 0 || (metodo === 'efectivo' && efectivoInsuficiente(importe, entregado))}
        aria-busy={busy}
        className={`btn-vino mt-4 min-h-14 w-full text-lg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:bg-vino ${focusRing}`}
      >
        {busy ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : null}
        {items.length === 0
          ? 'Marca lo que paga'
          : !metodo
            ? 'Elige cómo paga'
            : metodo === 'efectivo' && efectivoInsuficiente(importe, entregado)
              ? `Faltan ${formatEuros(importe - (entregado ?? 0))}`
              : `Cobrar ${formatEuros(importe)}`}
      </button>
    </Modal>
  );
}
