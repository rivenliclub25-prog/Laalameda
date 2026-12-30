// Copias de lo último que se leyó del servidor (mesas, cuentas abiertas), para el TPV sin red (F4).
import { abrirBaseDatos } from '@/plataforma/dispositivo/navegador/baseDatos';
import type { Copias } from '@/plataforma/dispositivo/tipos';

export function crearCopias(): Copias {
  return {
    async leer<T>(clave: string) {
      try {
        const c = await (await abrirBaseDatos()).copias.get(clave);
        return c ? { valor: c.valor as T, guardada_ms: c.guardada_ms } : null;
      } catch {
        return null;
      }
    },
    async guardar<T>(clave: string, valor: T) {
      try {
        await (await abrirBaseDatos()).copias.put({ clave, valor, guardada_ms: Date.now() });
      } catch {
        // Sin almacén: con red se vuelve a leer del servidor.
      }
    },
  };
}
