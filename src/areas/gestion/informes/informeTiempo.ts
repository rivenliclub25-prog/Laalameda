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

// ---------------------------------------------------------------------
// Franjas del día (en orden de jornada) para la gráfica de días y franjas
// ---------------------------------------------------------------------

export interface Franja {
  id: 'manana' | 'mediodia' | 'tarde' | 'noche';
  nombre: string;
  horario: string;
  /** Para escribir frases: «sobre todo por la noche», «al mediodía». */
  cuando: string;
  /** Horas (0–23) que entran en la franja. */
  horas: number[];
}

export const FRANJAS: Franja[] = [
  { id: 'manana', nombre: 'Mañana', horario: '8 a 13 h', cuando: 'por la mañana', horas: [8, 9, 10, 11, 12] },
  { id: 'mediodia', nombre: 'Mediodía', horario: '13 a 17 h', cuando: 'al mediodía', horas: [13, 14, 15, 16] },
  { id: 'tarde', nombre: 'Tarde', horario: '17 a 21 h', cuando: 'por la tarde', horas: [17, 18, 19, 20] },
  { id: 'noche', nombre: 'Noche', horario: '21 h al cierre', cuando: 'por la noche', horas: [21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7] },
];

export const franjaDeHora = (hora: number) => FRANJAS.find((f) => f.horas.includes(hora)) ?? FRANJAS[3];

export interface DiaFranjas {
  dia: number;
  jornadas: number;
  ventas: number;
  cobrado_centimos: number;
  /** Por franja, en el orden de FRANJAS. */
  franjas: { id: Franja['id']; ventas: number; cobrado_centimos: number }[];
}

/** Los 7 días con lo cobrado en cada franja (sumando las horas del periodo). */
export function porDiaYFranja(datos: InformeTiempo): DiaFranjas[] {
  return datos.por_dia.map((d) => {
    const franjas = FRANJAS.map((f) => {
      const celdas = datos.por_dia_hora.filter((c) => c.dia === d.dia && f.horas.includes(c.hora));
      return {
        id: f.id,
        ventas: celdas.reduce((s, c) => s + c.ventas, 0),
        cobrado_centimos: celdas.reduce((s, c) => s + c.cobrado_centimos, 0),
      };
    });
    return { dia: d.dia, jornadas: d.jornadas, ventas: d.ventas, cobrado_centimos: d.cobrado_centimos, franjas };
  });
}

/** Lunes (AAAA-MM-DD) de la semana de una jornada. */
export function lunesDe(jornada: string): string {
  const [y, m, d] = jornada.split('-').map(Number);
  const fecha = new Date(y, m - 1, d);
  fecha.setDate(fecha.getDate() - ((fecha.getDay() + 6) % 7));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
}
