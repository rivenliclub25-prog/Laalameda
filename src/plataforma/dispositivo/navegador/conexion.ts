// Conexión según el navegador (F1). F3 añade un ping corto a Supabase: navigator.onLine dice si hay
// red en el ordenador, no si Internet o Supabase responden.
import type { Conexion } from '@/plataforma/dispositivo/tipos';

export function crearConexion(): Conexion {
  return {
    enLinea: () => navigator.onLine,
    suscribir(aviso) {
      window.addEventListener('online', aviso);
      window.addEventListener('offline', aviso);
      return () => {
        window.removeEventListener('online', aviso);
        window.removeEventListener('offline', aviso);
      };
    },
  };
}
