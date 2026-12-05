import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError } from '@/plataforma/lib/ticketErrors';
import { csvEuros, saveCsv, toCsv } from '@/plataforma/lib/csv';
import { METODOS, TIPOS_PROMO, devueltoVenta, type Venta } from '@/areas/operacion/tpv';
import { isoDate } from '@/plataforma/lib/formato';
import type { ResumenCaja, Cierre } from '@/areas/operacion/caja';

/** Una fila de «Por evento» del informe (EV4). */
export interface EventoInforme {
  id: string;
  nombre: string;
  fecha: string;
  estado: 'borrador' | 'confirmado' | 'realizado' | 'cancelado';
  precio_centimos: number;
  ventas: number;
  cobrado_periodo_centimos: number;
  plazos_periodo_centimos: number;
  extras_periodo_centimos: number;
  cobrado_total_centimos: number;
  devuelto_total_centimos: number;
  pendiente_centimos: number;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error) };
  return { data: data as T, error: null };
}

// ---------------------------------------------------------------------
// Informe de un periodo (solo admins)
// ---------------------------------------------------------------------

export interface Informe {
  caja: ResumenCaja;
  productos: { id: number; nombre: string; unidades: number; importe_centimos: number }[];
  promos: {
    id: string;
    nombre: string;
    tipo: keyof typeof TIPOS_PROMO;
    usos: number;
    con_ticket: number;
    importe_centimos: number;
    ahorro_centimos: number;
  }[];
  camareros: { id: string; nombre: string; ventas: number; cobrado_centimos: number; anulaciones: number; anulado_centimos: number }[];
  socios: { id: string; nombre: string; cuentas: number; importe_centimos: number; promos_con_ticket: number; ahorro_centimos: number }[];
  por_hora: { hora: number; ventas: number; cobrado_centimos: number }[];
  anulaciones: { motivo: string; veces: number; importe_centimos: number }[];
  /** EV4: eventos con cobros en el periodo. */
  por_evento?: EventoInforme[];
  comprobacion: { suma_lineas_centimos: number; cobrado_centimos: number; cuadra: boolean };
}

export const fetchInforme = (desde: string, hasta: string) => rpc<Informe>('admin_informe', { p_desde: desde, p_hasta: hasta });

// ---------------------------------------------------------------------
// Exportar a CSV
// ---------------------------------------------------------------------

const ESTADOS: Record<string, string> = { pendiente: 'Pendiente', aceptada: 'Por servir', servida: 'Servida', anulada: 'Anulada' };

/** Ventas con una fila por línea (los datos de la venta se repiten en cada línea). */
export function downloadVentasCsv(ventas: Venta[], nombre: (id: string | null) => string, sufijo: string) {
  const header = [
    'Venta nº', 'Fecha', 'Hora', 'Jornada', 'Origen', 'Mesa o puesto', 'Evento', 'Método', 'Cobrada por',
    'Total venta (€)', 'Devuelto venta (€)', 'Producto o promo', 'Tipo', 'Cantidad', 'Precio unidad (€)',
    'Importe línea (€)', 'Ahorro (€)', 'Ticket', 'Estado línea', 'Notas',
  ];
  const rows = ventas.flatMap((v) => {
    const fecha = new Date(v.cobrado_at);
    const base = [
      v.numero,
      fecha.toLocaleDateString('es-ES'),
      fecha.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
      v.jornada.split('-').reverse().join('/'),
      v.orders?.origen === 'mesa' ? 'Cuenta' : v.orders?.origen === 'evento' ? 'Evento' : 'Venta rápida',
      v.orders?.mesas?.nombre ?? '',
      v.orders?.eventos?.nombre ?? '',
      METODOS[v.metodo],
      nombre(v.cobrado_por),
      csvEuros(v.total_centimos),
      csvEuros(devueltoVenta(v)),
    ];
    const lineas = v.order_items ?? [];
    if (lineas.length === 0) return [[...base, '', '', '', '', '', '', '', '', '']];
    return lineas.map((l) => [
      ...base,
      l.nombre,
      l.tipo_linea === 'producto' ? 'Producto' : TIPOS_PROMO[l.tipo_linea],
      l.cantidad,
      csvEuros(l.precio_unitario_centimos),
      csvEuros(l.estado === 'anulada' ? 0 : l.precio_unitario_centimos * l.cantidad),
      csvEuros(l.descuento_centimos),
      l.ticket_codigo ?? '',
      ESTADOS[l.estado] ?? l.estado,
      l.notas ?? '',
    ]);
  });
  saveCsv(`ventas-la-alameda-${sufijo}`, toCsv(header, rows));
}

export function downloadCierresCsv(cierres: Cierre[], nombre: (id: string | null) => string) {
  const header = [
    'Jornada', 'Versión', 'Cerrado', 'Por', 'Ventas', 'Cobrado (€)', 'Devuelto (€)', 'Neto (€)',
    'Efectivo neto (€)', 'Tarjeta neto (€)', 'Otro neto (€)', 'De ello, eventos neto (€)', 'Apertura de caja (€)', 'Movimientos de caja (€)', 'Efectivo contado (€)', 'Descuadre (€)', 'Fondo para mañana (€)',
    'Ahorro en promos (€)', 'Anulaciones', 'Anulado (€)', 'Notas',
  ];
  const rows = cierres.map((c) => [
    c.jornada.split('-').reverse().join('/'),
    c.version,
    new Date(c.cerrado_at).toLocaleString('es-ES'),
    nombre(c.cerrado_por),
    c.ventas,
    csvEuros(c.cobrado_centimos),
    csvEuros(c.devuelto_centimos),
    csvEuros(c.neto_centimos),
    csvEuros(c.resumen.por_metodo.efectivo.neto_centimos),
    csvEuros(c.resumen.por_metodo.tarjeta.neto_centimos),
    csvEuros(c.resumen.por_metodo.otro.neto_centimos),
    c.resumen.eventos ? csvEuros(c.resumen.eventos.neto_centimos) : '',
    csvEuros(c.apertura_centimos ?? null),
    csvEuros(c.movimientos_centimos ?? null),
    csvEuros(c.efectivo_contado_centimos),
    csvEuros(c.descuadre_centimos),
    csvEuros(c.fondo_siguiente_centimos ?? null),
    csvEuros(c.descuentos_centimos),
    c.resumen.anuladas,
    csvEuros(c.resumen.anuladas_centimos),
    c.notas ?? '',
  ]);
  saveCsv(`cierres-la-alameda-${isoDate(new Date())}`, toCsv(header, rows));
}

/** Una tabla del informe tal cual se ve. */
export function downloadTablaCsv(nombreArchivo: string, header: string[], rows: (string | number)[][]) {
  saveCsv(nombreArchivo, toCsv(header, rows));
}
