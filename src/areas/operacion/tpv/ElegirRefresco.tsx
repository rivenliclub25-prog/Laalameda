import { CupSoda, GlassWater } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { formatEuros } from '@/plataforma/lib/formato';
import type { RefrescoCopa } from '@/nucleo/catalogo';

/**
 * Al pedir una copa: «¿Con qué refresco?» (docs/gestion/INVENTARIO.md, INV9). Botones grandes: «Sola» y cada
 * refresco de la lista, en su orden. Hay que elegir uno: la copa no se añade si se cierra la ventana.
 * Lo usan el TPV (venta rápida y añadir a una cuenta) y el pedido del socio desde la mesa.
 */
export function ElegirRefresco({
  producto,
  precioCents,
  refrescos,
  onElegir,
  onClose,
}: {
  /** Nombre de la copa («Ron Barceló»). */
  producto: string;
  precioCents?: number;
  refrescos: RefrescoCopa[];
  /** null = sola. */
  onElegir: (refresco: RefrescoCopa | null) => void;
  onClose: () => void;
}) {
  const boton = `flex min-h-[72px] w-full flex-col items-center justify-center gap-1 rounded-r-md border-2 px-3 py-2 text-center text-base font-semibold shadow-sm transition-all active:scale-[0.97] ${focusRing}`;
  return (
    <Modal open title={`${producto}: ¿con qué refresco?`} onClose={onClose} maxWidth="560px">
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <li>
          <button type="button" onClick={() => onElegir(null)} className={`${boton} border-carbon/25 bg-white text-carbon hover:border-vino`}>
            <GlassWater size={20} aria-hidden="true" className="text-carbon/55" />
            Sola
          </button>
        </li>
        {refrescos.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => onElegir(r)} className={`${boton} border-vino/30 bg-vino/5 text-vino hover:border-vino`}>
              <CupSoda size={20} aria-hidden="true" />
              {r.nombre}
              {r.suplementoCents > 0 && (
                <span className="text-xs font-semibold text-carbon/65">+{formatEuros(r.suplementoCents)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {precioCents !== undefined && (
        <p className="mt-3 text-center text-sm text-carbon/65">Precio de la copa: {formatEuros(precioCents)}</p>
      )}
    </Modal>
  );
}
