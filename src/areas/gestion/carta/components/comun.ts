import { focusRing } from '@/plataforma/ui/FormControls';
import { type CategoryRow, type ProductRow, type SectionRow } from '@/nucleo/catalogo';
import { type Ajustes } from '@/areas/gestion/rentabilidad';

// Piezas comunes de la pestaña Carta (ARQUITECTURA.md, A4a; antes dentro de admin/CartaSection.tsx).

/** Coste de cada producto (Rentabilidad) y ajustes, para el punto de color y el margen en directo. */
export interface InfoCostes {
  costes: Map<number, number | null>;
  ajustes: Ajustes;
}

export const byOrder = <T extends { orden: number; id: string | number }>(a: T, b: T) =>
  a.orden - b.orden || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });

export const iconButton = `flex h-9 w-9 items-center justify-center rounded-r-sm border border-carbon/15 bg-white text-carbon/70 transition-colors hover:border-vino hover:text-vino disabled:cursor-not-allowed disabled:opacity-30 ${focusRing}`;

export type Result = { kind: 'success' | 'error'; text: string } | null;

export type ProductEditorState = { mode: 'create'; categoria_id: string; seccion_id: string | null } | { mode: 'edit'; row: ProductRow };

export type SectionEditorState = { mode: 'create'; categoria_id: string } | { mode: 'edit'; row: SectionRow };

export type CategoryEditorState = { mode: 'create' } | { mode: 'edit'; row: CategoryRow };

export const selectClass =
  'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 font-primary text-base text-carbon outline-none focus:border-vino focus:ring-1 focus:ring-vino/30 sm:text-sm';
