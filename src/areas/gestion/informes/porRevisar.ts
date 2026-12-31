// Panel → Ventas → «Por revisar» (docs/operacion/SIN-CONEXION.md, F5): lo que llegó del TPV sin
// conexión con avisos o que no se pudo registrar de forma normal.
import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';

export interface OperacionRevisar {
  id: string;
  tipo: string;
  estado: 'aplicada' | 'por_revisar';
  avisos: string[];
  motivo: string | null;
  datos: Record<string, unknown>;
  mostrado: Record<string, unknown> | null;
  resultado: Record<string, unknown> | null;
  hecha_at: string;
  aplicada_at: string;
  llegada_at: string;
  jornada: string | null;
  hecha_por: string | null;
  enviada_por: string | null;
  revisada_at: string | null;
  nota_revision: string | null;
}

export interface DespuesDelCierre {
  jornada: string;
  ventas: number;
  total_centimos: number;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error) };
  return { data: data as T, error: null };
}

export const fetchPorRevisar = (soloPendientes: boolean) =>
  rpc<OperacionRevisar[]>('admin_pos_operaciones', { p_solo_revisar: soloPendientes, p_desde: null });

export const marcarRevisada = (id: string, nota: string | null) => rpc<null>('admin_pos_operacion_revisada', { p_id: id, p_nota: nota });

export const fetchDespuesDelCierre = () => rpc<DespuesDelCierre[]>('admin_pos_despues_cierre', { p_desde: null });

/** Necesita revisión: «por revisar» o con algún aviso, y todavía sin «Revisado». */
export const necesitaRevision = (o: OperacionRevisar) => !o.revisada_at && (o.estado === 'por_revisar' || o.avisos.length > 0);
