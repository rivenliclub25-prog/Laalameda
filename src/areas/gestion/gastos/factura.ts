// Cálculos de la factura rápida (G2a, GASTOS.md G-D22). Son los mismos que hace registrar_factura_rapida en la
// base de datos, para que la pantalla enseñe lo que se va a guardar.

/**
 * Reparte el IVA de la factura entre las líneas en proporción a su valor (redondeo hacia abajo); los céntimos que
 * sobran van a la línea mayor (la primera, si hay empate).
 */
export function repartirIva(importes: number[], iva: number): number[] {
  const suma = importes.reduce((a, b) => a + b, 0);
  if (iva <= 0 || suma <= 0) return importes.map(() => 0);
  const partes = importes.map((x) => Math.floor((iva * x) / suma));
  let mayor = 0;
  importes.forEach((x, i) => {
    if (x > importes[mayor]) mayor = i;
  });
  partes[mayor] += iva - partes.reduce((a, b) => a + b, 0);
  return partes;
}

/** Total de la factura: la suma de las líneas, más el IVA si se escribió aparte. */
export function totalFactura(importes: number[], ivaAparte: number | null): number {
  return importes.reduce((a, b) => a + b, 0) + (ivaAparte ?? 0);
}
