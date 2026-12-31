// Cómo habla la cola del TPV con Supabase (docs/operacion/SIN-CONEXION.md §6 y §7). La capa del
// dispositivo no conoce Supabase: plataforma/app le pasa este «Servidor» al montarla.
import { isSupabaseConfigured, supabase, supabaseAnonKey, supabaseUrl } from '@/plataforma/lib/supabase';
import { ticketErrorCode, translateTicketError } from '@/plataforma/lib/ticketErrors';
import type { Operacion, RespuestaServidor, ResultadoEnvio, Servidor } from '@/plataforma/dispositivo';

/** Un envío que tarda más que esto se da por fallo de red (y se reintenta con el mismo id). */
const ESPERA_ENVIO_MS = 20_000;
const ESPERA_COMPROBAR_MS = 6_000;

async function enviar(op: Operacion): Promise<ResultadoEnvio> {
  if (!isSupabaseConfigured) return { tipo: 'fallo', red: true, codigo: null, mensaje: 'No hay servidor configurado.' };
  try {
    const { data, error, status } = await supabase
      .rpc('pos_sincronizar', {
        p_operacion: { id: op.id, tipo: op.tipo, hecha_at: op.hecha_at, hecha_por: op.hecha_por, datos: op.datos, mostrado: op.mostrado },
      })
      .abortSignal(AbortSignal.timeout(ESPERA_ENVIO_MS));
    if (error) {
      // status 0: la petición no llegó (o no volvió la respuesta). Lo demás lo respondió el servidor.
      const red = status === 0 || !navigator.onLine;
      return { tipo: 'fallo', red, codigo: ticketErrorCode(error) ?? (error.code || null), mensaje: translateTicketError(error) };
    }
    return { tipo: 'respuesta', respuesta: data as RespuestaServidor };
  } catch (e) {
    return { tipo: 'fallo', red: true, codigo: null, mensaje: e instanceof Error ? e.message : String(e) };
  }
}

/** Comprobación corta: el servicio de sesiones de Supabase contesta (no basta con navigator.onLine). */
async function responde(): Promise<boolean> {
  if (!isSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) return false;
  try {
    const r = await fetch(`${supabaseUrl}/auth/v1/health`, {
      headers: { apikey: supabaseAnonKey },
      cache: 'no-store',
      signal: AbortSignal.timeout(ESPERA_COMPROBAR_MS),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** F5: lo que este ordenador tiene por enviar, para el aviso al cerrar la jornada desde otro dispositivo. */
async function informar(dispositivo: string, informe: { pendientes: number; porRevisar: number; masAntiguaAt: string | null }): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { error } = await supabase
    .rpc('pos_informar_pendientes', {
      p_dispositivo: dispositivo,
      p_pendientes: informe.pendientes,
      p_por_revisar: informe.porRevisar,
      p_mas_antigua_at: informe.masAntiguaAt,
    })
    .abortSignal(AbortSignal.timeout(ESPERA_COMPROBAR_MS));
  return !error;
}

export const servidorSupabase: Servidor = { enviar, responde, informar };
