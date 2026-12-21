import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';

// Movimientos de caja (docs/operacion/CAJA.md, C2). Funciones de 20261202160000_operacion_caja_movimientos.sql.

export type TipoMovimiento = 'entrada' | 'salida';
export type MotivoMovimiento = 'cambio' | 'gasto' | 'caja_fuerte' | 'otro';

export const MOTIVOS_MOVIMIENTO: Record<MotivoMovimiento, string> = {
  cambio: 'Más cambio',
  gasto: 'Pago de un gasto',
  caja_fuerte: 'A la caja fuerte',
  otro: 'Otro',
};

export interface MovimientoCaja {
  id: string;
  tipo: TipoMovimiento;
  motivo_tipo: MotivoMovimiento;
  importe_centimos: number;
  motivo: string;
  at: string;
  hecho_por_nombre: string | null;
}

export interface MovimientosJornada {
  jornada: string;
  /** Entradas − salidas */
  neto_centimos: number;
  movimientos: MovimientoCaja[];
}

/** Importe con signo de un movimiento: + entrada, − salida. */
export const importeConSigno = (m: Pick<MovimientoCaja, 'tipo' | 'importe_centimos'>) =>
  m.tipo === 'entrada' ? m.importe_centimos : -m.importe_centimos;

export function nuevoIdMovimiento(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function rpc(fn: string, args?: Record<string, unknown>): Promise<{ data: MovimientosJornada | null; error: string | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error) };
  return { data: data as MovimientosJornada, error: null };
}

/** Movimientos de una jornada (sin jornada: la actual). */
export const fetchMovimientos = (jornada?: string) => rpc('pos_movimientos_caja', jornada ? { p_jornada: jornada } : {});

/** «Meter efectivo» o «Sacar efectivo» (a la caja fuerte u otro). Pagar un gasto va por el formulario de gasto. */
export const registrarMovimiento = (
  tipo: TipoMovimiento,
  motivoTipo: Exclude<MotivoMovimiento, 'gasto'>,
  importeCentimos: number,
  motivo: string,
  requestId: string
) =>
  rpc('pos_movimiento_caja', {
    p_tipo: tipo,
    p_motivo_tipo: motivoTipo,
    p_importe_centimos: importeCentimos,
    p_motivo: motivo,
    p_client_request_id: requestId,
  });
