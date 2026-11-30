import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '@/plataforma/lib/supabase';
import { dbError } from '@/plataforma/lib/ticketErrors';

// Promos del catálogo: sus reglas (días, franja, límite) y cuáles están disponibles ahora
// (ARQUITECTURA.md, A2; antes en lib/adminTickets.ts y lib/tickets.ts).

/** Fila de public.promotions (tickets.sql, ampliada en catalogo.sql). */
export interface PromotionRow {
  id: string;
  nombre: string;
  descuento_texto: string;
  solo_club: boolean;
  activa: boolean;
  inicio: string | null;
  fin: string | null;
  dias_semana: number[] | null; // 1 = lunes … 7 = domingo
  hora_inicio: string | null; // "16:00:00"
  hora_fin: string | null;
  max_usos: number | null;
  ventana_usos: 'total' | 'dia' | 'semana' | 'mes';
  // Lo que se ve en la web (catalogo.sql)
  publicada: boolean;
  tipo: 'pack' | 'obsequio' | 'sorteo';
  precio_centimos: number | null;
  descuento_pct: number | null;
  descripcion: string | null;
  contenidos: string[];
  personas: number | null;
  texto_horario: string | null;
  mensaje_reserva: string | null;
  visible_hasta: string | null;
  exclusiva: boolean;
  orden: number;
  created_at: string;
  updated_at: string;
}

export type PromotionChanges = Partial<
  Pick<PromotionRow, 'activa' | 'inicio' | 'fin' | 'dias_semana' | 'hora_inicio' | 'hora_fin' | 'max_usos' | 'ventana_usos'>
>;

/** Estado de una promo según promos_estado(). */
export interface PromoState {
  id: string;
  solo_club: boolean;
  activa: boolean;
  disponible_ahora: boolean;
}

export async function fetchPromotions(): Promise<{ promos: PromotionRow[]; error: string | null }> {
  const { data, error } = await supabase.from('promotions').select('*').order('orden').order('nombre');
  if (error) return { promos: [], error: dbError(error) };
  return { promos: data as PromotionRow[], error: null };
}

export async function updatePromotion(
  id: string,
  changes: PromotionChanges
): Promise<{ promo: PromotionRow | null; error: string | null }> {
  const { data, error } = await supabase.from('promotions').update(changes).eq('id', id).select('*').single();
  if (error) return { promo: null, error: dbError(error) };
  return { promo: data as PromotionRow, error: null };
}

// ---------------------------------------------------------------------
// Promos
// ---------------------------------------------------------------------

export async function fetchPromoStates(): Promise<Map<string, PromoState> | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.rpc('promos_estado');
  if (error) {
    console.error('[club] No se pudo leer el estado de las promos:', error);
    return null;
  }
  return new Map((data as PromoState[]).map((state) => [state.id, state]));
}

/**
 * Estado de todas las promos en una sola petición. Se refresca cada 5 minutos y al volver a la
 * pestaña, para que los botones cambien solos cuando empieza o termina una franja.
 */
export function usePromoStates() {
  const [states, setStates] = useState<Map<string, PromoState> | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const result = await fetchPromoStates();
      if (!active) return;
      setStates(result);
      setLoaded(true);
    };
    load();
    const interval = window.setInterval(load, 5 * 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return { states, loaded };
}

// ---------------------------------------------------------------------
// Formatos y conversiones (el panel asume que el navegador está en hora de Madrid)
// ---------------------------------------------------------------------

export const DIAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const; // índice + 1 = día ISO
const DIAS_LARGOS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export function diaLargo(iso: number) {
  return DIAS_LARGOS[iso - 1];
}

/** "08:00:00" → "08:00" (para <input type="time">). */
export function hhmm(time: string | null): string {
  return time ? time.slice(0, 5) : '';
}

/** timestamptz → valor de <input type="datetime-local"> en la hora del navegador. */
export function toDateTimeLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Valor de <input type="datetime-local"> → ISO (o null si está vacío). */
export function fromDateTimeLocal(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

export function describeDias(dias: number[] | null): string {
  if (!dias || dias.length === 0 || dias.length === 7) return 'Todos los días';
  return [...dias].sort((a, b) => a - b).map((d) => DIAS[d - 1]).join(' · ');
}

export function describeFranja(p: Pick<PromotionRow, 'hora_inicio' | 'hora_fin'>): string {
  if (!p.hora_inicio || !p.hora_fin) return 'Todo el día';
  return `${hhmm(p.hora_inicio)}–${hhmm(p.hora_fin)}`;
}

export function crossesMidnight(horaInicio: string, horaFin: string): boolean {
  return Boolean(horaInicio && horaFin && horaFin <= horaInicio);
}

const VENTANAS: Record<PromotionRow['ventana_usos'], string> = {
  total: 'en total',
  dia: 'por jornada',
  semana: 'por semana',
  mes: 'por mes',
};

export function describeLimite(p: Pick<PromotionRow, 'max_usos' | 'ventana_usos'>): string {
  if (!p.max_usos) return 'Sin límite de usos';
  return `${p.max_usos} ${p.max_usos === 1 ? 'uso' : 'usos'} ${VENTANAS[p.ventana_usos]} por socio`;
}

export function describePeriodo(p: Pick<PromotionRow, 'inicio' | 'fin'>): string | null {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (p.inicio && p.fin) return `Del ${fmt(p.inicio)} al ${fmt(p.fin)}`;
  if (p.inicio) return `Desde el ${fmt(p.inicio)}`;
  if (p.fin) return `Hasta el ${fmt(p.fin)}`;
  return null;
}
