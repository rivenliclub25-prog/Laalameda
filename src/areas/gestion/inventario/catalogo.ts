import { parseNumero, unidad } from '@/nucleo/catalogo';
import type { LibroExcel } from '@/plataforma/lib/xlsx';
import type { HojaExcel } from '@/plataforma/lib/xlsxEscribir';
import type { IngredienteAjustes } from '@/areas/gestion/inventario/types';

// Catálogo de inventario desde Excel (INVENTARIO.md §7, fase INV2). Se lee la hoja «Inventario general»
// (Categoría, Producto, Medida, Contenido por envase y, si viene del panel, Id) y el precio de compra sin IVA
// de la hoja «Productos» del mismo archivo. El navegador propone las parejas; la base de datos decide.

export interface FilaCatalogo {
  fila: number;
  nombre: string;
  categoria: string | null;
  /** Texto de la medida tal cual («UND», «gr», «ml»). */
  medida: string;
  unidad_base: string;
  cantidad_formato: number | null;
  formato: string | null;
  precio: number | null;
  /** Id del ingrediente, si el Excel lo trae (el que se descarga del panel). */
  id: number | null;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const num = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3, useGrouping: false });

/** La clave con la que se guarda un emparejamiento (igual que _inventario_clave en la base de datos). */
export const claveExcel = (nombre: string) => nombre.replace(/\s+/g, ' ').trim().toLowerCase();

/** Para comparar nombres: sin mayúsculas, acentos, guiones, «_» ni signos. «Coca-Cola» = «coca cola». */
export function normalizar(nombre: string): string {
  return sinAcentos(nombre)
    .replace(/[_\-–—'’´`.,/()+&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function columnas(celdas: Record<string, string>) {
  const entradas = Object.entries(celdas).map(([c, v]) => [c, sinAcentos(v)] as const);
  return (pred: (t: string) => boolean) => entradas.find(([, t]) => pred(t))?.[0] ?? null;
}

/** Precio sin IVA de cada producto de la hoja «Productos» (por nombre normalizado). */
function leerPrecios(libro: LibroExcel): Map<string, number> {
  const precios = new Map<string, number>();
  const hoja = libro.hojas.find((h) => sinAcentos(h) === 'productos');
  if (!hoja) return precios;
  const filas = libro.filas(hoja);
  const titulo = filas.find((f) => Object.values(f.celdas).some((v) => sinAcentos(v) === 'producto'));
  if (!titulo) return precios;
  const col = columnas(titulo.celdas);
  const cNombre = col((t) => t === 'producto');
  const cPrecio = col((t) => t.startsWith('precio'));
  const cUnidades = col((t) => t.startsWith('unidades compradas'));
  if (!cNombre || !cPrecio) return precios;
  for (const f of filas) {
    if (f.numero <= titulo.numero) continue;
    const nombre = (f.celdas[cNombre] ?? '').trim();
    const precio = parseNumero(f.celdas[cPrecio]);
    if (!nombre || precio === null) continue;
    const unidades = (cUnidades && parseNumero(f.celdas[cUnidades])) || 1;
    precios.set(normalizar(nombre), Math.round((precio / unidades) * 10000) / 10000);
  }
  return precios;
}

/** Lee «Inventario general». Las filas raras se envían igual: la base de datos dice qué falla en cada una. */
export function leerCatalogo(libro: LibroExcel): { filas: FilaCatalogo[]; error: string | null } {
  const hoja = libro.hojas.find((h) => sinAcentos(h) === 'inventario general');
  if (!hoja) return { filas: [], error: `No encuentro la hoja «Inventario general». Hojas del archivo: ${libro.hojas.join(', ')}.` };
  const filas = libro.filas(hoja);
  const titulo = filas.find((f) => {
    const v = Object.values(f.celdas).map(sinAcentos);
    return v.includes('producto') && v.some((t) => t.startsWith('medida'));
  });
  if (!titulo) return { filas: [], error: 'En «Inventario general» no encuentro la fila de títulos (Producto, Medida…).' };
  const col = columnas(titulo.celdas);
  const cId = col((t) => t === 'id');
  const cCat = col((t) => t.startsWith('categoria'));
  const cNombre = col((t) => t === 'producto');
  const cMedida = col((t) => t.startsWith('medida'));
  const cContenido = col((t) => t.startsWith('contenido'));
  if (!cNombre || !cMedida || !cContenido) {
    return { filas: [], error: 'Faltan columnas en «Inventario general»: Producto, Medida y Contenido por envase.' };
  }
  const precios = leerPrecios(libro);

  const out: FilaCatalogo[] = [];
  for (const f of filas) {
    if (f.numero <= titulo.numero) continue;
    const nombre = (f.celdas[cNombre] ?? '').replace(/\s+/g, ' ').trim();
    if (!nombre) continue;
    const medida = (f.celdas[cMedida] ?? '').trim();
    const u = unidad(medida);
    const contenido = parseNumero(f.celdas[cContenido]);
    const id = cId ? parseNumero(f.celdas[cId]) : null;
    out.push({
      fila: f.numero,
      nombre,
      categoria: (cCat && f.celdas[cCat]?.trim()) || null,
      medida,
      unidad_base: u ? u.base : medida.toLowerCase(),
      cantidad_formato: contenido === null ? null : u ? Math.round(contenido * u.factor * 1000) / 1000 : contenido,
      formato: contenido !== null && medida ? `${num.format(contenido)} ${medida}` : null,
      precio: precios.get(normalizar(nombre)) ?? null,
      id: id !== null && Number.isInteger(id) && id > 0 ? id : null,
    });
  }
  if (out.length === 0) return { filas: [], error: 'La hoja «Inventario general» no tiene ingredientes.' };
  return { filas: out, error: null };
}

// ---------------------------------------------------------------------
// Emparejar
// ---------------------------------------------------------------------

export type Confianza = 'id' | 'guardado' | 'nombre' | 'dudoso' | 'nuevo';

export interface Propuesta {
  confianza: Confianza;
  /** Ingrediente propuesto (null = crear uno nuevo). */
  insumoId: number | null;
  /** Para los dudosos: el más parecido. */
  sugerencia: { id: number; nombre: string } | null;
}

/** Parecido de 0 a 1 por pares de letras (Dice), como en Rentabilidad. */
function parecido(a: string, b: string): number {
  if (a === b) return 1;
  const pares = (s: string) => {
    const t = s.replace(/ /g, '');
    const m = new Map<string, number>();
    for (let i = 0; i < t.length - 1; i++) m.set(t.slice(i, i + 2), (m.get(t.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const pa = pares(a);
  const pb = pares(b);
  let comun = 0;
  let total = 0;
  for (const [k, n] of pa) {
    comun += Math.min(n, pb.get(k) ?? 0);
    total += n;
  }
  for (const n of pb.values()) total += n;
  return total === 0 ? 0 : (2 * comun) / total;
}

const UMBRAL_DUDOSO = 0.75;

/**
 * Orden: 1) el Id del Excel; 2) lo confirmado en una importación anterior; 3) el mismo nombre (sin mayúsculas,
 * acentos ni signos); 4) el más parecido, marcado como dudoso (por defecto se crea nuevo: lo decide el admin).
 * Un ingrediente solo se propone una vez.
 */
export function proponer(filas: FilaCatalogo[], ingredientes: IngredienteAjustes[], guardados: Map<string, number>): Propuesta[] {
  const porId = new Map(ingredientes.map((i) => [i.id, i]));
  const porNombre = new Map<string, IngredienteAjustes[]>();
  for (const i of ingredientes) porNombre.set(normalizar(i.nombre), [...(porNombre.get(normalizar(i.nombre)) ?? []), i]);
  const usados = new Set<number>();
  const out: Propuesta[] = filas.map(() => ({ confianza: 'nuevo', insumoId: null, sugerencia: null }));

  // Primero lo seguro, para que lo dudoso no se quede con un ingrediente que tiene su pareja exacta.
  filas.forEach((f, n) => {
    const tomar = (id: number | undefined, confianza: Confianza) => {
      if (id === undefined || !porId.has(id) || usados.has(id)) return false;
      usados.add(id);
      out[n] = { confianza, insumoId: id, sugerencia: null };
      return true;
    };
    if (f.id !== null && tomar(f.id, 'id')) return;
    if (tomar(guardados.get(claveExcel(f.nombre)), 'guardado')) return;
    const iguales = porNombre.get(normalizar(f.nombre));
    if (iguales?.length === 1) tomar(iguales[0].id, 'nombre');
  });

  filas.forEach((f, n) => {
    if (out[n].confianza !== 'nuevo') return;
    const nf = normalizar(f.nombre);
    let mejor: { i: IngredienteAjustes; p: number } | null = null;
    for (const i of ingredientes) {
      if (usados.has(i.id) || i.unidad_base !== f.unidad_base) continue;
      const p = parecido(nf, normalizar(i.nombre));
      if (!mejor || p > mejor.p) mejor = { i, p };
    }
    if (mejor && mejor.p >= UMBRAL_DUDOSO) out[n] = { confianza: 'dudoso', insumoId: null, sugerencia: { id: mejor.i.id, nombre: mejor.i.nombre } };
  });
  return out;
}

/** Categorías que se encienden por defecto al importar (INV-D8: se arranca con las bebidas). */
const BEBIDAS = new Set(['refrescos', 'refresco', 'vino', 'vinos', 'licores', 'licor', 'cerveza', 'cervezas', 'vermut', 'zumos', 'zumo']);
export const encenderPorDefecto = (categoria: string | null) => BEBIDAS.has(normalizar(categoria ?? ''));

// ---------------------------------------------------------------------
// Exportar (INV-D42): las mismas columnas, con el Id
// ---------------------------------------------------------------------

const MEDIDA: Record<string, string> = { ud: 'UND', g: 'gr', ml: 'ml' };

export function hojaCatalogo(ingredientes: IngredienteAjustes[]): HojaExcel {
  return {
    nombre: 'Inventario general',
    notas: ['Catálogo de inventario de La Alameda. El Id es la llave: no lo cambies. Se vuelve a importar en Panel → Inventario.'],
    columnas: [
      { titulo: 'Id', formato: 'num', ancho: 7 },
      { titulo: 'Categoría', ancho: 16 },
      { titulo: 'Producto', ancho: 34 },
      { titulo: 'Medida', ancho: 8 },
      { titulo: 'Contenido por envase', formato: 'num', ancho: 12 },
      { titulo: 'Controlar stock', ancho: 10 },
      { titulo: 'Ubicación', ancho: 14 },
      { titulo: 'IVA por defecto %', formato: 'num', ancho: 10 },
    ],
    filas: ingredientes
      .filter((i) => i.activo || i.controlar_stock)
      .map((i) => [i.id, i.categoria, i.nombre, MEDIDA[i.unidad_base] ?? i.unidad_base, i.cantidad_formato, i.controlar_stock ? 'Sí' : 'No', i.ubicacion, i.iva_defecto_pct]),
  };
}
