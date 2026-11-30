import { EtiquetaBadge } from '@/areas/gestion/rentabilidad';
import {
  ETIQUETAS,
  calcularMargen,
  formatEur,
  formatPct,
  type Ajustes,
} from '@/areas/gestion/rentabilidad';

// Pestaña Carta (ARQUITECTURA.md, A4a; antes dentro de admin/CartaSection.tsx).

/** Margen del producto (% de ganancia y etiqueta) con un precio en céntimos. Se recalcula al escribir. */
export function MargenPrecio({ precio, coste, ajustes }: { precio: number | null; coste: number | null; ajustes: Ajustes }) {
  const c = calcularMargen(precio, coste, ajustes);
  const titulo =
    coste === null
      ? 'Sin receta: añádela al editar el producto para ver su margen'
      : c.margen !== null
        ? `Margen ${formatPct(c.margen)} · coste ${formatEur(coste)} · ganancia ${formatEur(c.ganancia ?? 0)} · ${ETIQUETAS[c.etiqueta].texto}`
        : ETIQUETAS[c.etiqueta].texto;
  return (
    <span title={titulo} className="inline-flex">
      <EtiquetaBadge etiqueta={c.etiqueta} margen={c.margen} />
      <span className="sr-only">{titulo}</span>
    </span>
  );
}

/** «Coste · Margen · Ganancia · Etiqueta» bajo el precio, en directo mientras se escribe. */
export function MargenBajoPrecio({ precio, coste, ajustes }: { precio: number | null; coste: number | null; ajustes: Ajustes }) {
  if (coste === null) return <p className="-mt-2 text-xs text-carbon/55">Margen: añade la receta (abajo) para verlo.</p>;
  const c = calcularMargen(precio, coste, ajustes);
  return (
    <p className="-mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-carbon/70" aria-live="polite">
      <span>Coste {formatEur(coste)}</span>
      {c.margen !== null && c.ganancia !== null && (
        <>
          <span aria-hidden="true">·</span>
          <span>
            Margen <strong>{formatPct(c.margen)}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>Ganancia {formatEur(c.ganancia)}</span>
        </>
      )}
      <EtiquetaBadge etiqueta={c.etiqueta} />
    </p>
  );
}
