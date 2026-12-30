// Interfaces de la capa del dispositivo (docs/operacion/SIN-CONEXION.md, §5; ARQUITECTURA.md, regla 7).
// Las pantallas solo conocen estas interfaces. Hoy las implementa el navegador (dispositivo/navegador);
// si el TPV pasa a ser una aplicación de escritorio, solo cambia esa implementación.
// F1: Aplicacion, Impresora y una Conexion básica. F3 añade AlmacenLocal, ColaOperaciones y Sincronizador.

/** Algo que se puede escuchar: devuelve la función para dejar de escuchar. */
export type Suscribir = (aviso: () => void) => () => void;

export interface EstadoAplicacion {
  /** Hay una versión nueva descargada, esperando a «Actualizar». */
  versionNueva: boolean;
  /** Alguna pantalla tiene algo a medias (carrito, ventana abierta): no se puede actualizar ahora. */
  ocupada: boolean;
  /** El código ya está guardado y la app abre sin red. */
  listaSinRed: boolean;
}

export interface Aplicacion {
  /**
   * Prepara la app instalable. Con `forzar`, la registra (el TPV); sin él, solo si este navegador ya la
   * tenía (así el panel del ordenador del TPV también ve «Actualizar», y los clientes nunca la reciben).
   */
  arrancar(forzar: boolean): void;
  estado(): EstadoAplicacion;
  suscribir: Suscribir;
  /** Marca (o desmarca) que una pantalla tiene algo a medias. `clave` distingue quién lo marca. */
  marcarOcupada(clave: string, ocupada: boolean): void;
  /** Aplica la versión nueva y recarga. No hace nada si está ocupada. */
  actualizar(): void;
}

export interface Impresora {
  /** Imprime la hoja marcada con `.print-area` (justificante y cuenta en 80 mm; cierre y evento en A4). */
  area(): void;
  /** Imprime la página tal cual (p. ej. la hoja de códigos QR). */
  pagina(): void;
}

export interface Conexion {
  /**
   * Si el ordenador dice tener red. F1 solo usa lo que dice el navegador; F3 añade comprobar que
   * Supabase responde de verdad (`navigator.onLine` no basta para enviar la cola).
   */
  enLinea(): boolean;
  suscribir: Suscribir;
}

export interface Dispositivo {
  aplicacion: Aplicacion;
  impresora: Impresora;
  conexion: Conexion;
}
