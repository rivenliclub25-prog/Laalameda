// Formatos de importes y fechas que usan todas las áreas (ARQUITECTURA.md, A1).

/** "12,50 €" */
export function formatEuros(cents: number): string {
  return (cents / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
}

/** "2,50" → 250 céntimos. Vacío → null. Devuelve undefined si no es un importe válido. */
export function parseEurosToCents(value: string): number | null | undefined {
  const clean = value.trim().replace(/\s|€/g, '').replace(',', '.');
  if (!clean) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return undefined;
  return Math.round(Number(clean) * 100);
}

/** "martes, 28 de octubre" a partir de "2026-10-28" (sin líos de zona horaria). */
export function formatJornada(jornada: string, withYear = false): string {
  const [y, m, d] = jornada.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
  });
}

/** "2026-10-28" de una fecha local. */
export function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(jornada: string, days: number): string {
  const [y, m, d] = jornada.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + days));
}
