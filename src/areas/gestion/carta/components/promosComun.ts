import { focusRing } from '@/plataforma/ui/FormControls';

// Piezas comunes de la pestaña Promos (ARQUITECTURA.md, A4b; antes dentro de admin/PromosSection.tsx).

export const iconButton = `flex h-9 w-9 items-center justify-center rounded-r-sm border border-carbon/15 bg-white text-carbon/70 transition-colors hover:border-vino hover:text-vino disabled:cursor-not-allowed disabled:opacity-30 ${focusRing}`;

export const inputClass =
  'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 font-primary text-base text-carbon outline-none transition-colors focus:border-vino focus:ring-1 focus:ring-vino/30 disabled:bg-carbon/5 sm:text-sm';
