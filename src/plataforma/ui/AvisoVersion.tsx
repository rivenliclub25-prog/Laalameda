import { RefreshCw } from 'lucide-react';
import { dispositivo, useEstadoAplicacion, useEstadoCola } from '@/plataforma/dispositivo';
import { focusRing } from '@/plataforma/ui/FormControls';

/**
 * «Hay una versión nueva · Actualizar» (SIN-CONEXION.md, F1). Solo sale en el navegador que tiene la
 * app instalable (el ordenador del TPV). Nunca recarga sola: espera al botón, y el botón espera si
 * alguna pantalla tiene algo a medias (un carrito, una ventana abierta) o hay operaciones por enviar (F5).
 */
export function AvisoVersion() {
  const { versionNueva, ocupada } = useEstadoAplicacion();
  const { pendientes } = useEstadoCola();
  if (!versionNueva) return null;
  const texto =
    pendientes > 0
      ? 'Hay una versión nueva. Se podrá actualizar cuando se envíe lo pendiente.'
      : ocupada
        ? 'Hay una versión nueva. Termina lo que tienes a medias para actualizar.'
        : 'Hay una versión nueva.';

  return (
    <div
      role="status"
      className="no-print fixed bottom-3 left-3 z-[400] flex max-w-[calc(100vw-1.5rem)] items-center gap-3 rounded-r-md border border-vino/30 bg-marfil px-3 py-2 text-sm text-carbon shadow-lg"
    >
      <span>{texto}</span>
      <button
        type="button"
        onClick={() => dispositivo().aplicacion.actualizar()}
        disabled={ocupada}
        className={`inline-flex items-center gap-1.5 rounded-r-sm bg-vino px-3 py-1.5 font-semibold text-marfil disabled:opacity-40 ${focusRing}`}
      >
        <RefreshCw size={14} aria-hidden="true" /> Actualizar
      </button>
    </div>
  );
}
