import { useEffect, useState, type KeyboardEvent } from 'react';
import { parseEurosToCents } from '@/plataforma/lib/formato';
import { formatMenuPrice, centsToInput, type ProductRow } from '@/nucleo/catalogo';
import { type Ajustes } from '@/areas/gestion/rentabilidad';
import { MargenPrecio } from '@/areas/gestion/carta/components/Margen';

// Pestaña Carta (ARQUITECTURA.md, A4a; antes dentro de admin/CartaSection.tsx).

/** Precio editable en la propia fila: se guarda al salir del campo o con Intro. */
export function PriceInput({
  row,
  disabled,
  onSave,
  coste,
  ajustes,
}: {
  row: ProductRow;
  disabled: boolean;
  onSave: (cents: number | null) => void;
  /** Coste del producto (Rentabilidad); undefined = no se sabe y no se muestra el margen. */
  coste?: number | null;
  ajustes: Ajustes;
}) {
  const [value, setValue] = useState(centsToInput(row.precio_centimos));
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setValue(centsToInput(row.precio_centimos));
    setInvalid(false);
  }, [row.precio_centimos]);

  const commit = () => {
    const cents = parseEurosToCents(value);
    if (cents === undefined) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (cents !== row.precio_centimos) onSave(cents);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
    if (e.key === 'Escape') {
      setValue(centsToInput(row.precio_centimos));
      setInvalid(false);
    }
  };

  return (
    <div className="flex items-center gap-1">
      <label className="sr-only" htmlFor={`precio-${row.id}`}>
        Precio de {row.nombre} en euros
      </label>
      <input
        id={`precio-${row.id}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={onKey}
        inputMode="decimal"
        placeholder="—"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        title={invalid ? 'Escribe un precio como 2,50' : row.precio_centimos !== null ? formatMenuPrice(row.precio_centimos) : 'Sin precio'}
        className={`w-20 rounded-r-sm border bg-white px-2 py-1.5 text-right text-base font-semibold tabular-nums outline-none focus:border-vino focus:ring-1 focus:ring-vino/30 sm:text-sm ${
          invalid ? 'border-vino' : 'border-carbon/25'
        }`}
      />
      <span className="text-sm text-carbon/60" aria-hidden="true">
        €
      </span>
      {coste !== undefined && (
        <span className="ml-1.5">
          {/* Mientras se escribe, el margen va con el precio nuevo; si no es válido, con el guardado. */}
          <MargenPrecio precio={parseEurosToCents(value) ?? row.precio_centimos} coste={coste} ajustes={ajustes} />
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Editores (ventanas)
// ---------------------------------------------------------------------
