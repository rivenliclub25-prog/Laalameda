// Imprimir en el navegador: el diálogo de impresión, con la hoja de 80 mm para la ticketera
// (plataforma/lib/imprimir.ts). En escritorio, esto pasaría a imprimir directo en la ticketera.
import { imprimirPagina, printArea } from '@/plataforma/lib/imprimir';
import type { Impresora } from '@/plataforma/dispositivo/tipos';

export function crearImpresora(): Impresora {
  return {
    area: printArea,
    pagina: imprimirPagina,
  };
}
