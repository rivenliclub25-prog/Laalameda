import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';

/** Ventas en el tiempo de un periodo de jornadas (RPC admin_informe_tiempo, solo admins). */
export interface InformeTiempo {
  desde: string;
  hasta: string;
  /** Solo las combinaciones con ventas. dia: 1 = lunes … 7 = domingo (de la jornada). hora: 0–23 (Madrid). */
  por_dia_hora: { dia: number; hora: number; ventas: number; cobrado_centimos: number }[];
  /** Los 7 días, siempre. `jornadas` = cuántos de ese día tiene el periodo (para la media). */
  por_dia: { dia: number; jornadas: number; jornadas_con_ventas: number; ventas: number; cobrado_centimos: number }[];
  /** Semanas de lunes a domingo (`semana` = el lunes). Devuelto = lo devuelto esa semana. */
  por_semana: { semana: string; ventas: number; cobrado_centimos: number; devuelto_centimos: number; neto_centimos: number }[];
}

/**
 * Solo fuera de la web real (local y web de pruebas): «&demo=1» en la dirección enseña datos de ejemplo
 * para ver las gráficas llenas. VITE_APP_ENV se sustituye al construir: en producción la condición es
 * falsa y el código de ejemplo no se incluye.
 */
const DEMO_PERMITIDO = import.meta.env.VITE_APP_ENV !== 'produccion';
export const esDemoTiempo = () => DEMO_PERMITIDO && /[?&]demo=1\b/.test(window.location.hash);

export async function fetchInformeTiempo(desde: string, hasta: string): Promise<{ data: InformeTiempo | null; error: string | null }> {
  if (DEMO_PERMITIDO && esDemoTiempo()) {
    // El generador está en su propio archivo y solo se carga aquí: no llega a la web publicada.
    const { informeTiempoDemo } = await import('@/areas/gestion/informes/informeTiempoDemo');
    return { data: informeTiempoDemo(desde, hasta), error: null };
  }
  const { data, error } = await supabase.rpc('admin_informe_tiempo', { p_desde: desde, p_hasta: hasta });
  if (error) return { data: null, error: translateTicketError(error) };
  return { data: data as InformeTiempo, error: null };
}

export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const;
export const DIAS_CORTOS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const;

/** La jornada del bar empieza por la mañana: las horas se ordenan de 8:00 a 7:00. */
export const ordenHora = (hora: number) => (hora - 8 + 24) % 24;
export const textoHora = (hora: number) => `${String(hora).padStart(2, '0')}:00`;
