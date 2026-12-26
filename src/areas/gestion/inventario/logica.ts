import { formatEuros } from '@/plataforma/lib/formato';
import type { FacturaMercancia, LineaEntradaFactura, UnidadBase } from '@/areas/gestion/inventario/types';

// Cálculos de Inventario sin base de datos: pasar del formato de compra a la unidad base y al revés
// (INVENTARIO.md §6 e INV-D16, INV-D24). «3 cajas + 5» de 24 latas = 77 ud; 71 ud = 2 cajas + 23.

const num = (max: number) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: max });

/** Lee un número escrito a mano («1,5», «2.25»). null si no es un número. */
export function leerNumero(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
}

/** Una cantidad en unidad base, legible: 45.000 ml → «45 L»; 1.250 g → «1,25 kg»; 71 ud → «71 ud». */
export function formatBase(n: number, unidad: UnidadBase): string {
  const abs = Math.abs(n);
  if (unidad === 'ml' && abs >= 1000) return `${num(2).format(n / 1000)} L`;
  if (unidad === 'g' && abs >= 1000) return `${num(2).format(n / 1000)} kg`;
  return `${num(unidad === 'ud' ? 2 : 1).format(n)} ${unidad}`;
}

/** ¿Tiene sentido contar este ingrediente en envases? (un formato de más de una unidad base). */
export const usaFormato = (cantidadFormato: number) => cantidadFormato > 1;

/**
 * Una cantidad en envases enteros y lo que sobra: 71 ud de cajas de 24 → { envases: 2, sueltos: 23 }.
 * Con negativos, se reparte sobre el valor absoluto.
 */
export function enEnvases(base: number, cantidadFormato: number): { envases: number; sueltos: number } {
  const abs = Math.abs(base);
  const envases = Math.floor(abs / cantidadFormato + 1e-9);
  const sueltos = Math.round((abs - envases * cantidadFormato) * 1000) / 1000;
  return { envases, sueltos };
}

/** Texto de una cantidad para la lista: «2 × Caja 24 latas + 23 ud» (o solo la unidad base si no hay formato). */
export function textoCantidad(base: number, ing: { cantidad_formato: number; unidad_base: UnidadBase; formato: string | null }): string {
  const signo = base < 0 ? '−' : '';
  if (!usaFormato(ing.cantidad_formato) || Math.abs(base) < ing.cantidad_formato) return `${signo}${formatBase(Math.abs(base), ing.unidad_base)}`;
  const { envases, sueltos } = enEnvases(base, ing.cantidad_formato);
  const nombre = ing.formato?.trim() || 'envase';
  const partes = [`${envases} × ${nombre}`];
  if (sueltos > 0) partes.push(formatBase(sueltos, ing.unidad_base));
  return signo + partes.join(' + ');
}

/** Lo que se escribe en «envases + sueltos» (envases con cuartos: 0,25 · 0,5 · 0,75). */
export interface CantidadEscrita {
  envases: string;
  sueltos: string;
}

export const CANTIDAD_VACIA: CantidadEscrita = { envases: '', sueltos: '' };

/**
 * Pasa lo escrito a unidad base. Devuelve null si no hay nada o algo no es un número válido.
 * Los envases admiten decimales (barril empezado a ½, botella a ¾).
 */
export function aBase(v: CantidadEscrita, cantidadFormato: number): number | null {
  const e = v.envases.trim() ? leerNumero(v.envases) : 0;
  const s = v.sueltos.trim() ? leerNumero(v.sueltos) : 0;
  if (e === null || s === null || e < 0 || s < 0) return null;
  const total = Math.round((e * cantidadFormato + s) * 1000) / 1000;
  return total > 0 ? total : null;
}

/** Como aBase, pero 0 vale (en un recuento, «no queda nada» es un número). null si está vacío o no es válido. */
export function aBaseConCero(v: CantidadEscrita, cantidadFormato: number): number | null {
  if (!v.envases.trim() && !v.sueltos.trim()) return null;
  const e = v.envases.trim() ? leerNumero(v.envases) : 0;
  const s = v.sueltos.trim() ? leerNumero(v.sueltos) : 0;
  if (e === null || s === null || e < 0 || s < 0) return null;
  return Math.round((e * cantidadFormato + s) * 1000) / 1000;
}

/** Cómo lo escribió quien cuenta, para guardarlo junto al número: «3 × Caja 24 latas + 5 ud». */
export function textoEscrito(v: CantidadEscrita, ing: { unidad_base: UnidadBase; formato: string | null }): string | null {
  const e = v.envases.trim() ? leerNumero(v.envases) : null;
  const s = v.sueltos.trim() ? leerNumero(v.sueltos) : null;
  const partes: string[] = [];
  if (e) partes.push(`${num(2).format(e)} × ${ing.formato?.trim() || 'envase'}`);
  if (s) partes.push(`${num(3).format(s)} ${ing.unidad_base}`);
  const t = partes.join(' + ');
  return t ? t.slice(0, 60) : null;
}

/** Fecha y hora cortas, en horario de Madrid: «21/12 10:30». */
export function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Madrid',
  });
}

/** Para un <input type="datetime-local">: la hora local del navegador, sin segundos. */
export function aDatetimeLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Una factura en una lista: «26/12 · Distribuciones Sur · nº 123 · 39,60 € · ya tiene entrada». */
export function etiquetaFactura(f: FacturaMercancia): string {
  const fecha = new Date(`${f.fecha}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
  const partes = [fecha, f.proveedor ?? 'Sin proveedor'];
  if (f.numero) partes.push(`nº ${f.numero}`);
  partes.push(formatEuros(f.total_centimos));
  if (f.entradas > 0) partes.push(f.entradas === 1 ? 'ya tiene entrada' : `ya tiene ${f.entradas} entradas`);
  return partes.join(' · ');
}

/** Una línea de entrada con factura tal como se escribe (INV5a). */
export interface LineaEntradaEscrita {
  key: number;
  insumoId: number | null;
  cantidad: CantidadEscrita;
  importe: string;
  conIva: boolean;
  actualizar: boolean;
}

let claveLinea = 1;
export const lineaEntradaVacia = (): LineaEntradaEscrita => ({
  key: claveLinea++,
  insumoId: null,
  cantidad: CANTIDAD_VACIA,
  importe: '',
  conIva: false,
  actualizar: true,
});

/** ¿Hay algo escrito en esta línea? */
export const lineaEntradaUsada = (l: LineaEntradaEscrita) =>
  l.insumoId !== null || l.cantidad.envases.trim() !== '' || l.cantidad.sueltos.trim() !== '' || l.importe.trim() !== '';

/** Las líneas escritas, listas para mandar (las vacías se ignoran); o el texto del error. */
export function prepararLineasEntrada(
  lineas: LineaEntradaEscrita[],
  stock: { id: number; nombre: string; cantidad_formato: number; unidad_base: UnidadBase; formato: string | null }[]
): LineaEntradaFactura[] | string {
  const usadas = lineas.filter(lineaEntradaUsada);
  const ids = usadas.map((x) => x.insumoId);
  if (new Set(ids).size !== ids.length) return 'Hay un ingrediente repetido: júntalo en una sola línea.';
  const envio: LineaEntradaFactura[] = [];
  for (const x of usadas) {
    const ing = x.insumoId !== null ? stock.find((i) => i.id === x.insumoId) : undefined;
    if (!ing) return 'Elige el ingrediente de cada línea.';
    const base = aBase(x.cantidad, ing.cantidad_formato);
    if (base === null) return `Revisa la cantidad de ${ing.nombre}.`;
    let importe: number | null = null;
    if (x.importe.trim()) {
      const n = leerNumero(x.importe.replace('€', ''));
      if (n === null || n <= 0) return `Revisa el importe de ${ing.nombre} (por ejemplo 39,60).`;
      importe = Math.round(n * 100);
    }
    const soloEnvases = !x.cantidad.sueltos.trim() && x.cantidad.envases.trim() !== '' && ing.cantidad_formato > 1;
    envio.push({
      insumo_id: ing.id,
      ...(soloEnvases ? { cantidad: leerNumero(x.cantidad.envases)!, unidad: 'formato' as const } : { cantidad: base, unidad: 'base' as const }),
      cantidad_texto: textoEscrito(x.cantidad, ing),
      importe_centimos: importe,
      con_iva: x.conIva,
      actualizar_precio: x.actualizar,
    });
  }
  return envio;
}

/** Días que quedan, legibles: «4,4 días», «Pocos datos», «Sin ventas» (INV6). */
export function textoDias(i: { dias?: number | null; jornadas?: number; consumo_jornada?: number | null; stock: number }): string {
  if (i.dias !== null && i.dias !== undefined) return `${num(1).format(i.dias)} ${i.dias === 1 ? 'día' : 'días'}`;
  if (i.stock < 0) return '—';
  if ((i.jornadas ?? 0) < 3) return 'Pocos datos';
  return 'Sin ventas';
}
