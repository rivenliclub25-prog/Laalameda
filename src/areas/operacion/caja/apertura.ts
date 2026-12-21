import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';

// Apertura de caja (docs/operacion/CAJA.md, fase C1). Funciones de 20261201120000_operacion_caja_apertura.sql.

export interface AperturaCaja {
  efectivo_centimos: number;
  version: number;
  desglose: Record<string, number> | null;
  /** Lo que se dejó de fondo en el último cierre (null si no se indicó). */
  fondo_anterior_centimos: number | null;
  notas: string | null;
  abierta_por: string | null;
  abierta_por_nombre: string | null;
  abierta_at: string;
}

export interface EstadoCaja {
  jornada: string;
  actual: boolean;
  abierta: boolean;
  apertura: AperturaCaja | null;
  /** Lo que se dejó de fondo en el último cierre: la apertura lo propone. */
  fondo_propuesto_centimos: number | null;
  fondo_jornada: string | null;
}

/** Billetes y monedas de la calculadora de recuento, en céntimos (C-D3). */
export const BILLETES_Y_MONEDAS = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

function normalizar(raw: Record<string, unknown>): EstadoCaja {
  const fondo = raw.fondo_propuesto_centimos;
  return { ...(raw as unknown as EstadoCaja), fondo_propuesto_centimos: fondo === null || fondo === undefined ? null : Number(fondo) };
}

async function rpcCaja(fn: string, args: Record<string, unknown>): Promise<{ data: EstadoCaja | null; error: string | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error) };
  return { data: normalizar(data as Record<string, unknown>), error: null };
}

/** Estado de la caja de la jornada (sin jornada: la actual). */
export const fetchEstadoCaja = (jornada?: string) => rpcCaja('pos_estado_caja', jornada ? { p_jornada: jornada } : {});

export const abrirCaja = (efectivoCentimos: number, desglose: Record<string, number> | null, notas: string | null) =>
  rpcCaja('pos_abrir_caja', { p_efectivo_centimos: efectivoCentimos, p_desglose: desglose, p_notas: notas });

/** Solo admins: corrige la apertura de una jornada (queda la versión anterior). */
export const corregirApertura = (jornada: string, efectivoCentimos: number, motivo: string) =>
  rpcCaja('admin_corregir_apertura', { p_jornada: jornada, p_efectivo_centimos: efectivoCentimos, p_motivo: motivo });
