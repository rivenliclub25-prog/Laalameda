import type { PostgrestError } from '@supabase/supabase-js';
import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';
import type { UnidadBase } from '@/nucleo/catalogo/costes';

// Recetas de los productos: qué ingredientes llevan y cuánto cuestan (ARQUITECTURA.md, A2;
// antes en lib/rentabilidad.ts). Las usan Rentabilidad y, más adelante, Inventario.

function mensaje(error: PostgrestError): string {
  return translateTicketError(error);
}

export interface LineaReceta {
  insumo_id: number;
  cantidad: number;
  merma_pct: number;
  nota: string | null;
}

export interface LineaRecetaConInsumo extends LineaReceta {
  insumos: { nombre: string; unidad_base: UnidadBase; coste_unitario: number; activo: boolean } | null;
}

/** Coste de una receta: Σ cantidad × coste por unidad / (1 − merma). null si no tiene líneas. */
export function costeReceta(lineas: { cantidad: number; merma_pct: number; coste_unitario: number }[]): number | null {
  if (lineas.length === 0) return null;
  return lineas.reduce((s, l) => s + (l.cantidad * l.coste_unitario) / (1 - l.merma_pct / 100), 0);
}

export async function fetchReceta(productId: number): Promise<{ lineas: LineaRecetaConInsumo[]; error: string | null }> {
  const { data, error } = await supabase
    .from('recetas')
    .select('insumo_id, cantidad, merma_pct, nota, insumos(nombre, unidad_base, coste_unitario, activo)')
    .eq('product_id', productId);
  if (error) return { lineas: [], error: mensaje(error) };
  const lineas = (data as unknown as LineaRecetaConInsumo[]).map((l) => ({
    ...l,
    cantidad: Number(l.cantidad),
    merma_pct: Number(l.merma_pct),
    insumos: l.insumos ? { ...l.insumos, coste_unitario: Number(l.insumos.coste_unitario) } : null,
  }));
  lineas.sort((a, b) => (a.insumos?.nombre ?? '').localeCompare(b.insumos?.nombre ?? '', 'es'));
  return { lineas, error: null };
}

export async function guardarReceta(productId: number, lineas: LineaReceta[]): Promise<{ error: string | null }> {
  const { error } = await supabase.rpc('admin_guardar_receta', { p_product_id: productId, p_lineas: lineas });
  return { error: error ? mensaje(error) : null };
}
