// La implementación de la capa del dispositivo para el navegador (PWA). La monta plataforma/app.
import type { Dispositivo, Servidor } from '@/plataforma/dispositivo/tipos';
import { crearAplicacion } from '@/plataforma/dispositivo/navegador/aplicacion';
import { crearCola } from '@/plataforma/dispositivo/navegador/cola';
import { crearConexion } from '@/plataforma/dispositivo/navegador/conexion';
import { crearCopias } from '@/plataforma/dispositivo/navegador/copias';
import { crearImpresora } from '@/plataforma/dispositivo/navegador/impresora';

export function crearDispositivoNavegador(servidor: Servidor): Dispositivo {
  const conexion = crearConexion();
  const aplicacion = crearAplicacion();
  const cola = crearCola(servidor, (r) => conexion.servidor(r));
  // F5: con operaciones por enviar, «Actualizar» espera (como con una venta a medias).
  cola.suscribir(() => aplicacion.marcarOcupada('cola-pendiente', cola.estado().pendientes > 0));
  return {
    aplicacion,
    impresora: crearImpresora(),
    conexion,
    cola,
    copias: crearCopias(),
  };
}
