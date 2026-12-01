import { addDays, isoDate } from '@/plataforma/lib/formato';
import type { InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

// Panel → Informes → «Ventas por día» y «Por hora»: cálculos sin interfaz (semanas, comparación, importes).

/** Colores del sistema (nada nuevo): vino validado, vino oscuro, piedra suave, marfil, piedra y carbón. */
export const COLOR = {
  barra: '#A3283A',
  fuerte: '#6E1423',
  fantasma: '#EAD9B4',
  pista: '#F6F1E7',
  estrella: '#C2A06C',
  carbon: '#1B1815',
} as const;

const fecha = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** La jornada de ahora: hasta las 3:00 sigue siendo la del día anterior (hora_cierre). */
export const jornadaHoy = () => isoDate(new Date(Date.now() - 3 * 3600_000));

export const lunesDe = (iso: string) => addDays(iso, -((fecha(iso).getDay() + 6) % 7));

const diasEntre = (a: string, b: string) => Math.round((fecha(b).getTime() - fecha(a).getTime()) / 86_400_000);

/** «3 nov» */
export const fechaCorta = (iso: string) =>
  fecha(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');

/** «3–9 nov» o «27 oct – 2 nov». */
export function textoRango(ini: string, fin: string) {
  if (ini === fin) return fechaCorta(ini);
  const a = fecha(ini);
  const b = fecha(fin);
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${fechaCorta(fin)}` : `${fechaCorta(ini)} – ${fechaCorta(fin)}`;
}

export interface Rango {
  ini: string;
  fin: string;
}

export interface Semana extends Rango {
  /** Lunes de la semana (aunque quede fuera del periodo). */
  lunes: string;
  /** 1, 2, 3… en orden dentro del periodo. */
  numero: number;
  /** Jornadas de la semana dentro del periodo y ya pasadas (o en curso). */
  dias: number;
  /** Menos de 7 jornadas o la semana en curso. */
  parcial: boolean;
}

/** Las semanas (de lunes a domingo) del periodo, recortadas al periodo y a hoy. Las futuras no salen. */
export function semanasDelPeriodo(desde: string, hasta: string): Semana[] {
  const hoy = jornadaHoy();
  const out: Semana[] = [];
  for (let lunes = lunesDe(desde); lunes <= hasta; lunes = addDays(lunes, 7)) {
    const domingo = addDays(lunes, 6);
    const ini = lunes < desde ? desde : lunes;
    let fin = domingo > hasta ? hasta : domingo;
    if (fin > hoy) fin = hoy;
    if (fin < ini) continue;
    const dias = diasEntre(ini, fin) + 1;
    out.push({ lunes, numero: out.length + 1, ini, fin, dias, parcial: dias < 7 || (hoy >= lunes && hoy <= domingo) });
  }
  return out;
}

/** Los mismos días de la semana anterior (si la semana es parcial, solo los que ya han pasado). */
export const rangoAnterior = (r: Rango): Rango => ({ ini: addDays(r.ini, -7), fin: addDays(r.fin, -7) });

/** Día de la semana (1 = lunes … 7 = domingo) de una fecha. */
export const diaDe = (iso: string) => ((fecha(iso).getDay() + 6) % 7) + 1;

/** Qué días de la semana caen dentro de un rango de una semana como mucho. */
export function diasDelRango(r: Rango): Set<number> {
  const out = new Set<number>();
  for (let d = r.ini; d <= r.fin && out.size < 7; d = addDays(d, 1)) out.add(diaDe(d));
  return out;
}

export const cobradoTotal = (inf: InformeTiempo | null) => (inf ? inf.por_dia.reduce((s, d) => s + d.cobrado_centimos, 0) : 0);

export type Variacion = { tipo: 'nuevo' } | { tipo: 'pct'; pct: number } | null;

/** Variación frente a lo anterior. Sin nada antes no se divide por 0: «nuevo» (o nada si las dos son 0). */
export function variacion(actual: number, anterior: number | null | undefined): Variacion {
  if (anterior === null || anterior === undefined) return null;
  if (anterior <= 0) return actual > 0 ? { tipo: 'nuevo' } : null;
  return { tipo: 'pct', pct: Math.round(((actual - anterior) / anterior) * 100) };
}

/** «▲ +12 %», «▼ −8 %», «= 0 %» o «nuevo»: flecha, signo y texto (nunca solo el color). */
export function textoVariacion(v: Variacion): string {
  if (!v) return '';
  if (v.tipo === 'nuevo') return 'nuevo';
  if (v.pct > 0) return `▲ +${v.pct} %`;
  if (v.pct < 0) return `▼ −${Math.abs(v.pct)} %`;
  return '= 0 %';
}

/** Para leer en voz alta: «12 % más que la semana anterior». */
export function textoVariacionLargo(v: Variacion): string {
  if (!v) return '';
  if (v.tipo === 'nuevo') return 'la semana anterior no hubo ventas';
  if (v.pct === 0) return 'igual que la semana anterior';
  return `${Math.abs(v.pct)} % ${v.pct > 0 ? 'más' : 'menos'} que la semana anterior`;
}

/** Importe corto para encima de las barras: «767 €», «1,2 k€». */
export function eurosCorto(c: number) {
  const e = c / 100;
  if (e >= 10_000) return `${Math.round(e / 1000).toLocaleString('es-ES')} k€`;
  if (e >= 1000) return `${(e / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} k€`;
  return `${Math.round(e).toLocaleString('es-ES')} €`;
}
