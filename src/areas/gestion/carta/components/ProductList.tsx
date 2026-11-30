import { ArrowDown, ArrowUp, Pencil, Star } from 'lucide-react';
import { Switch } from '@/plataforma/ui/FormControls';
import { type ProductRow } from '@/nucleo/catalogo';
import { type InfoCostes, iconButton } from '@/areas/gestion/carta/components/comun';
import { PriceInput } from '@/areas/gestion/carta/components/PriceInput';

// Pestaña Carta (ARQUITECTURA.md, A4a; antes dentro de admin/CartaSection.tsx).

export function ProductList({
  rows,
  busyKey,
  onPatch,
  onMove,
  onEdit,
  info,
}: {
  rows: ProductRow[];
  busyKey: string | null;
  onPatch: (row: ProductRow, changes: Partial<ProductRow>, label: string) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onEdit: (row: ProductRow) => void;
  info: InfoCostes;
}) {
  if (rows.length === 0) return <p className="px-4 py-3 text-xs text-carbon/45 sm:px-5">Sin productos.</p>;
  return (
    <ul className="divide-y divide-carbon/10">
      {rows.map((row, i) => (
        <li key={row.id} className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:px-5 ${row.activo ? '' : 'bg-carbon/[0.03]'}`}>
          <div className="min-w-[180px] flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-carbon/10 px-2 py-0.5 text-[0.68rem] font-bold tabular-nums text-carbon/70" title="Código del producto">
                #{row.id}
              </span>
              <span className={`font-semibold ${row.activo ? 'text-carbon' : 'text-carbon/50 line-through'}`}>{row.nombre}</span>
              {!row.activo && <span className="pend-badge">NO SALE</span>}
              {!row.disponible && <span className="pend-badge">AGOTADO</span>}
            </div>
            {row.descripcion && <p className="mt-0.5 text-xs text-carbon/60">{row.descripcion}</p>}
          </div>

          <PriceInput
            row={row}
            disabled={busyKey === `p-${row.id}`}
            onSave={(cents) => onPatch(row, { precio_centimos: cents }, 'precio guardado')}
            coste={info.costes.has(row.id) ? (info.costes.get(row.id) ?? null) : undefined}
            ajustes={info.ajustes}
          />

          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-carbon/70">
            <label className="flex items-center gap-1.5">
              <Switch checked={row.activo} onChange={(v) => onPatch(row, { activo: v }, v ? 'sale en la carta' : 'ya no sale en la carta')} label={`${row.nombre}: sale en la carta`} />
              <span className="hidden sm:inline">En carta</span>
            </label>
            <label className="flex items-center gap-1.5">
              <Switch checked={row.disponible} onChange={(v) => onPatch(row, { disponible: v }, v ? 'disponible' : 'marcado como agotado')} label={`${row.nombre}: disponible hoy`} />
              <span className="hidden sm:inline">Disponible</span>
            </label>
            <button
              type="button"
              onClick={() => onPatch(row, { recomendado: !row.recomendado }, row.recomendado ? 'ya no es recomendado' : 'recomendado')}
              aria-pressed={row.recomendado}
              aria-label={`${row.nombre}: recomendado`}
              className={`${iconButton} ${row.recomendado ? 'border-piedra bg-piedra/15 text-piedra' : ''}`}
            >
              <Star size={16} fill={row.recomendado ? 'currentColor' : 'none'} />
            </button>
            <button type="button" className={iconButton} disabled={i === 0} onClick={() => onMove(i, -1)} aria-label={`Subir ${row.nombre}`}>
              <ArrowUp size={16} />
            </button>
            <button type="button" className={iconButton} disabled={i === rows.length - 1} onClick={() => onMove(i, 1)} aria-label={`Bajar ${row.nombre}`}>
              <ArrowDown size={16} />
            </button>
            <button type="button" className={iconButton} onClick={() => onEdit(row)} aria-label={`Editar ${row.nombre}`}>
              <Pencil size={15} />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
