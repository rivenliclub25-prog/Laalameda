// Imprimir una sola hoja de la página (ARQUITECTURA.md, A3c; antes en lib/informes.ts).

/**
 * Imprime solo el elemento con la clase .print-area (p. ej. la hoja de un cierre): el resto de la
 * página se oculta mientras dura la impresión (ver index.css).
 */
export function printArea() {
  const root = document.documentElement;
  root.classList.add('area-printing');
  const done = () => root.classList.remove('area-printing');
  window.addEventListener('afterprint', done, { once: true });
  window.print();
  window.setTimeout(done, 1000);
}
