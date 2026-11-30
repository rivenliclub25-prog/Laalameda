import { lazy, type ComponentType } from 'react';

/**
 * Carga diferida de una página (ARQUITECTURA.md, A1b): su código se descarga al entrar en ella.
 *
 * Tras cada publicación, GitHub Pages cambia el nombre de esos archivos. Una pestaña abierta desde
 * antes (el TPV toda la noche) pediría uno que ya no existe: en ese caso la web se recarga sola una
 * vez para coger la versión nueva. Si vuelve a fallar (p. ej. sin conexión), el error llega a
 * `PaginaDiferida`, que muestra el aviso con «Recargar».
 */
const CLAVE = 'alameda-recarga-por-version';

/** Sirve para páginas sin props y para pestañas del panel que reciben datos (A3e). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- el mismo límite que pide React.lazy
export function lazyPagina<K extends string, C extends ComponentType<any>>(cargar: () => Promise<Record<K, C>>, nombre: K) {
  return lazy(async () => {
    try {
      const modulo = await cargar();
      try {
        sessionStorage.removeItem(CLAVE);
      } catch {
        // Sin almacenamiento: no pasa nada.
      }
      return { default: modulo[nombre] };
    } catch (error) {
      let yaRecargada = true;
      try {
        yaRecargada = sessionStorage.getItem(CLAVE) === '1';
        if (!yaRecargada) sessionStorage.setItem(CLAVE, '1');
      } catch {
        // Sin almacenamiento no se puede evitar un bucle de recargas: no se recarga.
      }
      if (!yaRecargada) {
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw error;
    }
  });
}
