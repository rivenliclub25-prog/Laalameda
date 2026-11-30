import { supabase } from '@/plataforma/lib/supabase';
import { dbError } from '@/plataforma/lib/ticketErrors';

// Ajustes de la jornada: hora de cierre y margen de cortesía (ARQUITECTURA.md, A2; antes en lib/adminTickets.ts).

export interface AppSettings {
  hora_cierre: string; // "03:00:00"
  margen_cortesia_min: number;
}

export async function fetchAppSettings(): Promise<{ settings: AppSettings | null; error: string | null }> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('hora_cierre, margen_cortesia_min')
    .eq('id', true)
    .maybeSingle();
  if (error) return { settings: null, error: dbError(error) };
  return { settings: data as AppSettings | null, error: null };
}

export async function updateAppSettings(changes: AppSettings): Promise<{ settings: AppSettings | null; error: string | null }> {
  const { data, error } = await supabase
    .from('app_settings')
    .update(changes)
    .eq('id', true)
    .select('hora_cierre, margen_cortesia_min')
    .single();
  if (error) return { settings: null, error: dbError(error) };
  return { settings: data as AppSettings, error: null };
}

/** Inicio de la jornada actual según la hora de cierre ("03:00:00"): con cierre de madrugada, antes de esa hora es "ayer". */
export function jornadaInicio(horaCierre: string | null, now = new Date()): Date {
  const [h, m] = (horaCierre ?? '03:00').split(':').map(Number);
  const madrugada = h < 12;
  const start = new Date(now);
  start.setHours(madrugada ? h : 0, madrugada ? m : 0, 0, 0);
  if (madrugada && now < start) start.setDate(start.getDate() - 1);
  return start;
}
