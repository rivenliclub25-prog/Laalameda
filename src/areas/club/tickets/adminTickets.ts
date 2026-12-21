import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError, dbError } from '@/plataforma/lib/ticketErrors';
import type { Ticket } from '@/areas/club/tickets/tickets';




export interface TicketEvent {
  id: number;
  ticket_id: string;
  tipo: 'creado' | 'canjeado' | 'caducado' | 'anulado' | 'reabierto';
  actor: string | null;
  at: string;
  detalle: Record<string, unknown>;
}

export interface TicketStatsRow {
  promo_id: string;
  promo_nombre: string;
  generados: number;
  canjeados: number;
  caducados: number;
  anulados: number;
  canjes_por_hora: Record<string, number>;
}






// ---------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------

export interface TicketSearch {
  codigo?: string | null;
  userIds?: string[] | null;
  estado?: Ticket['estado'] | 'todos';
  limit?: number;
}

export async function searchTickets({
  codigo,
  userIds,
  estado = 'todos',
  limit = 50,
}: TicketSearch): Promise<{ tickets: Ticket[]; error: string | null }> {
  let query = supabase.from('tickets').select('*, sales!tickets_sale_id_fkey(numero)').order('created_at', { ascending: false }).limit(limit);
  if (codigo) query = query.eq('codigo', codigo);
  if (userIds) query = query.in('user_id', userIds);
  if (estado !== 'todos') query = query.eq('estado', estado);
  const { data, error } = await query;
  if (error) return { tickets: [], error: dbError(error) };
  return { tickets: data as Ticket[], error: null };
}

export async function fetchTicketEvents(ticketId: string): Promise<{ events: TicketEvent[]; error: string | null }> {
  const { data, error } = await supabase
    .from('ticket_events')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('at', { ascending: true })
    .order('id', { ascending: true });
  if (error) return { events: [], error: dbError(error) };
  return { events: data as TicketEvent[], error: null };
}

export async function voidTicket(id: string, motivo: string): Promise<{ ticket: Ticket | null; error: string | null }> {
  const { data, error } = await supabase.rpc('admin_void_ticket', { p_id: id, p_motivo: motivo });
  if (error) return { ticket: null, error: translateTicketError(error) };
  return { ticket: data as Ticket, error: null };
}

export async function reopenTicket(id: string, motivo: string): Promise<{ ticket: Ticket | null; error: string | null }> {
  const { data, error } = await supabase.rpc('admin_reopen_ticket', { p_id: id, p_motivo: motivo });
  if (error) return { ticket: null, error: translateTicketError(error) };
  return { ticket: data as Ticket, error: null };
}

export async function fetchTicketStats(
  desde: Date,
  hasta: Date
): Promise<{ rows: TicketStatsRow[]; error: string | null }> {
  const { data, error } = await supabase.rpc('admin_ticket_stats', {
    p_desde: desde.toISOString(),
    p_hasta: hasta.toISOString(),
  });
  if (error) return { rows: [], error: translateTicketError(error) };
  return {
    rows: (data as TicketStatsRow[]).map((r) => ({
      ...r,
      generados: Number(r.generados),
      canjeados: Number(r.canjeados),
      caducados: Number(r.caducados),
      anulados: Number(r.anulados),
    })),
    error: null,
  };
}


