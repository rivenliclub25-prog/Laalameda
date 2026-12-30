import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';

// Refrescos de las copas (docs/gestion/INVENTARIO.md, INV9): la lista que se elige en el TPV al pedir una copa.
// La lista pública va en catalogo() (catalog.ts); aquí está la del admin, con el ingrediente de cada refresco.

export interface RefrescoAdmin {
  id: number;
  insumo_id: number;
  nombre: string;
  orden: number;
  activo: boolean;
  suplemento_centimos: number;
  /** Nombre del ingrediente (lata o botella pequeña). */
  insumo: string;
  controlar_stock: boolean;
  insumo_activo: boolean;
}

/** Ingrediente que puede ser refresco: se cuenta por unidades. */
export interface IngredienteRefresco {
  id: number;
  nombre: string;
  categoria: string | null;
  controlar_stock: boolean;
}

export interface RefrescosAdmin {
  refrescos: RefrescoAdmin[];
  ingredientes: IngredienteRefresco[];
}

/** Lo que se guarda: en el orden en que se enseña en el TPV. Sin id, es nuevo. */
export interface RefrescoGuardar {
  id?: number;
  insumo_id: number;
  nombre: string;
  suplemento_centimos: number;
  activo: boolean;
}

export async function fetchRefrescosAdmin(): Promise<{ datos: RefrescosAdmin | null; error: string | null }> {
  const { data, error } = await supabase.rpc('admin_refrescos_copa');
  if (error) return { datos: null, error: translateTicketError(error) };
  return { datos: data as RefrescosAdmin, error: null };
}

export async function guardarRefrescos(lista: RefrescoGuardar[]): Promise<{ datos: RefrescosAdmin | null; error: string | null }> {
  const { data, error } = await supabase.rpc('admin_guardar_refrescos_copa', { p_lista: lista });
  if (error) return { datos: null, error: translateTicketError(error) };
  return { datos: data as RefrescosAdmin, error: null };
}

/** Marca o desmarca de una vez qué productos piden refresco (solo admin; lo comprueba la base de datos). */
export async function marcarPideRefresco(ids: number[], valor: boolean): Promise<string | null> {
  if (ids.length === 0) return null;
  const { error } = await supabase.from('products').update({ pide_refresco: valor }).in('id', ids);
  return error ? translateTicketError(error) : null;
}
