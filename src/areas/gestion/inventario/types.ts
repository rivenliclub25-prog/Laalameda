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
  estado: EstadoStock;
  movimientos: number;
  ultimo_movimiento_at: string | null;
  valor_centimos: number | null;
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
  anula_id: number | null;
  anulado: boolean;
  anulable: boolean;
}

export interface FichaIngrediente {
  ingrediente: StockIngrediente | null;
  movimientos: Movimiento[];
}

export type MotivoBaja = 'rotura' | 'caducado' | 'consumo_personal' | 'invitacion' | 'otro';
export type MotivoEntrada = 'regalo' | 'traspaso' | 'otro';

export const MOTIVOS_BAJA: { id: MotivoBaja; label: string }[] = [
  { id: 'rotura', label: 'Rotura' },
  { id: 'caducado', label: 'Caducado' },
  { id: 'consumo_personal', label: 'Consumo del personal' },
  { id: 'invitacion', label: 'Invitación' },
  { id: 'otro', label: 'Otro' },
];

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
  ajuste: 'Ajuste',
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
  if (tipo === 'baja') return MOTIVOS_BAJA.find((m) => m.id === motivo)?.label ?? motivo;
  if (tipo === 'entrada_sin_factura') return MOTIVOS_ENTRADA.find((m) => m.id === motivo)?.label ?? motivo;
  return motivo;
}
