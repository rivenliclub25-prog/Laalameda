import { useEffect, useId, useState } from 'react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, parseEurosToCents } from '@/plataforma/lib/formato';
import { faltaEfectivo, sugerenciasEfectivo } from '@/areas/operacion/tpv/efectivo';

const sinEuro = (c: number) => formatEuros(c).replace(/\s?€/, '');

/**
 * «¿Con cuánto paga?» al cobrar en efectivo: botones con el importe justo y los billetes habituales, o
 * escribir otro importe, y el cambio al momento. Es una ayuda: no se guarda y, sin tocarlo, se cobra igual.
 */
export function CambioEfectivo({
  total,
  entregado,
  onEntregado,
  disabled = false,
}: {
  total: number;
  /** En céntimos; null = no se ha dicho. */
  entregado: number | null;
  onEntregado: (centimos: number | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [texto, setTexto] = useState(entregado === null ? '' : sinEuro(entregado));

  // Si se elige un botón (o se vacía desde fuera), el campo lo refleja.
  useEffect(() => {
    setTexto((actual) => {
      const valor = parseEurosToCents(actual);
      if (entregado === null) return valor === undefined ? actual : '';
      return valor === entregado ? actual : sinEuro(entregado);
    });
  }, [entregado]);

  const escribir = (v: string) => {
    setTexto(v);
    const c = parseEurosToCents(v);
    onEntregado(typeof c === 'number' && c > 0 ? c : null);
  };

  const falta = faltaEfectivo(total, entregado);
  const sugerencias = sugerenciasEfectivo(total);
  const boton = (activo: boolean) =>
    `min-h-12 min-w-0 rounded-r-sm border-2 px-1 text-base font-bold tabular-nums transition-colors ${focusRing} ${
      activo ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon hover:border-vino'
    }`;

  return (
    <div className="mt-3 min-w-0 rounded-r-md border border-piedra/60 bg-piedra-suave/40 p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-carbon/60">¿Con cuánto paga?</p>
      {/* Se adapta al ancho del panel (no al de la pantalla): en la tarjeta estrecha del pedido, en dos filas. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(3.5rem,1fr))] gap-2">
        <button type="button" aria-pressed={entregado === total} onClick={() => onEntregado(total)} disabled={disabled || total <= 0} className={boton(entregado === total)}>
          Justo
        </button>
        {sugerencias.map((c) => (
          <button key={c} type="button" aria-pressed={entregado === c} onClick={() => onEntregado(c)} disabled={disabled} className={boton(entregado === c)}>
            {formatEuros(c).replace(',00', '')}
          </button>
        ))}
      </div>

      <div className="mt-2 flex items-center gap-2">
        <label htmlFor={id} className="shrink-0 text-sm font-semibold text-carbon/70">
          Otro importe
        </label>
        <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-r-sm border border-carbon/25 bg-white focus-within:border-vino">
          <input
            id={id}
            value={texto}
            onChange={(e) => escribir(e.target.value)}
            inputMode="decimal"
            placeholder="0,00"
            disabled={disabled}
            autoComplete="off"
            className="min-w-0 flex-1 px-3 py-2.5 text-lg font-semibold tabular-nums outline-none"
          />
          <span className="px-3 text-carbon/60" aria-hidden="true">€</span>
        </div>
        {entregado !== null && (
          <button type="button" onClick={() => onEntregado(null)} disabled={disabled} className={`shrink-0 text-sm font-semibold text-carbon/60 hover:text-vino ${focusRing}`}>
            Borrar
          </button>
        )}
      </div>

      <div aria-live="polite" className="mt-3">
        {falta === null ? (
          <p className="text-sm text-carbon/55">Toca lo que te da el cliente y verás el cambio.</p>
        ) : falta > 0 ? (
          <p className="flex items-baseline justify-between rounded-r-sm bg-[#fbefd5] px-3 py-2 text-[#7a4e00]">
            <span className="text-base font-semibold">Faltan</span>
            <span className="text-2xl font-bold tabular-nums">{formatEuros(falta)}</span>
          </p>
        ) : (
          <p className="flex items-baseline justify-between rounded-r-sm bg-[#e6f0e8] px-3 py-2 text-[#1f4a2b]">
            <span className="text-base font-semibold">{falta === 0 ? 'Justo: sin cambio' : 'Cambio'}</span>
            {falta < 0 && <span className="font-display text-3xl font-bold tabular-nums">{formatEuros(-falta)}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
