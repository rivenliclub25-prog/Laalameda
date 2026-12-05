// Tipos del módulo Gastos (docs/gestion/GASTOS.md). Funciones de 20261202150000_gestion_gastos.sql.

export type Zona = 'barra' | 'cocina' | 'general' | 'personal';
export type Documento = 'factura' | 'cuenta_cobro';
export type MetodoPago = 'tarjeta' | 'transferencia' | 'domiciliacion' | 'efectivo_fuera' | 'efectivo_caja' | 'pendiente';
export type Origen = 'bar' | 'respaldo';
export type EstadoGasto = 'por_repartir' | 'completo' | 'anulado';

export const ZONAS: Record<Zona, string> = {
  barra: 'Barra',
  cocina: 'Cocina',
  general: 'General',
  personal: 'Personal',
};

export const DOCUMENTOS: Record<Documento, string> = {
  factura: 'Factura',
  cuenta_cobro: 'Cuenta de cobro',
};

export const METODOS_PAGO: Record<MetodoPago, string> = {
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  domiciliacion: 'Domiciliación',
  efectivo_fuera: 'Efectivo (fuera de la caja)',
  efectivo_caja: 'Efectivo de la caja',
  pendiente: 'Pendiente de pagar',
};

/** Lo que se elige en el formulario (el efectivo de la caja va por el TPV). */
export const METODOS_FORMULARIO: MetodoPago[] = ['tarjeta', 'transferencia', 'domiciliacion', 'efectivo_fuera', 'pendiente'];

export const ORIGENES: Record<Origen, string> = { bar: 'Del bar', respaldo: 'Respaldo' };

export const ESTADOS: Record<EstadoGasto, string> = {
  por_repartir: 'Por repartir',
  completo: 'Completo',
  anulado: 'Anulado',
};

export interface TipoGasto {
  id: string;
  nombre: string;
}

export interface CategoriaGasto {
  id: string;
  nombre: string;
  tipo_id: string;
  fijo: boolean;
  /** null = hay que elegir la zona */
  zona_defecto: Zona | null;
  solo_admin: boolean;
  activa: boolean;
  orden: number;
}

export interface ProveedorCorto {
  id: string;
  nombre: string;
}

export interface OpcionesGasto {
  es_admin: boolean;
  tipos: TipoGasto[];
  categorias: CategoriaGasto[];
  proveedores: ProveedorCorto[];
}

/** Lo que manda el formulario. */
export interface DatosGasto {
  documento: Documento;
  fecha: string;
  proveedor: string;
  proveedor_documento?: string | null;
  numero?: string | null;
  concepto?: string | null;
  total_centimos: number;
  iva_centimos?: number | null;
  metodo_pago: MetodoPago;
  origen: Origen;
  notas?: string | null;
  lineas: { categoria_id: string; zona?: Zona | null; descripcion?: string | null }[];
  confirmar_repetido?: boolean;
}

export interface GastoDeHoy {
  id: string;
  documento: Documento;
  fecha: string;
  proveedor: string;
  total_centimos: number;
  metodo_pago: MetodoPago;
  estado: EstadoGasto;
  creado_at: string;
  categorias: string[] | null;
  archivos: number;
}

export interface LineaGasto {
  id: string;
  categoria_id: string;
  categoria: string;
  tipo_id: string;
  fijo: boolean;
  zona: Zona;
  descripcion: string | null;
  /** null mientras está por repartir */
  importe_centimos: number | null;
}

export interface ArchivoGasto {
  ruta: string;
  tipo: string;
  bytes: number | null;
}

export interface EventoGasto {
  tipo: 'creado' | 'repartido' | 'corregido' | 'pagado' | 'anulado';
  at: string;
  detalle: Record<string, unknown> | null;
  actor_nombre: string | null;
}

export interface Gasto {
  id: string;
  documento: Documento;
  fecha: string;
  proveedor_id: string;
  proveedor: string;
  proveedor_documento: string | null;
  numero: string | null;
  concepto: string | null;
  total_centimos: number;
  iva_centimos: number | null;
  metodo_pago: MetodoPago;
  origen: Origen;
  pagado_at: string | null;
  estado: EstadoGasto;
  notas: string | null;
  creado_por: string | null;
  creado_por_nombre: string | null;
  creado_at: string;
  anulado_at: string | null;
  motivo_anulacion: string | null;
  caja_movimiento_id?: string | null;
  caja_jornada?: string | null;
  lineas: LineaGasto[];
  archivos: ArchivoGasto[];
  eventos: EventoGasto[] | null;
}

export interface Proveedor {
  id: string;
  nombre: string;
  documento_identidad: string | null;
  notas: string | null;
  activo: boolean;
  gastos: number;
}
