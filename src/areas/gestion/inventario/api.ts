import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError, ticketErrorCode } from '@/plataforma/lib/ticketErrors';
import type {
  CambiosAjustes,
  FichaIngrediente,
  IngredienteAjustes,
  MotivoBaja,
  MotivoEntrada,
  StockIngrediente,
} from '@/areas/gestion/inventario/types';

// Llamadas de Inventario (docs/gestion/INVENTARIO.md). Funciones de 20261221120000_gestion_inventario_base.sql.
// Las tablas no se leen directamente: todo pasa por funciones (los euros solo llegan al admin).

type Resultado<T> = { data: T | null; error: string | null; codigo?: string | null };

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Resultado<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error), codigo: ticketErrorCode(error) };
  return { data: data as T, error: null };
}

/** Id de una baja o una entrada: lo genera el navegador para que un doble toque no la registre dos veces. */
export function nuevoId(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------------------------------------------------------------------
// Camarero y admin
// ---------------------------------------------------------------------

export const fetchStock = () => rpc<StockIngrediente[]>('inventario_stock');

export const registrarBaja = (datos: {
  id: string;
  insumoId: number;
  cantidad: number;
  motivo: MotivoBaja;
  cantidadTexto: string | null;
  nota: string | null;
}) =>
  rpc<{ id: number; repetido: boolean; stock?: number }>('inventario_registrar_baja', {
    p_id: datos.id,
    p_insumo_id: datos.insumoId,
    p_cantidad: datos.cantidad,
    p_motivo: datos.motivo,
    p_cantidad_texto: datos.cantidadTexto,
    p_nota: datos.nota,
  });

// ---------------------------------------------------------------------
// Solo admin
// ---------------------------------------------------------------------

export const fetchIngredientesAjustes = () => rpc<IngredienteAjustes[]>('admin_inventario_ingredientes');

export const guardarAjustes = (ids: number[], cambios: CambiosAjustes) =>
  rpc<IngredienteAjustes[]>('admin_inventario_ajustes', { p_ids: ids, p_datos: cambios });

export interface LineaEntrada {
  insumo_id: number;
  cantidad: number;
  unidad: 'formato' | 'base';
  cantidad_texto: string | null;
}

export const registrarEntradaSinFactura = (datos: {
  id: string;
  motivo: MotivoEntrada;
  recepcionAt: string;
  lineas: LineaEntrada[];
  notas: string | null;
}) =>
  rpc<{ id: string; repetido: boolean; lineas?: number }>('admin_inventario_entrada_sin_factura', {
    p_id: datos.id,
    p_motivo: datos.motivo,
    p_recepcion_at: datos.recepcionAt,
    p_lineas: datos.lineas,
    p_notas: datos.notas,
  });

export const fetchFicha = (insumoId: number) => rpc<FichaIngrediente>('admin_inventario_movimientos', { p_insumo_id: insumoId });

export const anularMovimiento = (movimientoId: number, motivo: string) =>
  rpc<{ anulados: number; entrada_id: string | null }>('admin_inventario_anular', { p_movimiento_id: movimientoId, p_motivo: motivo });

// ---------------------------------------------------------------------
// Catálogo desde Excel (INV2, 20261222120000_gestion_inventario_catalogo.sql)
// ---------------------------------------------------------------------

export const fetchEmparejamientos = () => rpc<{ nombre_excel: string; insumo_id: number }[]>('admin_inventario_emparejamientos');

export interface FilaEnvioCatalogo {
  fila: number;
  nombre: string;
  categoria: string | null;
  unidad_base: string;
  cantidad_formato: number | null;
  formato: string | null;
  precio: number | null;
  insumo_id: number | null;
  controlar: boolean;
}

export interface InformeCatalogo {
  total: number;
  nuevos: { fila: number; nombre: string; categoria: string | null; unidad_base: string; cantidad_formato: number; precio: number; controlar: boolean }[];
  emparejados: number;
  encender: number;
  avisos: { fila: number; nombre: string; motivo: string }[];
  errores: { fila: number; nombre: string | null; motivo: string }[];
  aplicada: boolean;
  importacion_id?: string;
}

export const importarCatalogo = (archivo: string, filas: FilaEnvioCatalogo[], confirmar: boolean) =>
  rpc<InformeCatalogo>('admin_inventario_importar_catalogo', { p_archivo: archivo, p_filas: filas, p_confirmar: confirmar });
