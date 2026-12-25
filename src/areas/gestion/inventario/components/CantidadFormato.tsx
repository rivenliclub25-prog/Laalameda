import { useId } from 'react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { aBase, aBaseConCero, formatBase, usaFormato, type CantidadEscrita } from '@/areas/gestion/inventario/logica';
import type { UnidadBase } from '@/areas/gestion/inventario/types';

const inputClass = `h-11 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-right text-base tabular-nums outline-none focus:border-vino ${focusRing}`;

/**
 * Cantidad «en formato y sueltos» (INV-D16, INV-D24): «3 cajas + 5 latas», barril a ½ (0,5), botella a ¾.
 * Enseña al momento cuánto es en unidad base. Si el ingrediente no tiene formato (o es de 1), solo pide sueltos.
 */
export function CantidadFormato({
  ingrediente,
  valor,
  onChange,
  disabled = false,
  permitirCero = false,
}: {
  ingrediente: { cantidad_formato: number; unidad_base: UnidadBase; formato: string | null };
  valor: CantidadEscrita;
  onChange: (v: CantidadEscrita) => void;
  disabled?: boolean;
  /** En un recuento, 0 («no queda nada») es una respuesta válida. */
  permitirCero?: boolean;
}) {
  const id = useId();
  const conFormato = usaFormato(ingrediente.cantidad_formato);
  const total = (permitirCero ? aBaseConCero : aBase)(valor, ingrediente.cantidad_formato);
  const escrito = valor.envases.trim() !== '' || valor.sueltos.trim() !== '';

  return (
    <div>
      <div className="flex items-end gap-2">
        {conFormato && (
          <>
            <label htmlFor={`${id}-e`} className="min-w-0 flex-1 text-xs font-semibold text-carbon/75">
              {ingrediente.formato?.trim() || 'Envases'}
              <input
                id={`${id}-e`}
                value={valor.envases}
                disabled={disabled}
                onChange={(e) => onChange({ ...valor, envases: e.target.value })}
                inputMode="decimal"
                placeholder="0"
                className={`${inputClass} mt-1 block`}
              />
            </label>
            <span className="pb-3 text-lg font-semibold text-carbon/50" aria-hidden="true">
              +
            </span>
          </>
        )}
        <label htmlFor={`${id}-s`} className="min-w-0 flex-1 text-xs font-semibold text-carbon/75">
          {conFormato ? `Sueltos (${ingrediente.unidad_base})` : `Cantidad (${ingrediente.unidad_base})`}
          <input
            id={`${id}-s`}
            value={valor.sueltos}
            disabled={disabled}
            onChange={(e) => onChange({ ...valor, sueltos: e.target.value })}
            inputMode="decimal"
            placeholder="0"
            className={`${inputClass} mt-1 block`}
          />
        </label>
      </div>
      <p className="mt-1.5 text-sm text-carbon/70" aria-live="polite">
        {total !== null ? (
          <>
            = <strong className="tabular-nums text-carbon">{formatBase(total, ingrediente.unidad_base)}</strong>
            {conFormato && ` (cada ${ingrediente.formato?.trim() || 'envase'} = ${formatBase(ingrediente.cantidad_formato, ingrediente.unidad_base)})`}
          </>
        ) : escrito ? (
          <span className="text-red-700">{permitirCero ? 'Escribe un número (0 si no queda nada; con coma para los decimales: 0,5).' : 'Escribe un número mayor que 0 (con coma para los decimales: 0,5).'}</span>
        ) : conFormato ? (
          'Los envases admiten cuartos: 0,25 · 0,5 · 0,75.'
        ) : null}
      </p>
    </div>
  );
}
