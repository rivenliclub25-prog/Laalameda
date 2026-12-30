// Puerta de la capa del dispositivo (docs/operacion/SIN-CONEXION.md, §5; ARQUITECTURA.md, regla 7).
// plataforma/app monta la implementación al arrancar (hoy, la del navegador); las pantallas usan
// `dispositivo()` y los hooks de aquí, nunca dexie, el service worker ni window.print directamente.
import { useEffect, useId, useSyncExternalStore } from 'react';
import type { Dispositivo, EstadoAplicacion, EstadoCola } from '@/plataforma/dispositivo/tipos';

export type {
  Aplicacion,
  Cola,
  Conexion,
  Copias,
  Dispositivo,
  EstadoAplicacion,
  EstadoCola,
  EstadoOperacion,
  Impresora,
  NuevaOperacion,
  Operacion,
  RespuestaServidor,
  ResultadoEnvio,
  Servidor,
  TipoOperacion,
} from '@/plataforma/dispositivo/tipos';
export { referencia } from '@/plataforma/dispositivo/cola/reglas';

let actual: Dispositivo | null = null;

/** Lo llama plataforma/app una sola vez, antes de pintar nada. */
export function montarDispositivo(d: Dispositivo) {
  actual = d;
}

export function dispositivo(): Dispositivo {
  if (!actual) throw new Error('El dispositivo no está montado (plataforma/app/main.tsx).');
  return actual;
}

/** Estado de la app instalable (versión nueva, ocupada, lista sin red), para pintarlo. */
export function useEstadoAplicacion(): EstadoAplicacion {
  const { aplicacion } = dispositivo();
  return useSyncExternalStore(aplicacion.suscribir, aplicacion.estado);
}

/**
 * Marca que esta pantalla tiene algo a medias (un carrito, una ventana abierta): mientras tanto,
 * «Actualizar» espera (SIN-CONEXION.md, F1).
 */
export function useOcupada(ocupada: boolean) {
  const clave = useId();
  useEffect(() => {
    if (!ocupada) return;
    const { aplicacion } = dispositivo();
    aplicacion.marcarOcupada(clave, true);
    return () => aplicacion.marcarOcupada(clave, false);
  }, [ocupada, clave]);
}

/** true si hay red y el servidor responde (F3). */
export function useEnLinea(): boolean {
  const { conexion } = dispositivo();
  return useSyncExternalStore(conexion.suscribir, conexion.enLinea);
}

/** Estado de la cola de operaciones (pendientes, por revisar, sincronizando…), para pintarlo. */
export function useEstadoCola(): EstadoCola {
  const { cola } = dispositivo();
  return useSyncExternalStore(cola.suscribir, cola.estado);
}
