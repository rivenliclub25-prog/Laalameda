// La implementación de la capa del dispositivo para el navegador (PWA). La monta plataforma/app.
import type { Dispositivo, Servidor } from '@/plataforma/dispositivo/tipos';
import { crearAplicacion } from '@/plataforma/dispositivo/navegador/aplicacion';
import { crearCola } from '@/plataforma/dispositivo/navegador/cola';
import { crearConexion } from '@/plataforma/dispositivo/navegador/conexion';
import { crearCopias } from '@/plataforma/dispositivo/navegador/copias';
import { crearImpresora } from '@/plataforma/dispositivo/navegador/impresora';

export function crearDispositivoNavegador(servidor: Servidor): Dispositivo {
  const conexion = crearConexion();
  return {
    aplicacion: crearAplicacion(),
    impresora: crearImpresora(),
    conexion,
    cola: crearCola(servidor, (r) => conexion.servidor(r)),
    copias: crearCopias(),
  };
}
