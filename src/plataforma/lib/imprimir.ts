// Imprimir una sola hoja de la página (ARQUITECTURA.md, A3c; antes en lib/informes.ts).

/** Ancho del papel de la ticketera (Elines E-36: 80 mm, imprime 72 mm centrados). */
const PAPEL_TICKET_MM = 80;
/** Lo que se añade al alto del ticket: margen de arriba y un poco de papel antes del corte. */
const AIRE_TICKET_MM = 10;
const PX_POR_MM = 96 / 25.4;

/**
 * Imprime solo el elemento con la clase .print-area (p. ej. la hoja de un cierre): el resto de la
 * página se oculta mientras dura la impresión (ver index.css).
 *
 * Si es un ticket de la ticketera (`.ticket-80`: justificante o cuenta), la página mide 80 mm de ancho y
 * el alto exacto del ticket: la impresora no saca papel en blanco y corta justo al final. El ticket mide
 * lo mismo en pantalla que en papel (index.css), así que se puede medir antes de imprimir.
 */
export function printArea() {
  const root = document.documentElement;
  let estiloPagina: HTMLStyleElement | null = null;

  const ticket = document.querySelector<HTMLElement>('.print-area.ticket-80');
  if (ticket) {
    const altoMm = Math.ceil(ticket.getBoundingClientRect().height / PX_POR_MM) + AIRE_TICKET_MM;
    estiloPagina = document.createElement('style');
    estiloPagina.textContent = `@media print { @page { size: ${PAPEL_TICKET_MM}mm ${altoMm}mm; margin: 0; } }`;
    document.head.appendChild(estiloPagina);
  }

  root.classList.add('area-printing');
  let hecho = false;
  const done = () => {
    if (hecho) return;
    hecho = true;
    root.classList.remove('area-printing');
    estiloPagina?.remove();
  };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
  window.setTimeout(done, 1000);
}
