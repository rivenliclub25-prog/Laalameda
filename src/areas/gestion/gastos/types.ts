// Tipos del módulo Gastos (docs/gestion/GASTOS.md). Funciones de 20261202150000_gestion_gastos.sql.

export type Zona = 'barra' | 'cocina' | 'general' | 'personal';
export type Documento = 'factura' | 'cuenta_cobro' | 'nomina';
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
  nomina: 'Recibo de nómina',
};

/** Lo que se elige en el formulario de gasto (la nómina va por su propio formulario, G1b). */
export const DOCUMENTOS_FORMULARIO: Documento[] = ['factura', 'cuenta_cobro'];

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
  /** Nóminas por hora (G1b) */
  horas?: number | null;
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
  /** null en las nóminas */
  proveedor_id: string | null;
  /** En una nómina, el nombre de la persona */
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
  /** Nóminas (G1b) */
  personal_id?: string | null;
  personal_nombre?: string | null;
  /** Primer día del mes trabajado */
  nomina_mes?: string | null;
  caja_jornada?: string | null;
  /** Inventario (INV5a): la factura tiene alguna línea de Mercancía (y no es una nómina). */
  es_mercancia?: boolean;
  /** Inventario (INV5a): cuántas entradas de mercancía activas la usan. Registrar la factura no suma stock. */
  entradas?: number;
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

// ---------------------------------------------------------------------
// Personal y nóminas (GASTOS.md §9, G1b)
// ---------------------------------------------------------------------

export type ZonaPersonal = 'barra' | 'cocina';
export type FormaPago = 'mes' | 'hora';

export const FORMAS_PAGO: Record<FormaPago, string> = { mes: 'Al mes', hora: 'Por hora' };

export interface Persona {
  id: string;
  nombre: string;
  zona: ZonaPersonal;
  forma_pago: FormaPago;
  /** Al mes: el importe mensual · por hora: la tarifa */
  importe_centimos: number;
  activo: boolean;
  notas: string | null;
  /** Mes de la última nómina registrada (AAAA-MM-01) */
  ultima_nomina: string | null;
}

export interface DatosNomina {
  personal_id: string;
  /** AAAA-MM */
  mes: string;
  horas?: number | null;
  importe_centimos: number;
  fecha: string;
  metodo_pago: MetodoPago;
  notas?: string | null;
  confirmar_repetido?: boolean;
}

/** Lo que propone el sistema: el importe al mes, o horas × tarifa (redondeado al céntimo). */
export const importePropuesto = (p: Pick<Persona, 'forma_pago' | 'importe_centimos'>, horas: number | null) =>
  p.forma_pago === 'mes' ? p.importe_centimos : horas && horas > 0 ? Math.round(horas * p.importe_centimos) : null;

/** Una factura «Por repartir» para el personal (INV5b): el camarero también la reparte. */
export interface GastoPorRepartir {
  id: string;
  documento: Documento;
  fecha: string;
  numero: string | null;
  proveedor: string | null;
  total_centimos: number;
  iva_centimos: number | null;
  origen: Origen;
  creado_at: string;
  creado_por_nombre: string | null;
  lineas: { id: string; categoria_id: string; categoria: string; tipo_id: string; zona: Zona; descripcion: string | null; importe_centimos: number | null }[];
}

// ---------------------------------------------------------------------
// Factura rápida (G2a, GASTOS.md G-D19 a G-D24): una línea por producto, con su categoría, zona y valor, y
// «Sumar al inventario» en las de Mercancía. Lo guarda registrar_factura_rapida en una sola transacción.
// ---------------------------------------------------------------------

export interface InventarioLineaFactura {
  insumo_id: number;
  /** En unidad base (ml, g, ud). */
  cantidad: number;
  unidad: 'base' | 'formato';
  cantidad_texto: string | null;
}

export interface LineaFacturaRapida {
  descripcion: string;
  categoria_id: string;
  zona: Zona | null;
  /** Valor de la línea tal como se escribió (sin IVA si iva_incluido = false). */
  importe_centimos: number;
  inventario: InventarioLineaFactura | null;
}

export interface DatosFacturaRapida {
  fecha: string;
  proveedor: string;
  proveedor_documento: string | null;
  numero: string;
  metodo_pago: MetodoPago;
  iva_incluido: boolean;
  /** Solo con iva_incluido = false (0 vale). */
  iva_centimos: number | null;
  notas: string | null;
  confirmar_repetido: boolean;
  lineas: LineaFacturaRapida[];
}

export interface ResultadoFacturaRapida {
  id: string;
  estado: 'completo' | 'por_repartir';
  repetido: boolean;
  total_centimos?: number;
  entrada_id?: string | null;
  /** Lo que se sumó. El admin recibe también los precios; el camarero, solo si cambió. */
  entrada?:
    | {
        insumo_id: number;
        nombre: string;
        unidad: 'ml' | 'g' | 'ud';
        formato: string | null;
        cantidad_formato: number;
        cantidad_base: number;
        precio_anterior?: number;
        precio_nuevo?: number | null;
        precio_cambiado?: boolean;
      }[]
    | null;
  /** Ingredientes que sumaron stock sin cambiar el precio (valores con IVA y sin IVA por defecto). */
  sin_precio?: string[];
}

/** Factura ya rellena (por ejemplo, leída de la foto más adelante). Todo opcional. */
export interface BorradorFactura {
  proveedor?: string;
  proveedor_documento?: string;
  numero?: string;
  fecha?: string;
  iva_incluido?: boolean;
  /** Texto en euros, «4,61». */
  iva?: string;
  lineas?: { descripcion?: string; categoria_id?: string; zona?: Zona; valor?: string }[];
}
