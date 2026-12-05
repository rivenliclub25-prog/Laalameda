import type { Gasto, MetodoPago, Zona } from '@/areas/gestion/gastos/types';

// Cálculos del panel de Gastos, sin interfaz (GASTOS.md §6: resumen del periodo).

/** Lo que falta por repartir de un gasto (total − líneas con importe). */
export const faltaPorRepartir = (g: Pick<Gasto, 'total_centimos' | 'lineas'>) =>
  g.total_centimos - g.lineas.reduce((s, l) => s + (l.importe_centimos ?? 0), 0);

export const enPeriodo = (g: Pick<Gasto, 'fecha'>, desde: string, hasta: string) => g.fecha >= desde && g.fecha <= hasta;

/** Primer y último día de un mes ("2026-12" → ["2026-12-01", "2026-12-31"]). */
export function mesDe(fecha: Date): [string, string] {
  const y = fecha.getFullYear();
  const m = fecha.getMonth();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ultimo = new Date(y, m + 1, 0).getDate();
  return [`${y}-${pad(m + 1)}-01`, `${y}-${pad(m + 1)}-${pad(ultimo)}`];
}

/** El periodo anterior de la misma duración (para comparar). Si es un mes entero, el mes anterior. */
export function periodoAnterior(desde: string, hasta: string): [string, string] {
  const [y, m, d] = desde.split('-').map(Number);
  const inicio = new Date(y, m - 1, d);
  const [mesIni, mesFin] = mesDe(inicio);
  if (desde === mesIni && hasta === mesFin) return mesDe(new Date(y, m - 2, 1));
  const [y2, m2, d2] = hasta.split('-').map(Number);
  const dias = Math.round((new Date(y2, m2 - 1, d2).getTime() - inicio.getTime()) / 86_400_000) + 1;
  const fin = new Date(y, m - 1, d - 1);
  const ini = new Date(y, m - 1, d - dias);
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  return [iso(ini), iso(fin)];
}

export interface Partida {
  clave: string;
  nombre: string;
  centimos: number;
  gastos: number;
}

export interface ResumenGastos {
  /** Total de lo que paga el bar (sin anulados ni Respaldo). */
  bar_centimos: number;
  respaldo_centimos: number;
  gastos: number;
  porRepartir_centimos: number;
  pendiente_centimos: number;
  fijo_centimos: number;
  variable_centimos: number;
  porTipo: Partida[];
  porCategoria: Partida[];
  porZona: Partida[];
  porProveedor: Partida[];
  porMetodo: Partida[];
}

function sumar(mapa: Map<string, Partida>, clave: string, nombre: string, centimos: number, gastoId: string, vistos: Map<string, Set<string>>) {
  const p = mapa.get(clave) ?? { clave, nombre, centimos: 0, gastos: 0 };
  p.centimos += centimos;
  const set = vistos.get(clave) ?? new Set<string>();
  if (!set.has(gastoId)) {
    set.add(gastoId);
    p.gastos += 1;
  }
  vistos.set(clave, set);
  mapa.set(clave, p);
}

const ordenar = (m: Map<string, Partida>) => [...m.values()].sort((a, b) => b.centimos - a.centimos);

/**
 * Resumen del periodo (sin anulados). Las partidas por tipo, categoría, zona y fijo/variable son de lo que
 * paga el bar; el Respaldo va aparte (G-D13). Lo que está por repartir se cuenta en su propia partida.
 */
export function resumir(gastos: Gasto[], nombresTipo: Record<string, string>, nombresZona: Record<Zona, string>, nombresMetodo: Record<MetodoPago, string>): ResumenGastos {
  const r: ResumenGastos = {
    bar_centimos: 0,
    respaldo_centimos: 0,
    gastos: 0,
    porRepartir_centimos: 0,
    pendiente_centimos: 0,
    fijo_centimos: 0,
    variable_centimos: 0,
    porTipo: [],
    porCategoria: [],
    porZona: [],
    porProveedor: [],
    porMetodo: [],
  };
  const tipo = new Map<string, Partida>();
  const cat = new Map<string, Partida>();
  const zona = new Map<string, Partida>();
  const prov = new Map<string, Partida>();
  const met = new Map<string, Partida>();
  const vt = new Map<string, Set<string>>();
  const vc = new Map<string, Set<string>>();
  const vz = new Map<string, Set<string>>();
  const vp = new Map<string, Set<string>>();
  const vm = new Map<string, Set<string>>();

  for (const g of gastos) {
    if (g.estado === 'anulado') continue;
    r.gastos += 1;
    if (g.metodo_pago === 'pendiente') r.pendiente_centimos += g.total_centimos;
    if (g.origen === 'respaldo') {
      r.respaldo_centimos += g.total_centimos;
      continue;
    }
    r.bar_centimos += g.total_centimos;
    sumar(prov, g.proveedor_id ?? `personal:${g.personal_id ?? ''}`, g.proveedor, g.total_centimos, g.id, vp);
    sumar(met, g.metodo_pago, nombresMetodo[g.metodo_pago], g.total_centimos, g.id, vm);
    for (const l of g.lineas) {
      if (l.importe_centimos === null) continue;
      sumar(tipo, l.tipo_id, nombresTipo[l.tipo_id] ?? l.tipo_id, l.importe_centimos, g.id, vt);
      sumar(cat, l.categoria_id, l.categoria, l.importe_centimos, g.id, vc);
      sumar(zona, l.zona, nombresZona[l.zona], l.importe_centimos, g.id, vz);
      if (l.fijo) r.fijo_centimos += l.importe_centimos;
      else r.variable_centimos += l.importe_centimos;
    }
    const falta = faltaPorRepartir(g);
    if (falta !== 0) r.porRepartir_centimos += falta;
  }
  r.porTipo = ordenar(tipo);
  r.porCategoria = ordenar(cat);
  r.porZona = ordenar(zona);
  r.porProveedor = ordenar(prov);
  r.porMetodo = ordenar(met);
  return r;
}

export const formatoBytes = (b: number) =>
  b >= 1024 * 1024 * 1024
    ? `${(b / 1024 / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 2 })} GB`
    : `${(b / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
