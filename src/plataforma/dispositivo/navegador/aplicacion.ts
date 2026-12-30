// La app instalable en el navegador (SIN-CONEXION.md, F1): registra el service worker que genera
// vite-plugin-pwa y avisa de las versiones nuevas. Nunca recarga sola.
import { registerSW } from 'virtual:pwa-register';
import type { Aplicacion, EstadoAplicacion } from '@/plataforma/dispositivo/tipos';

/** Cada cuánto se pregunta si hay versión nueva (el TPV puede estar abierto toda la noche). */
const COMPROBAR_CADA_MS = 30 * 60 * 1000;

export function crearAplicacion(): Aplicacion {
  const avisos = new Set<() => void>();
  const ocupadas = new Set<string>();
  let estado: EstadoAplicacion = { versionNueva: false, ocupada: false, listaSinRed: false };
  let arrancada = false;
  let aplicar: ((recargar?: boolean) => Promise<void>) | null = null;

  const cambiar = (parcial: Partial<EstadoAplicacion>) => {
    estado = { ...estado, ...parcial };
    avisos.forEach((a) => a());
  };

  const registrar = () => {
    if (arrancada) return;
    arrancada = true;
    // El manifest no va en index.html (vite.config.ts): así solo se ofrece instalar desde el TPV.
    if (!document.querySelector('link[rel="manifest"]')) {
      const enlace = document.createElement('link');
      enlace.rel = 'manifest';
      enlace.href = `${import.meta.env.BASE_URL}manifest.webmanifest`;
      document.head.appendChild(enlace);
    }
    aplicar = registerSW({
      immediate: true,
      onNeedRefresh: () => cambiar({ versionNueva: true }),
      onOfflineReady: () => cambiar({ listaSinRed: true }),
      onRegisteredSW: (_url, registro) => {
        if (!registro) return;
        if (registro.active) cambiar({ listaSinRed: true });
        window.setInterval(() => {
          if (navigator.onLine) registro.update().catch(() => undefined);
        }, COMPROBAR_CADA_MS);
      },
      onRegisterError: (error) => console.warn('[tpv] No se pudo preparar la app sin conexión:', error),
    });
  };

  return {
    arrancar(forzar) {
      if (arrancada || !('serviceWorker' in navigator)) return;
      if (forzar) {
        registrar();
        return;
      }
      // Sin forzar: solo si este navegador ya tenía la app (el ordenador del TPV).
      navigator.serviceWorker
        .getRegistration()
        .then((r) => {
          if (r) registrar();
        })
        .catch(() => undefined);
    },
    estado: () => estado,
    suscribir(aviso) {
      avisos.add(aviso);
      return () => avisos.delete(aviso);
    },
    marcarOcupada(clave, ocupada) {
      if (ocupada) ocupadas.add(clave);
      else ocupadas.delete(clave);
      if (estado.ocupada !== ocupadas.size > 0) cambiar({ ocupada: ocupadas.size > 0 });
    },
    actualizar() {
      if (estado.ocupada || !aplicar) return;
      void aplicar(true);
    },
  };
}
