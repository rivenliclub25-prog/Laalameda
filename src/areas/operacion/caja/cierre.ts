import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';
import { type Metodo } from '@/areas/operacion/tpv';
import { formatEuros } from '@/plataforma/lib/formato';
import type { MovimientoCaja } from '@/areas/operacion/caja/movimientos';

// Cierre de jornada (ARQUITECTURA.md, A3c; antes en lib/informes.ts). Lo usan el TPV y el panel.

// ---------------------------------------------------------------------
// Cierre de jornada (ver supabase/pos-informes.sql)
// ---------------------------------------------------------------------

export interface MetodoCaja {
  ventas: number;
  cobrado_centimos: number;
  devuelto_centimos: number;
  neto_centimos: number;
}

/** Resumen de caja de una jornada o un periodo (_resumen_caja). */
export interface ResumenCaja {
  desde: string;
  hasta: string;
  ventas: number;
  cobrado_centimos: number;
  bruto_centimos: number;
  descuentos_centimos: number;
  devuelto_centimos: number;
  devoluciones: number;
  neto_centimos: number;
  por_metodo: Record<Metodo, MetodoCaja>;
  anuladas: number;
  anuladas_centimos: number;
  ultima_venta_numero: number | null;
  ultima_venta_at: string | null;
  /** EV4: la parte de lo cobrado que es de eventos (ya incluida arriba). Falta en los cierres anteriores a EV4. */
  eventos?: EventosCaja;
}

/** Lo cobrado en cuentas de evento en el periodo (EVENTOS.md, EV4). */
export interface EventosCaja {
  ventas: number;
  cobrado_centimos: number;
  devuelto_centimos: number;
  neto_centimos: number;
  /** Señales y restos. */
  plazos_centimos: number;
  /** Lo pedido fuera del acuerdo, a precio de carta. */
  extras_centimos: number;
  por_metodo: Record<Metodo, MetodoCaja>;
}


export interface Cierre {
  id: string;
  jornada: string;
  version: number;
  cerrado_por: string | null;
  cerrado_at: string;
  ventas: number;
  cobrado_centimos: number;
  descuentos_centimos: number;
  devuelto_centimos: number;
  neto_centimos: number;
  efectivo_neto_centimos: number;
  efectivo_contado_centimos: number | null;
  descuadre_centimos: number | null;
  notas: string | null;
  resumen: ResumenCaja;
  /** Caja C1: con cuánto se abrió (null en jornadas sin apertura) y cuánto se dejó para mañana. */
  apertura_centimos?: number | null;
  fondo_siguiente_centimos?: number | null;
  /** Caja C2: entradas − salidas de efectivo que no son ventas (null en cierres anteriores a C2). */
  movimientos_centimos?: number | null;
}

export interface EstadoJornada {
  jornada: string;
  actual: boolean;
  resumen: ResumenCaja;
  mesas_abiertas: string[];
  ultimo_cierre: Cierre | null;
  ventas_despues_del_cierre: number;
  neto_despues_del_cierre_centimos: number;
  /** Caja C1: efectivo de apertura de la jornada (null si no se abrió). */
  apertura_centimos?: number | null;
  /** Caja C2: neto de los movimientos de caja y su lista. */
  movimientos_centimos?: number;
  movimientos?: MovimientoCaja[];
  movimientos_despues_del_cierre_centimos?: number;
}

export interface JornadaSinCerrar {
  jornada: string;
  ventas: number;
  actual: boolean;
  /** Ya tiene cierre (solo puede pasar con la actual: se puede volver a cerrar). */
  cerrada: boolean;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error) };
  return { data: data as T, error: null };
}

export const fetchJornadasSinCerrar = () => rpc<JornadaSinCerrar[]>('pos_jornadas_sin_cerrar');

/** Un TPV y lo que tenía por enviar la última vez que habló con el servidor (SIN-CONEXION.md, F5). */
export interface PendientesTpv {
  id: string;
  pendientes: number;
  por_revisar: number;
  /** Jornada de su operación pendiente más antigua. */
  desde_jornada: string | null;
  informado_at: string;
  informado_por: string | null;
}

export const fetchPendientesTpv = () => rpc<PendientesTpv[]>('pos_pendientes_tpv');

export const fetchEstadoJornada = (jornada: string) => rpc<EstadoJornada>('pos_estado_jornada', { p_jornada: jornada });

export const cerrarJornada = (jornada: string, efectivoContado: number, notas: string | null, fondoSiguiente: number | null) =>
  rpc<Cierre>('pos_cerrar_jornada', {
    p_jornada: jornada,
    p_efectivo_contado_centimos: efectivoContado,
    p_notas: notas,
    p_fondo_siguiente_centimos: fondoSiguiente,
  });

/** Efectivo que debería haber en la caja: apertura + efectivo cobrado − devuelto ± movimientos (CAJA.md). */
export const efectivoEsperado = (
  resumen: ResumenCaja,
  aperturaCentimos: number | null | undefined,
  movimientosCentimos: number | null | undefined = 0
) => (aperturaCentimos ?? 0) + resumen.por_metodo.efectivo.neto_centimos + (movimientosCentimos ?? 0);

export async function fetchCierres(limit = 60): Promise<{ cierres: Cierre[]; error: string | null }> {
  const { data, error } = await supabase
    .from('cierres_jornada')
    .select('*')
    .order('jornada', { ascending: false })
    .order('version', { ascending: false })
    .limit(limit);
  if (error) return { cierres: [], error: translateTicketError(error) };
  return { cierres: data as Cierre[], error: null };
}

/** Descuadre con signo y texto: "Faltan 2,50 €", "Sobran 1,00 €", "Cuadra". */
export function textoDescuadre(cents: number | null): { text: string; className: string } | null {
  if (cents === null) return null;
  if (cents === 0) return { text: 'Cuadra', className: 'text-[#1f4a2b]' };
  return cents < 0
    ? { text: `Faltan ${formatEuros(-cents)}`, className: 'text-vino' }
    : { text: `Sobran ${formatEuros(cents)}`, className: 'text-[#7a4e00]' };
}
