// La implementación de la capa del dispositivo para el navegador (PWA). La monta plataforma/app.
import type { Dispositivo } from '@/plataforma/dispositivo/tipos';
import { crearAplicacion } from '@/plataforma/dispositivo/navegador/aplicacion';
import { crearConexion } from '@/plataforma/dispositivo/navegador/conexion';
import { crearImpresora } from '@/plataforma/dispositivo/navegador/impresora';

export function crearDispositivoNavegador(): Dispositivo {
  return {
    aplicacion: crearAplicacion(),
    impresora: crearImpresora(),
    conexion: crearConexion(),
  };
}
