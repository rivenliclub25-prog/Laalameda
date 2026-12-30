import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError, ticketErrorCode } from '@/plataforma/lib/ticketErrors';
import type { DatosFacturaRapida, DatosGasto, DatosNomina, FormaPago, Gasto, GastoDeHoy, GastoPorRepartir, OpcionesGasto, Persona, Proveedor, Zona, ResultadoFacturaRapida, ZonaPersonal } from '@/areas/gestion/gastos/types';

// Llamadas de Gastos (docs/gestion/GASTOS.md). Funciones de 20261202150000_gestion_gastos.sql y
// 20261202170000_gestion_gastos_caja.sql. Las fotos van al bucket privado «facturas».

const BUCKET = 'facturas';

/** Id del gasto: lo genera el navegador antes de subir la foto (ruta y «doble toque = un gasto»). */
export function nuevoIdGasto(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

type Resultado<T> = { data: T | null; error: string | null; codigo?: string | null };

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Resultado<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error), codigo: ticketErrorCode(error) };
  return { data: data as T, error: null };
}

// ---------------------------------------------------------------------
// Formulario (camarero y admin)
// ---------------------------------------------------------------------

export const fetchOpcionesGasto = () => rpc<OpcionesGasto>('gastos_opciones');

export const fetchMisGastosHoy = () => rpc<GastoDeHoy[]>('mis_gastos_hoy');

/** Un archivo listo para subir: la foto ya reducida o un PDF. */
export interface ArchivoParaSubir {
  blob: Blob;
  extension: 'jpg' | 'png' | 'webp' | 'pdf';
  tipo: string;
}

/** Ruta en el bucket: AAAA/MM/<id del gasto>/<n>.<ext> (la comprueba la base de datos). */
export function rutaArchivo(gastoId: string, n: number, extension: string, fecha = new Date()): string {
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  return `${fecha.getFullYear()}/${mes}/${gastoId}/${n}.${extension}`;
}

/**
 * Sube los archivos de un gasto. Si un reintento encuentra el archivo ya subido (la respuesta se perdió),
 * se da por bueno: la base de datos comprueba después que existe y que es de quien lo subió.
 */
export async function subirArchivos(
  gastoId: string,
  archivos: ArchivoParaSubir[],
  fecha: Date
): Promise<{ rutas: string[] | null; error: string | null }> {
  const rutas: string[] = [];
  for (let i = 0; i < archivos.length; i++) {
    const a = archivos[i];
    const ruta = rutaArchivo(gastoId, i + 1, a.extension, fecha);
    const { error } = await supabase.storage.from(BUCKET).upload(ruta, a.blob, { contentType: a.tipo, upsert: false });
    if (error && !/exist|duplicate/i.test(error.message)) {
      console.error('[gastos] Error al subir', error);
      const texto = /size|large|grande/i.test(error.message)
        ? 'El archivo es demasiado grande (máximo 10 MB).'
        : /fetch|network/i.test(error.message)
          ? 'No hemos podido subir la foto: revisa la conexión e inténtalo otra vez.'
          : 'No se ha podido subir la foto. Inténtalo otra vez.';
      return { rutas: null, error: texto };
    }
    rutas.push(ruta);
  }
  return { rutas, error: null };
}

interface RespuestaRegistro {
  id: string;
  estado: string;
  repetido: boolean;
}

export const registrarGasto = (id: string, datos: DatosGasto, rutas: string[]) =>
  rpc<RespuestaRegistro>('registrar_gasto', { p_id: id, p_datos: datos, p_archivos: rutas.map((ruta) => ({ ruta })) });

/** Desde el TPV: crea el gasto y la salida de caja a la vez (G-D2). */
export const pagarGastoConCaja = (id: string, datos: DatosGasto, rutas: string[]) =>
  rpc<RespuestaRegistro>('pos_pagar_gasto_caja', { p_id: id, p_datos: datos, p_archivos: rutas.map((ruta) => ({ ruta })) });

// ---------------------------------------------------------------------
// Panel → Gastos (solo admins)
// ---------------------------------------------------------------------

export const fetchGastos = (desde: string, hasta: string) => rpc<Gasto[]>('admin_gastos_listar', { p_desde: desde, p_hasta: hasta });

export const fetchGasto = (id: string) => rpc<Gasto>('admin_gasto_detalle', { p_id: id });

export interface LineaReparto {
  categoria_id: string;
  zona: Zona;
  descripcion: string | null;
  importe_centimos: number;
}

export const repartirGasto = (id: string, lineas: LineaReparto[]) => rpc<Gasto>('admin_repartir_gasto', { p_id: id, p_lineas: lineas });

// El personal también reparte (INV5b, 20261229120000_gestion_gastos_reparto_personal.sql).
export const fetchPorRepartir = () => rpc<GastoPorRepartir[]>('gastos_por_repartir');
export const repartirGastoPersonal = (id: string, lineas: LineaReparto[]) =>
  rpc<{ id: string; estado: 'completo' }>('repartir_gasto', { p_id: id, p_lineas: lineas });

export const corregirGasto = (id: string, datos: Partial<DatosGasto>) => rpc<Gasto>('admin_corregir_gasto', { p_id: id, p_datos: datos });

export const marcarPagado = (id: string, metodo: string, fecha: string | null) =>
  rpc<Gasto>('admin_marcar_pagado', { p_id: id, p_metodo: metodo, p_fecha: fecha });

/** Un gasto pendiente que se paga hoy con el efectivo de la caja: crea la salida de caja (admins). */
export const pagarPendienteConCaja = (id: string) => rpc<Gasto>('admin_pagar_gasto_caja', { p_id: id });

export const anularGasto = (id: string, motivo: string) => rpc<Gasto>('admin_anular_gasto', { p_id: id, p_motivo: motivo });

export const fetchProveedores = () => rpc<Proveedor[]>('admin_proveedores');

export const guardarProveedor = (p: { id: string | null; nombre: string; documento: string | null; notas: string | null; activo: boolean }) =>
  rpc<Proveedor[]>('admin_guardar_proveedor', {
    p_id: p.id,
    p_nombre: p.nombre,
    p_documento: p.documento,
    p_notas: p.notas,
    p_activo: p.activo,
  });

export const guardarCategoria = (c: { id: string | null; nombre: string; tipo_id: string; fijo: boolean; zona_defecto: Zona | null; activa: boolean }) =>
  rpc<OpcionesGasto>('admin_guardar_categoria', {
    p_id: c.id,
    p_nombre: c.nombre,
    p_tipo_id: c.tipo_id,
    p_fijo: c.fijo,
    p_zona_defecto: c.zona_defecto,
    p_activa: c.activa,
  });

// Personal y nóminas (G1b, 20261203120000_gestion_gastos_personal.sql)

export const fetchPersonal = () => rpc<Persona[]>('admin_personal');

export const guardarPersona = (p: {
  id: string | null;
  nombre: string;
  zona: ZonaPersonal;
  forma_pago: FormaPago;
  importe_centimos: number;
  activo: boolean;
  notas: string | null;
}) =>
  rpc<Persona[]>('admin_guardar_personal', {
    p_id: p.id,
    p_nombre: p.nombre,
    p_zona: p.zona,
    p_forma_pago: p.forma_pago,
    p_importe_centimos: p.importe_centimos,
    p_activo: p.activo,
    p_notas: p.notas,
  });

export const registrarNomina = (id: string, datos: DatosNomina, rutas: string[]) =>
  rpc<Gasto>('admin_registrar_nomina', { p_id: id, p_datos: datos, p_archivos: rutas.map((ruta) => ({ ruta })) });

export const fetchEspacio = () => rpc<{ archivos: number; bytes: number }>('admin_gastos_espacio');

/** Enlaces temporales a las fotos (solo admins). `segundos`: cuánto valen. */
export async function enlacesTemporales(rutas: string[], segundos = 3600): Promise<Record<string, string>> {
  if (rutas.length === 0) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(rutas, segundos);
  if (error || !data) {
    console.error('[gastos] Enlaces de las fotos', error);
    return {};
  }
  const out: Record<string, string> = {};
  for (const d of data) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}

/** Factura rápida (G2a): gasto + reparto + entrada de mercancía (y salida de caja), en una sola transacción. */
export const registrarFacturaRapida = (id: string, datos: DatosFacturaRapida, rutas: string[], entradaId: string) =>
  rpc<ResultadoFacturaRapida>('registrar_factura_rapida', {
    p_id: id,
    p_datos: datos,
    p_archivos: rutas.map((ruta) => ({ ruta })),
    p_entrada_id: entradaId,
  });
