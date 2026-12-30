// Conexión real (F3): el ordenador tiene red (navigator.onLine) Y el servidor responde. Lo segundo lo
// sabe la cola, que habla con Supabase; aquí se juntan las dos cosas para la pantalla.
import type { Conexion } from '@/plataforma/dispositivo/tipos';

export interface ConexionNavegador extends Conexion {
  /** Lo llama la cola tras cada intento de hablar con el servidor. */
  servidor(responde: boolean | null): void;
}

export function crearConexion(): ConexionNavegador {
  let responde: boolean | null = null;
  const avisos = new Set<() => void>();
  const avisar = () => avisos.forEach((a) => a());
  return {
    enLinea: () => navigator.onLine && responde !== false,
    servidor(r) {
      if (r === responde) return;
      responde = r;
      avisar();
    },
    suscribir(aviso) {
      avisos.add(aviso);
      window.addEventListener('online', aviso);
      window.addEventListener('offline', aviso);
      return () => {
        avisos.delete(aviso);
        window.removeEventListener('online', aviso);
        window.removeEventListener('offline', aviso);
      };
    },
  };
}
