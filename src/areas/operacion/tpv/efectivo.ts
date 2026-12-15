// Ayuda para cobrar en efectivo: lo que suele entregar el cliente y el cambio (sin guardar nada).

/**
 * Importes que suele entregar el cliente para un total (en céntimos): el siguiente euro entero, los
 * siguientes múltiplos de 5 y de 10, y los billetes que lo cubren. Sin repetir y como mucho cuatro, del
 * más cercano al más grande (16,50 € → 17 · 20 · 50 · 100; 23,40 € → 24 · 25 · 30 · 50).
 */
/** Billetes de euro, en céntimos. */
const BILLETES = [500, 1000, 2000, 5000, 10000, 20000];

export function sugerenciasEfectivo(total: number): number[] {
  if (total <= 0) return [];
  const arriba = (paso: number) => Math.ceil(total / paso) * paso;
  const candidatos = [arriba(100), arriba(500), arriba(1000), ...BILLETES];
  return [...new Set(candidatos)].filter((c) => c > total).sort((a, b) => a - b).slice(0, 4);
}

/** Lo que falta (> 0) o el cambio (≤ 0, en negativo) con lo entregado; null si no se ha dicho cuánto entrega. */
export const faltaEfectivo = (total: number, entregado: number | null) => (entregado === null ? null : total - entregado);

/** Si se dijo cuánto entrega y no llega, no se cobra (el cobro en efectivo es siempre del total). */
export const efectivoInsuficiente = (total: number, entregado: number | null) => entregado !== null && entregado < total;
