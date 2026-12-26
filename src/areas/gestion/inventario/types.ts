// Tipos de Inventario (docs/gestion/INVENTARIO.md). Las cantidades van siempre en unidad base (ml, g, ud).

export type UnidadBase = 'ml' | 'g' | 'ud';

/** Estado de un ingrediente en la lista de stock. «bajo» llega con la cobertura (INV6). */
export type EstadoStock = 'bien' | 'bajo' | 'negativo' | 'sin_contar';

export type TipoArticulo = 'mercancia' | 'consumible' | 'menaje';

/** Lo que sabe la lista de stock de cada ingrediente controlado. valor_centimos solo llega al admin. */
export interface StockIngrediente {
  id: number;
  nombre: string;
  categoria: string | null;
  proveedor: string | null;
  formato: string | null;
  cantidad_formato: number;
  unidad_base: UnidadBase;
  ubicacion: string | null;
  tipo_articulo: TipoArticulo;
  activo: boolean;
  stock: number;
  contado: boolean;
  /** Hora del último recuento confirmado (INV3). */
  ultimo_recuento_at: string | null;
  estado: EstadoStock;
  movimientos: number;
  ultimo_movimiento_at: string | null;
  valor_centimos: number | null;
  /** Cobertura (INV6): jornadas con caja en los últimos 14 días, lo vendido por jornada y los días que quedan. */
  jornadas?: number;
  consumo_jornada?: number | null;
  /** null: sin ventas, pocas jornadas (menos de 3) o stock negativo. */
  dias?: number | null;
}

/** Un ingrediente con sus ajustes de inventario (pestaña Ajustes, solo admin). */
export interface IngredienteAjustes {
  id: number;
  nombre: string;
  categoria: string | null;
  proveedor: string | null;
  formato: string | null;
  cantidad_formato: number;
  unidad_base: UnidadBase;
  activo: boolean;
  controlar_stock: boolean;
  tipo_articulo: TipoArticulo;
  iva_defecto_pct: number | null;
  ubicacion: string | null;
  en_recetas: number;
  movimientos: number;
}

export type CambiosAjustes = Partial<Pick<IngredienteAjustes, 'controlar_stock' | 'tipo_articulo' | 'iva_defecto_pct' | 'ubicacion'>>;

export type TipoMovimiento =
  | 'venta'
  | 'devolucion'
  | 'entrada'
  | 'entrada_sin_factura'
  | 'baja'
  | 'evento'
  | 'anulacion'
  | 'ajuste'
  | 'produccion';

export interface Movimiento {
  id: number;
  tipo: TipoMovimiento;
  cantidad: number;
  cantidad_texto: string | null;
  efecto_at: string;
  creado_at: string;
  motivo: string | null;
  nota: string | null;
  actor_nombre: string | null;
  entrada_id: string | null;
  /** La factura de la entrada (INV5a), si la tiene. */
  gasto_id?: string | null;
  anula_id: number | null;
  anulado: boolean;
  anulable: boolean;
}

export interface FichaIngrediente {
  ingrediente: StockIngrediente | null;
  movimientos: Movimiento[];
  recuentos: { recuento_id: string; origen: OrigenRecuento; empezado_at: string; contado: number; contado_texto: string | null; esperado: number | null }[];
}

// ---------------------------------------------------------------------
// Recuentos (INV3, INVENTARIO.md §6)
// ---------------------------------------------------------------------

export type EstadoRecuento = 'abierto' | 'pendiente' | 'confirmado' | 'descartado';
export type OrigenRecuento = 'manual' | 'importacion';

export interface Recuento {
  id: string;
  origen: OrigenRecuento;
  estado: EstadoRecuento;
  empezado_at: string;
  filtro: { categorias?: string[]; ubicaciones?: string[] };
  abierto_por_nombre: string | null;
  terminado_at: string | null;
  confirmado_at: string | null;
  confirmado_por_nombre: string | null;
  descartado_at: string | null;
  descartado_motivo: string | null;
  lineas: number;
  contadas: number;
}

/** Lo que ve quien cuenta: nunca lo esperado (INV-D22). */
export interface LineaCiega {
  insumo_id: number;
  nombre: string;
  categoria: string | null;
  ubicacion: string | null;
  formato: string | null;
  cantidad_formato: number;
  unidad_base: UnidadBase;
  contado: number | null;
  contado_texto: string | null;
  volver_a_contar: boolean;
  contado_por_nombre: string | null;
}

export interface RecuentoActual {
  recuento: Recuento;
  lineas: LineaCiega[];
}

/** Lo que revisa el admin: lo esperado, la diferencia y la pérdida (INV-D5, INV-D6). */
export interface LineaRevision extends LineaCiega {
  contado_at: string | null;
  base_at: string | null;
  esperado: number;
  esperado_al_confirmar: number | null;
  diferencia: number | null;
  bajas: number;
  sin_explicar: number | null;
  consumo: number;
  merma_pct: number | null;
  aviso: boolean;
  valor_sin_explicar_centimos: number | null;
  valor_perdida_centimos: number | null;
}

export interface RecuentoRevision {
  recuento: Recuento;
  lineas: LineaRevision[];
}

export interface RecuentoHistorial extends Recuento {
  valor_sin_explicar_centimos?: number | null;
  valor_perdida_centimos?: number | null;
  avisos?: number;
}

export const ESTADOS_RECUENTO: Record<EstadoRecuento, { label: string; clase: string }> = {
  abierto: { label: 'Contando', clase: 'bg-sky-100 text-sky-900' },
  pendiente: { label: 'Por revisar', clase: 'bg-amber-100 text-amber-900' },
  confirmado: { label: 'Confirmado', clase: 'bg-emerald-100 text-emerald-800' },
  descartado: { label: 'Descartado', clase: 'bg-carbon/10 text-carbon/70' },
};

/** Merma real por encima de la cual se avisa (INV-D6). */
export const AVISO_MERMA_PCT = 3;

export type MotivoBaja = 'rotura' | 'caducado' | 'consumo_personal' | 'invitacion' | 'reposicion' | 'otro';
export type MotivoEntrada = 'regalo' | 'traspaso' | 'otro';

/** Motivos de la baja por ingrediente. «Reposición» va solo en la baja por producto (MOTIVOS_BAJA_PRODUCTO). */
export const MOTIVOS_BAJA: { id: MotivoBaja; label: string }[] = [
  { id: 'rotura', label: 'Rotura' },
  { id: 'caducado', label: 'Caducado' },
  { id: 'consumo_personal', label: 'Consumo del personal' },
  { id: 'invitacion', label: 'Invitación' },
  { id: 'otro', label: 'Otro' },
];

/** Baja por producto (INV7): el bar no devuelve dinero; si un producto sale mal, se da otro y sale del stock como «Reposición». */
export const MOTIVOS_BAJA_PRODUCTO: { id: MotivoBaja; label: string }[] = [
  { id: 'reposicion', label: 'Reposición (producto en mal estado)' },
  { id: 'invitacion', label: 'Invitación' },
  { id: 'consumo_personal', label: 'Consumo del personal' },
  { id: 'rotura', label: 'Rotura' },
  { id: 'caducado', label: 'Caducado' },
  { id: 'otro', label: 'Otro' },
];

/** Producto de la carta que se puede dar de baja (tiene algún ingrediente con «Controlar stock»). */
export interface ProductoBaja {
  id: number;
  nombre: string;
  categoria: string;
}

export interface ResultadoBajaProducto {
  creado: boolean;
  vista?: boolean;
  lineas: { insumo_id: number; nombre: string; unidad_base: UnidadBase; cantidad: number }[];
}

export const MOTIVOS_ENTRADA: { id: MotivoEntrada; label: string }[] = [
  { id: 'regalo', label: 'Regalo del proveedor' },
  { id: 'traspaso', label: 'Traspaso' },
  { id: 'otro', label: 'Otro' },
];

export const TIPOS_MOVIMIENTO: Record<TipoMovimiento, string> = {
  venta: 'Venta',
  devolucion: 'Devolución',
  entrada: 'Entrada de mercancía',
  entrada_sin_factura: 'Entrada sin factura',
  baja: 'Baja',
  evento: 'Evento',
  anulacion: 'Anulación',
  ajuste: 'Corrección',
  produccion: 'Producción',
};

export const TIPOS_ARTICULO: { id: TipoArticulo; label: string }[] = [
  { id: 'mercancia', label: 'Mercancía' },
  { id: 'consumible', label: 'Consumible' },
  { id: 'menaje', label: 'Menaje' },
];

/** IVA por defecto de un ingrediente (INV-D17): el que se usa si la factura no lo trae. */
export const IVAS = [0, 4, 5, 10, 21] as const;

export const ESTADOS_STOCK: Record<EstadoStock, { label: string; clase: string }> = {
  bien: { label: 'Bien', clase: 'bg-emerald-100 text-emerald-800' },
  bajo: { label: 'Bajo', clase: 'bg-amber-100 text-amber-900' },
  negativo: { label: 'Negativo', clase: 'bg-red-100 text-red-800' },
  sin_contar: { label: 'Sin contar', clase: 'bg-carbon/10 text-carbon/70' },
};

/** Texto del motivo de una baja o entrada, para la ficha. */
export function etiquetaMotivo(tipo: TipoMovimiento, motivo: string | null): string | null {
  if (!motivo) return null;
  if (tipo === 'baja') return MOTIVOS_BAJA_PRODUCTO.find((m) => m.id === motivo)?.label ?? motivo;
  if (tipo === 'entrada_sin_factura') return MOTIVOS_ENTRADA.find((m) => m.id === motivo)?.label ?? motivo;
  return motivo;
}

// ---------------------------------------------------------------------
// Contenido de los eventos (INV4b): resta al terminar, con lo que se sirvió
// ---------------------------------------------------------------------

export interface EventoPendiente {
  id: string;
  nombre: string;
  fecha: string;
  hora_inicio: string | null;
  personas: number | null;
  estado: string;
  lineas: number;
}

export interface EventoApuntado {
  apunte_id: string;
  evento_id: string;
  nombre: string;
  fecha: string;
  fin_at: string;
  sin_consumo: boolean;
  apuntado_at: string;
  apuntado_por_nombre: string | null;
  movimientos: number;
}

export interface EventoParaApuntar {
  evento: { id: string; nombre: string; fecha: string; hora_inicio: string | null; personas: number | null; estado: string; inicio_at: string };
  acordado: { id: string; product_id: number | null; concepto: string | null; cantidad: number; nombre: string; con_receta: boolean }[];
  apunte: { id: string; fin_at: string; sin_consumo: boolean } | null;
}

export interface RestaEvento {
  resta: { insumo_id: number; nombre: string; unidad_base: UnidadBase; cantidad_formato: number; formato: string | null; cantidad: number }[];
  sin_receta: string[];
  aplicada: boolean;
  repetido?: boolean;
  apunte_id?: string;
  movimientos?: number;
}

// ---------------------------------------------------------------------
// Entrada con factura (INV5a): la mercancía de una factura de Gastos entra cuando se recibe
// ---------------------------------------------------------------------

/** Una factura de mercancía para elegir (inventario_facturas). */
export interface FacturaMercancia {
  id: string;
  fecha: string;
  documento: string;
  numero: string | null;
  estado: string;
  proveedor: string | null;
  total_centimos: number;
  iva_centimos: number | null;
  categorias: string[];
  /** Entradas activas que ya la usan (una segunda es «otra entrega»). */
  entradas: number;
}

/** Línea que se manda: cantidad (en envases o en unidad base) y, si se quiere, su importe. */
export interface LineaEntradaFactura {
  insumo_id: number;
  cantidad: number;
  unidad: 'formato' | 'base';
  cantidad_texto: string | null;
  importe_centimos?: number | null;
  con_iva?: boolean;
  actualizar_precio?: boolean;
}

/** Lo que suma y el precio que cambia, por línea (vista o resultado). */
export interface LineaEntradaResultado {
  insumo_id: number;
  nombre: string;
  unidad: UnidadBase;
  formato: string | null;
  cantidad_formato: number;
  cantidad_base: number;
  precio_anterior: number;
  precio_nuevo: number | null;
}

export interface EntradaResultado {
  id?: string;
  repetido?: boolean;
  vista?: boolean;
  entradas_previas?: number;
  lineas?: LineaEntradaResultado[];
}

/** Una entrada en la lista de control del admin. */
export interface EntradaResumen {
  id: string;
  gasto_id: string | null;
  motivo: MotivoEntrada | null;
  recepcion_at: string;
  estado: 'activa' | 'anulada';
  notas: string | null;
  creado_por_nombre: string | null;
  proveedor: string | null;
  numero: string | null;
  lineas: number;
  importe_centimos: number | null;
  precios: number;
}

export interface ControlEntradas {
  facturas_sin_entrada: FacturaMercancia[];
  entradas: EntradaResumen[];
}

/** Ficha de una entrada (admin): sus líneas, lo que siguen sumando y los precios que cambió. */
export interface EntradaDetalle {
  id: string;
  gasto_id: string | null;
  motivo: MotivoEntrada | null;
  recepcion_at: string;
  estado: 'activa' | 'anulada';
  notas: string | null;
  creado_por_nombre: string | null;
  anulada_por_nombre: string | null;
  anulada_at: string | null;
  anulada_motivo: string | null;
  factura: FacturaMercancia | null;
  lineas: {
    id: number;
    insumo_id: number;
    nombre: string;
    unidad: UnidadBase;
    formato: string | null;
    cantidad_formato: number;
    cantidad_base: number;
    cantidad_texto: string | null;
    vigente: number;
    importe_centimos: number | null;
    con_iva: boolean | null;
    precio_anterior: number | null;
    precio_nuevo: number | null;
  }[];
}

// ---------------------------------------------------------------------
// Cobertura y avisos (INV6, INVENTARIO.md §8 y §9)
// ---------------------------------------------------------------------

/** Con menos días que esto, el ingrediente sale «Bajo» (INV-D30). */
export const DIAS_AVISO = 5;
/** Con menos jornadas con caja en 14 días no se calcula la cobertura («Pocos datos»). */
export const MIN_JORNADAS = 3;

export interface AvisosInventario {
  jornadas: number;
  negativos: StockIngrediente[];
  bajos: StockIngrediente[];
  merma: { insumo_id: number; nombre: string; merma_pct: number; recuento_id: string; empezado_at: string; valor_perdida_centimos: number | null }[];
  sin_receta: { nombre: string; unidades: number; ultima: string }[];
  incidencias: { id: number; creado_at: string; nombre: string | null; error: string }[];
}
