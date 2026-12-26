import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { formatBase, textoCantidad, textoDias } from '@/areas/gestion/inventario/logica';
import { ESTADOS_STOCK, type StockIngrediente } from '@/areas/gestion/inventario/types';

/**
 * Lista de stock (INVENTARIO.md §9): ingrediente, cantidad en formato, estado con los días que quedan (INV6) y, solo para el admin, el valor.
 * Agrupada por ubicación (como se recorre el bar al contar). onAbrir: la ficha (solo admin).
 */
export function ListaStock({ stock, onAbrir }: { stock: StockIngrediente[]; onAbrir?: (i: StockIngrediente) => void }) {
  const [buscar, setBuscar] = useState('');
  const conEuros = stock.some((i) => i.valor_centimos !== null);

  const grupos = useMemo(() => {
    const q = buscar.trim().toLocaleLowerCase('es');
    const m = new Map<string, StockIngrediente[]>();
    for (const i of stock) {
      if (q && !`${i.nombre} ${i.categoria ?? ''} ${i.proveedor ?? ''}`.toLocaleLowerCase('es').includes(q)) continue;
      const u = i.ubicacion ?? 'Sin ubicación';
      m.set(u, [...(m.get(u) ?? []), i]);
    }
    return [...m.entries()];
  }, [stock, buscar]);

  const valorTotal = stock.reduce((s, i) => s + (i.valor_centimos ?? 0), 0);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="relative block w-full max-w-xs">
          <span className="sr-only">Buscar ingrediente</span>
          <Search size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-carbon/45" aria-hidden="true" />
          <input
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder="Buscar ingrediente"
            className={`h-10 w-full rounded-r-sm border border-carbon/25 bg-white pl-8 pr-2.5 text-sm outline-none focus:border-vino ${focusRing}`}
          />
        </label>
        {conEuros && (
          <p className="text-sm text-carbon/70">
            Valor del stock: <strong className="tabular-nums text-carbon">{formatEuros(valorTotal)}</strong>
            <span className="text-xs text-carbon/55"> (a precio de compra sin IVA)</span>
          </p>
        )}
      </div>

      {grupos.length === 0 ? (
        <p className="mt-4 text-sm text-carbon/60">{stock.length === 0 ? 'Todavía no hay ingredientes con «Controlar stock» encendido.' : 'Ningún ingrediente coincide.'}</p>
      ) : (
        grupos.map(([ubicacion, lista]) => (
          <section key={ubicacion} className="mt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-carbon/60">{ubicacion}</h3>
            <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
              {lista.map((i) => {
                const est = ESTADOS_STOCK[i.estado];
                const contenido = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-carbon">{i.nombre}</span>
                      <span className="block text-xs text-carbon/55">{[i.categoria, i.proveedor].filter(Boolean).join(' · ') || '—'}</span>
                    </span>
                    <span className="text-right">
                      <span className={`block font-semibold tabular-nums ${i.stock < 0 ? 'text-red-700' : 'text-carbon'}`}>{textoCantidad(i.stock, i)}</span>
                      {Math.abs(i.stock) >= i.cantidad_formato && i.cantidad_formato > 1 && (
                        <span className="block text-xs tabular-nums text-carbon/55">{formatBase(i.stock, i.unidad_base)}</span>
                      )}
                    </span>
                    <span className="w-24 shrink-0 text-right">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${est.clase}`}>{est.label}</span>
                      {i.contado && <span className="block text-[11px] tabular-nums text-carbon/55">{textoDias(i)}</span>}
                    </span>
                    {conEuros && <span className="w-20 shrink-0 text-right text-sm tabular-nums text-carbon/75">{formatEuros(i.valor_centimos ?? 0)}</span>}
                  </>
                );
                return (
                  <li key={i.id}>
                    {onAbrir ? (
                      <button type="button" onClick={() => onAbrir(i)} className={`flex w-full flex-wrap items-center gap-3 px-3 py-2.5 text-left hover:bg-piedra-suave/40 ${focusRing}`}>
                        {contenido}
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">{contenido}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {stock.some((i) => i.estado === 'negativo') && (
        <p className="mt-4 text-sm text-red-800">En rojo: probablemente falta una entrada o la receta está mal (INV-D29). La venta nunca se bloquea.</p>
      )}
      {stock.some((i) => i.estado === 'bajo') && (
        <p className="mt-2 text-sm text-amber-900">«Bajo»: al ritmo de venta de las últimas 2 semanas no llega a 5 días.</p>
      )}
      {stock.some((i) => !i.contado) && (
        <p className="mt-2 text-xs text-carbon/55">«Sin contar»: todavía no tiene recuento. La cantidad sale de las entradas y las bajas registradas.</p>
      )}
    </div>
  );
}
