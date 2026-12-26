import { useMemo } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { CANTIDAD_VACIA, lineaEntradaVacia, textoCantidad, type LineaEntradaEscrita } from '@/areas/gestion/inventario/logica';
import { CantidadFormato } from '@/areas/gestion/inventario/components/CantidadFormato';
import type { LineaEntradaResultado, StockIngrediente } from '@/areas/gestion/inventario/types';

const inputClass = `h-11 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-base outline-none focus:border-vino ${focusRing}`;
const precio = (n: number) => formatEuros(Math.round(n * 100));

/**
 * Las líneas de una entrada con factura (INV5a): ingrediente, cantidad y, si se quiere, su importe en la factura (con o sin IVA)
 * y si actualiza el precio. Lo usan «Llegó mercancía» (Inventario) y el formulario de la factura (Gastos, INV5b).
 */
export function LineasEntrada({
  stock,
  lineas,
  onChange,
  disabled = false,
}: {
  stock: StockIngrediente[];
  lineas: LineaEntradaEscrita[];
  onChange: (lineas: LineaEntradaEscrita[]) => void;
  disabled?: boolean;
}) {
  const porId = useMemo(() => new Map(stock.map((i) => [i.id, i])), [stock]);
  const porCategoria = useMemo(() => {
    const m = new Map<string, StockIngrediente[]>();
    for (const i of stock) m.set(i.categoria ?? 'Sin categoría', [...(m.get(i.categoria ?? 'Sin categoría') ?? []), i]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [stock]);
  const cambiar = (key: number, cambios: Partial<LineaEntradaEscrita>) => onChange(lineas.map((l) => (l.key === key ? { ...l, ...cambios } : l)));

  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {lineas.map((l) => {
          const ing = l.insumoId !== null ? porId.get(l.insumoId) : undefined;
          return (
            <li key={l.key} className="rounded-r-md border border-carbon/10 bg-white p-3">
              <div className="flex items-end gap-2">
                <label className="min-w-0 flex-1 text-xs font-semibold text-carbon/75">
                  Ingrediente
                  <select
                    value={l.insumoId ?? ''}
                    onChange={(e) => cambiar(l.key, { insumoId: e.target.value ? Number(e.target.value) : null, cantidad: CANTIDAD_VACIA })}
                    className={`${inputClass} mt-1 block`}
                  >
                    <option value="">— Elegir —</option>
                    {porCategoria.map(([cat, lista]) => (
                      <optgroup key={cat} label={cat}>
                        {lista.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.nombre}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {lineas.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange(lineas.filter((x) => x.key !== l.key));
                    }}
                    aria-label={`Quitar ${ing?.nombre ?? 'línea'}`}
                    className={`flex h-11 w-11 items-center justify-center rounded-full border border-carbon/15 text-carbon/60 hover:border-vino hover:text-vino ${focusRing}`}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
              {ing && (
                <>
                  <div className="mt-3">
                    <CantidadFormato ingrediente={ing} valor={l.cantidad} onChange={(c) => cambiar(l.key, { cantidad: c })} disabled={disabled} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2">
                    <label className="w-40 text-xs font-semibold text-carbon/75">
                      Importe en la factura (opcional)
                      <input
                        value={l.importe}
                        onChange={(e) => cambiar(l.key, { importe: e.target.value })}
                        inputMode="decimal"
                        placeholder="39,60 €"
                        className={`${inputClass} mt-1 block text-right tabular-nums`}
                      />
                    </label>
                    {l.importe.trim() && (
                      <div className="space-y-1 pb-1 text-sm">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={l.conIva} onChange={(e) => cambiar(l.key, { conIva: e.target.checked })} className="h-4 w-4 accent-vino" />
                          El importe lleva IVA (ticket del súper)
                        </label>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={l.actualizar} onChange={(e) => cambiar(l.key, { actualizar: e.target.checked })} className="h-4 w-4 accent-vino" />
                          Actualizar el precio del ingrediente
                        </label>
                      </div>
                    )}
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={() => {
          onChange([...lineas, lineaEntradaVacia()]);
        }}
        className={`btn-outline-vino inline-flex items-center gap-1.5 ${focusRing}`}
      >
        <Plus size={16} aria-hidden="true" /> Otro ingrediente
      </button>
    </div>
  );
}

/** Lo que suma cada línea y el precio que cambia: «Coca-Cola: +3 × Caja 24 latas · precio 12,00 € → 13,20 € la caja». */
export function ResumenEntrada({ lineas }: { lineas: LineaEntradaResultado[] }) {
  return (
    <ul className="mt-1 space-y-0.5">
      {lineas.map((l) => (
        <li key={l.insumo_id}>
          <strong>{l.nombre}</strong>: +{textoCantidad(l.cantidad_base, { cantidad_formato: l.cantidad_formato, unidad_base: l.unidad, formato: l.formato })}
          {l.precio_nuevo !== null && (
            <>
              {' '}
              · precio {precio(l.precio_anterior)} → <strong>{precio(l.precio_nuevo)}</strong> {l.formato?.trim() ? `por ${l.formato.trim()}` : 'por envase'}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
