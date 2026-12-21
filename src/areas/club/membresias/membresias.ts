import { supabase } from '@/plataforma/lib/supabase';
import { ticketErrorCode, translateTicketError } from '@/plataforma/lib/ticketErrors';

// Membresías (docs/club/MEMBRESIAS.md; migración 20261204120000_club_membresias.sql).

/** Por qué hoy no se puede pedir el café (null = se puede). */
export type MotivoCafe =
  | 'SIN_MEMBRESIA'
  | 'MEMBRESIA_CADUCADA'
  | 'BONO_AGOTADO'
  | 'FUERA_DE_DIA'
  | 'FUERA_DE_HORA'
  | 'YA_CANJEADO_HOY';

export interface CafeSocio {
  promo_id: string;
  nombre: string;
  producto: string | null;
}

/** Resumen de la membresía de un socio (_membresia_resumen). Los campos de pago e historial solo los ve el propio socio. */
export interface ResumenMembresia {
  socio_id: string;
  nombre: string | null;
  membresia: { id: string; inicio: string; fin: string; dias_total: number; dias_restantes: number } | null;
  siguiente: { inicio: string; fin: string } | null;
  caducada_el: string | null;
  plan: {
    id: string;
    nombre: string;
    tipo: 'periodo' | 'bono';
    dias_semana: number[];
    hora_desde: string;
    hora_hasta: string;
    hora_anunciada: string;
    minutos_ticket: number;
  } | null;
  cafes: CafeSocio[];
  hoy?: {
    motivo: MotivoCafe | null;
    ticket?: { id: string; codigo: string; promo_id: string; nombre: string; expires_at: string; en_pedido: boolean };
    tomado?: { nombre: string; at: string };
  };
  pago?: { at: string; ticket_numero: number | null; importe_centimos: number | null; manual: boolean; motivo: string | null };
  historial?: { at: string; nombre: string }[];
  tomados?: number;
  visitas?: number;
}

export interface SocioEncontrado {
  id: string;
  nombre: string;
  telefono_fin: string | null;
  membresia_fin: string | null;
}

export interface PlanVenta {
  id: string;
  nombre: string;
  dias: number;
  product_id: number;
  precio_centimos: number;
}

export interface MembresiaAdmin {
  id: string;
  socio_id: string;
  nombre: string | null;
  telefono: string | null;
  acepta_whatsapp: boolean | null;
  plan_id: string;
  plan: string;
  inicio: string;
  fin: string;
  estado: 'activa' | 'cancelada';
  dias_restantes: number | null;
  importe_centimos: number | null;
  ticket_numero: number | null;
  pagada_at: string | null;
  motivo: string | null;
  created_at: string;
  alta_por: string | null;
  cancelada_at: string | null;
  motivo_cancelacion: string | null;
  tomados: number;
}

export interface PlanAdmin {
  id: string;
  nombre: string;
  dias: number;
  activo: boolean;
  product_id: number | null;
  precio_centimos: number | null;
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<{ data: T | null; error: string | null; code: string | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error), code: ticketErrorCode(error) };
  return { data: data as T, error: null, code: null };
}

// --- Socio ---

/** La membresía del socio conectado (null si no tiene ninguna o terminó hace más de 30 días). */
export const fetchMiMembresia = () => rpc<ResumenMembresia | null>('socio_mi_membresia');

// --- TPV ---

export const buscarSocios = (q: string) => rpc<SocioEncontrado[]>('pos_buscar_socio', { p_q: q });

/** Pone (o quita, con null) el socio de una cuenta abierta. Devuelve su membresía. */
export const asignarSocio = (orderId: string, socioId: string | null) =>
  rpc<ResumenMembresia | null>('pos_asignar_socio', { p_order_id: orderId, p_socio_id: socioId });

export const fetchMembresiaSocio = (socioId: string) => rpc<ResumenMembresia | null>('pos_membresia_estado', { p_socio_id: socioId });

/** Socios con la membresía vigente hoy. */
export const fetchMembresiasHoy = () => rpc<ResumenMembresia[]>('pos_membresias');

export const fetchPlanesVenta = () => rpc<PlanVenta[]>('pos_membresia_planes');

// --- Admin ---

export const fetchMembresiasAdmin = () => rpc<MembresiaAdmin[]>('admin_membresias');

export const fetchPlanesAdmin = () => rpc<PlanAdmin[]>('admin_membresia_planes');

export const altaMembresia = (socioId: string, planId: string, inicio: string, motivo: string) =>
  rpc<{ id: string; inicio: string; fin: string }>('admin_membresia_alta', {
    p_socio_id: socioId,
    p_plan_id: planId,
    p_inicio: inicio,
    p_motivo: motivo,
  });

export const cancelarMembresia = (id: string, motivo: string) => rpc<null>('admin_membresia_cancelar', { p_id: id, p_motivo: motivo });

// --- Presentación ---

/** "2027-01-02" → "02/01/2027" (la fecha viene ya en día del bar, sin hora). */
export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

const DIAS = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** «de lunes a viernes, de 10:00 a 12:00» (la hora anunciada, no la de cierre real). */
export function horarioPlan(plan: NonNullable<ResumenMembresia['plan']>): string {
  const d = [...plan.dias_semana].sort();
  const seguidos = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const dias =
    d.length === 7 ? 'todos los días' : seguidos && d.length > 2 ? `de ${DIAS[d[0]]} a ${DIAS[d[d.length - 1]]}` : d.map((x) => DIAS[x]).join(', ');
  return `${dias}, de ${plan.hora_desde} a ${plan.hora_anunciada}`;
}

/** Texto corto del estado de hoy, para el socio y para el camarero. */
export function textoMotivo(m: MotivoCafe | null | undefined, plan: ResumenMembresia['plan']): string {
  switch (m) {
    case null:
    case undefined:
      return 'Puede tomar su café ahora.';
    case 'YA_CANJEADO_HOY':
      return 'Ya ha tomado el café de hoy.';
    case 'FUERA_DE_DIA':
    case 'FUERA_DE_HORA':
      return plan ? `Fuera de horario (${horarioPlan(plan)}).` : 'Fuera de horario.';
    case 'MEMBRESIA_CADUCADA':
      return 'Membresía caducada.';
    case 'BONO_AGOTADO':
      return 'Bono agotado.';
    default:
      return 'Sin membresía activa.';
  }
}
