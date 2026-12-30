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
 * Si es un ticket de la ticketera (`.ticket-80`: justificante o cuenta), se imprime aparte: se copia a
 * `#impresion-ticket` y el resto de la página se quita del todo, así no ocupa sitio ni saca hojas en
 * blanco. La página mide 80 mm × el alto del ticket, que mide lo mismo en pantalla que en papel.
 */
export function printArea() {
  const ticket = document.querySelector<HTMLElement>('.print-area.ticket-80');
  if (ticket) {
    imprimirTicket(ticket);
    return;
  }

  const root = document.documentElement;
  root.classList.add('area-printing');
  const done = () => root.classList.remove('area-printing');
  window.addEventListener('afterprint', done, { once: true });
  window.print();
  window.setTimeout(done, 1000);
}

/**
 * Imprime la página tal cual (p. ej. la hoja de códigos QR, que ya oculta sus botones con .no-print).
 * Las pantallas no llaman a window.print() directamente (SIN-CONEXION.md, §5.3): así, al pasar el TPV
 * a escritorio, solo cambia este archivo.
 */
export function imprimirPagina() {
  window.print();
}

function imprimirTicket(ticket: HTMLElement) {
  const root = document.documentElement;
  const altoMm = Math.ceil(ticket.getBoundingClientRect().height / PX_POR_MM) + AIRE_TICKET_MM;

  const estilo = document.createElement('style');
  estilo.textContent = `@media print { @page { size: ${PAPEL_TICKET_MM}mm ${altoMm}mm; margin: 0; } }`;
  document.head.appendChild(estilo);

  document.getElementById('impresion-ticket')?.remove();
  const copia = document.createElement('div');
  copia.id = 'impresion-ticket';
  copia.appendChild(ticket.cloneNode(true));
  document.body.appendChild(copia);

  root.classList.add('ticket-printing');
  let hecho = false;
  const done = () => {
    if (hecho) return;
    hecho = true;
    root.classList.remove('ticket-printing');
    copia.remove();
    estilo.remove();
  };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
  window.setTimeout(done, 1000);
}
