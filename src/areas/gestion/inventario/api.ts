import { supabase } from '@/plataforma/lib/supabase';
import { translateTicketError, ticketErrorCode } from '@/plataforma/lib/ticketErrors';
import type {
  AvisosInventario,
  CambiosAjustes,
  ControlEntradas,
  EntradaDetalle,
  EntradaResultado,
  FacturaMercancia,
  LineaEntradaFactura,
  FichaIngrediente,
  IngredienteAjustes,
  MotivoBaja,
  ProductoBaja,
  ResultadoBajaProducto,
  MotivoEntrada,
  EventoApuntado,
  EventoParaApuntar,
  EventoPendiente,
  RecuentoActual,
  RecuentoHistorial,
  RecuentoRevision,
  RestaEvento,
  StockIngrediente,
} from '@/areas/gestion/inventario/types';

// Llamadas de Inventario (docs/gestion/INVENTARIO.md). Funciones de 20261221120000_gestion_inventario_base.sql.
// Las tablas no se leen directamente: todo pasa por funciones (los euros solo llegan al admin).

type Resultado<T> = { data: T | null; error: string | null; codigo?: string | null };

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Resultado<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { data: null, error: translateTicketError(error), codigo: ticketErrorCode(error) };
  return { data: data as T, error: null };
}

/** Id de una baja o una entrada: lo genera el navegador para que un doble toque no la registre dos veces. */
export function nuevoId(): string {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------------------------------------------------------------------
// Camarero y admin
// ---------------------------------------------------------------------

export const fetchStock = () => rpc<StockIngrediente[]>('inventario_stock');

export const registrarBaja = (datos: {
  id: string;
  insumoId: number;
  cantidad: number;
  motivo: MotivoBaja;
  cantidadTexto: string | null;
  nota: string | null;
}) =>
  rpc<{ id: number; repetido: boolean; stock?: number }>('inventario_registrar_baja', {
    p_id: datos.id,
    p_insumo_id: datos.insumoId,
    p_cantidad: datos.cantidad,
    p_motivo: datos.motivo,
    p_cantidad_texto: datos.cantidadTexto,
    p_nota: datos.nota,
  });

// ---------------------------------------------------------------------
// Solo admin
// ---------------------------------------------------------------------

export const fetchIngredientesAjustes = () => rpc<IngredienteAjustes[]>('admin_inventario_ingredientes');

export const guardarAjustes = (ids: number[], cambios: CambiosAjustes) =>
  rpc<IngredienteAjustes[]>('admin_inventario_ajustes', { p_ids: ids, p_datos: cambios });

export interface LineaEntrada {
  insumo_id: number;
  cantidad: number;
  unidad: 'formato' | 'base';
  cantidad_texto: string | null;
}

export const registrarEntradaSinFactura = (datos: {
  id: string;
  motivo: MotivoEntrada;
  recepcionAt: string;
  lineas: LineaEntrada[];
  notas: string | null;
}) =>
  rpc<{ id: string; repetido: boolean; lineas?: number }>('admin_inventario_entrada_sin_factura', {
    p_id: datos.id,
    p_motivo: datos.motivo,
    p_recepcion_at: datos.recepcionAt,
    p_lineas: datos.lineas,
    p_notas: datos.notas,
  });

export const fetchFicha = (insumoId: number) => rpc<FichaIngrediente>('admin_inventario_movimientos', { p_insumo_id: insumoId });

export const anularMovimiento = (movimientoId: number, motivo: string) =>
  rpc<{ anulados: number; entrada_id: string | null }>('admin_inventario_anular', { p_movimiento_id: movimientoId, p_motivo: motivo });

// ---------------------------------------------------------------------
// Catálogo desde Excel (INV2, 20261222120000_gestion_inventario_catalogo.sql)
// ---------------------------------------------------------------------

export const fetchEmparejamientos = () => rpc<{ nombre_excel: string; insumo_id: number }[]>('admin_inventario_emparejamientos');

export interface FilaEnvioCatalogo {
  fila: number;
  nombre: string;
  categoria: string | null;
  unidad_base: string;
  cantidad_formato: number | null;
  formato: string | null;
  precio: number | null;
  insumo_id: number | null;
  controlar: boolean;
}

export interface InformeCatalogo {
  total: number;
  nuevos: { fila: number; nombre: string; categoria: string | null; unidad_base: string; cantidad_formato: number; precio: number; controlar: boolean }[];
  emparejados: number;
  encender: number;
  avisos: { fila: number; nombre: string; motivo: string }[];
  errores: { fila: number; nombre: string | null; motivo: string }[];
  aplicada: boolean;
  importacion_id?: string;
}

export const importarCatalogo = (archivo: string, filas: FilaEnvioCatalogo[], confirmar: boolean) =>
  rpc<InformeCatalogo>('admin_inventario_importar_catalogo', { p_archivo: archivo, p_filas: filas, p_confirmar: confirmar });

// ---------------------------------------------------------------------
// Recuentos (INV3, 20261225120000_gestion_inventario_recuentos.sql)
// ---------------------------------------------------------------------

/** Empieza un recuento (todo, o por categorías y ubicaciones). Doble toque con el mismo id = el mismo recuento. */
export const abrirRecuento = (id: string, categorias: string[], ubicaciones: string[]) =>
  rpc<RecuentoActual>('inventario_recuento_abrir', {
    p_id: id,
    p_categorias: categorias.length ? categorias : null,
    p_ubicaciones: ubicaciones.length ? ubicaciones : null,
  });

/** El recuento abierto o por revisar, a ciegas. null si no hay ninguno. */
export const fetchRecuentoActual = () => rpc<RecuentoActual | null>('inventario_recuento_actual');

export const guardarContado = (recuentoId: string, insumoId: number, contado: number, texto: string | null) =>
  rpc<{ insumo_id: number; contado: number }>('inventario_recuento_guardar', {
    p_recuento_id: recuentoId,
    p_insumo_id: insumoId,
    p_contado: contado,
    p_contado_texto: texto,
  });

export const terminarRecuento = (recuentoId: string) => rpc<RecuentoActual>('inventario_recuento_terminar', { p_recuento_id: recuentoId });

export const fetchRevision = (recuentoId: string) => rpc<RecuentoRevision>('admin_inventario_recuento', { p_recuento_id: recuentoId });

export const volverAContar = (recuentoId: string, insumos: number[]) =>
  rpc<RecuentoRevision>('admin_inventario_recuento_volver_a_contar', { p_recuento_id: recuentoId, p_insumos: insumos });

export const quitarDelRecuento = (recuentoId: string, insumos: number[]) =>
  rpc<RecuentoRevision>('admin_inventario_recuento_quitar', { p_recuento_id: recuentoId, p_insumos: insumos });

export const confirmarRecuento = (recuentoId: string) => rpc<RecuentoRevision>('admin_inventario_recuento_confirmar', { p_recuento_id: recuentoId });

export const descartarRecuento = (recuentoId: string, motivo: string) =>
  rpc<{ id: string; estado: string }>('admin_inventario_recuento_descartar', { p_recuento_id: recuentoId, p_motivo: motivo });

/** Líneas cobradas que no pudieron restar stock (INV4: el cobro siguió). */
export const fetchIncidencias = () =>
  rpc<{ id: number; creado_at: string; nombre: string | null; error: string; sale_id: string | null }[]>('admin_inventario_incidencias');

export const fetchRecuentos = () => rpc<RecuentoHistorial[]>('admin_inventario_recuentos');

export interface FilaEnvioStock {
  fila: number;
  hoja: string;
  nombre: string;
  insumo_id: number | null;
  valor: number | null;
  se_cuenta_en: 'unidades' | 'envases' | 'botellas';
  ml_botella?: number | null;
}

export interface InformeStock {
  total: number;
  lineas: {
    fila: number;
    hoja: string;
    insumo_id: number;
    nombre: string;
    unidad_base: string;
    cantidad_formato: number;
    formato: string | null;
    valor: number;
    se_cuenta_en: string;
    contado: number;
    texto: string;
  }[];
  avisos: { fila: number; hoja: string | null; nombre: string; motivo: string }[];
  errores: { fila: number; hoja: string | null; nombre: string | null; motivo: string }[];
  empezado_at: string;
  aplicada: boolean;
  recuento_id?: string;
}

/** Importa el stock del Excel: crea un recuento por revisar (no cambia nada hasta confirmarlo). */
export const importarStock = (archivo: string, filas: FilaEnvioStock[], empezadoAt: string | null, confirmar: boolean) =>
  rpc<InformeStock>('admin_inventario_importar_stock', { p_archivo: archivo, p_filas: filas, p_empezado_at: empezadoAt, p_confirmar: confirmar });

// ---------------------------------------------------------------------
// Contenido de los eventos (INV4b, 20261227120000_gestion_inventario_eventos.sql)
// ---------------------------------------------------------------------

export const fetchEventosInventario = () => rpc<{ pendientes: EventoPendiente[]; apuntados: EventoApuntado[] }>('admin_inventario_eventos');

export const fetchEventoParaApuntar = (eventoId: string) => rpc<EventoParaApuntar>('admin_inventario_evento', { p_evento_id: eventoId });

/** Ver qué resta (confirmar = false) o apuntarlo. Productos por receta; ingredientes en unidad base. */
export const apuntarEvento = (datos: {
  id: string;
  eventoId: string;
  finAt: string;
  productos: { product_id: number; cantidad: number }[];
  ingredientes: { insumo_id: number; cantidad: number }[];
  sinConsumo: boolean;
  confirmar: boolean;
}) =>
  rpc<RestaEvento>('admin_inventario_evento_apuntar', {
    p_id: datos.id,
    p_evento_id: datos.eventoId,
    p_fin_at: datos.finAt,
    p_productos: datos.productos,
    p_ingredientes: datos.ingredientes,
    p_sin_consumo: datos.sinConsumo,
    p_confirmar: datos.confirmar,
  });

export const anularApunteEvento = (apunteId: string, motivo: string) =>
  rpc<{ anulados: number }>('admin_inventario_evento_anular', { p_apunte_id: apunteId, p_motivo: motivo });

// ---------------------------------------------------------------------
// Entrada con factura (INV5a, 20261228120000_gestion_inventario_entradas.sql)
// ---------------------------------------------------------------------

/** Facturas de mercancía para elegir (camarero y admin): últimos 14 días y las que aún no tienen entrada. */
export const fetchFacturasMercancia = () => rpc<FacturaMercancia[]>('inventario_facturas');

export const fetchFacturaMercancia = (gastoId: string) => rpc<FacturaMercancia>('inventario_factura', { p_gasto_id: gastoId });

/** Apunta la entrada (o, con vista, solo dice qué sumaría y qué precios cambiaría). */
export const registrarEntradaConFactura = (datos: {
  id: string;
  gastoId: string;
  recepcionAt: string;
  lineas: LineaEntradaFactura[];
  notas: string | null;
  vista?: boolean;
  otraEntrega?: boolean;
}) =>
  rpc<EntradaResultado>('inventario_entrada_con_factura', {
    p_id: datos.id,
    p_gasto_id: datos.gastoId,
    p_recepcion_at: datos.recepcionAt,
    p_lineas: datos.lineas,
    p_notas: datos.notas,
    p_vista: datos.vista ?? false,
    p_otra_entrega: datos.otraEntrega ?? false,
  });

export const fetchControlEntradas = (dias = 60) => rpc<ControlEntradas>('admin_inventario_entradas', { p_dias: dias });

export const fetchEntrada = (entradaId: string) => rpc<EntradaDetalle>('admin_inventario_entrada', { p_entrada_id: entradaId });

export const corregirLineaEntrada = (lineaId: number, cantidadBase: number, motivo: string, cantidadTexto: string | null) =>
  rpc<{ antes: number; ahora: number; diferencia: number }>('admin_inventario_entrada_corregir', {
    p_linea_id: lineaId,
    p_cantidad_base: cantidadBase,
    p_motivo: motivo,
    p_cantidad_texto: cantidadTexto,
  });

export const anularEntrada = (entradaId: string, motivo: string) =>
  rpc<{ entrada_id: string; precio_no_se_deshace: boolean }>('admin_inventario_entrada_anular', { p_entrada_id: entradaId, p_motivo: motivo });

// Cobertura y avisos (INV6, 20261230120000_gestion_inventario_cobertura.sql)
export const fetchAvisos = () => rpc<AvisosInventario>('admin_inventario_avisos');

// Baja por producto (INV7): resta la receta del producto, sin cobrar. p_vista = solo enseña qué restaría.
export const fetchProductosBaja = () => rpc<ProductoBaja[]>('inventario_productos_baja');

export const registrarBajaProducto = (datos: { id: string; productId: number; cantidad: number; motivo: MotivoBaja; nota: string | null; vista: boolean }) =>
  rpc<ResultadoBajaProducto>('inventario_registrar_baja_producto', {
    p_id: datos.id,
    p_product_id: datos.productId,
    p_cantidad: datos.cantidad,
    p_motivo: datos.motivo,
    p_nota: datos.nota,
    p_vista: datos.vista,
  });
