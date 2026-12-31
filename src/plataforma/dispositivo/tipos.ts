// Interfaces de la capa del dispositivo (docs/operacion/SIN-CONEXION.md, §5; ARQUITECTURA.md, regla 7).
// Las pantallas solo conocen estas interfaces. Hoy las implementa el navegador (dispositivo/navegador);
// si el TPV pasa a ser una aplicación de escritorio, solo cambia esa implementación.
// F1: Aplicacion, Impresora y Conexion. F3: la cola de operaciones (Cola) y la conexión real con el servidor.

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
   * Si se puede hablar con el servidor: el ordenador tiene red **y** Supabase responde (F3).
   * `navigator.onLine` solo dice lo primero.
   */
  enLinea(): boolean;
  suscribir: Suscribir;
}

// ---------------------------------------------------------------------
// Cola de operaciones (SIN-CONEXION.md §6). Cada operación se guarda en el ordenador ANTES de
// confirmarla en pantalla y solo sale de la cola cuando el servidor la confirma.
// ---------------------------------------------------------------------

export type TipoOperacion =
  | 'abrir_caja'
  | 'venta_rapida'
  | 'abrir_cuenta'
  | 'anadir'
  | 'anular'
  | 'servir'
  | 'cuenta_impresa'
  | 'cobrar';

/**
 * pendiente: por enviar. aplicada / por_revisar: lo que respondió el servidor (pos_sincronizar).
 * error: el servidor la rechazó por mal formada (no se reintenta; se guarda para exportarla).
 */
export type EstadoOperacion = 'pendiente' | 'aplicada' | 'por_revisar' | 'error';

/** Lo que devuelve pos_sincronizar (F2). */
export interface RespuestaServidor {
  id: string;
  estado: 'aplicada' | 'por_revisar';
  avisos: string[];
  resultado: unknown;
  motivo: string | null;
  repetida: boolean;
}

/** Lo que pone la pantalla al guardar una operación. */
export interface NuevaOperacion {
  /** uuid de la operación (la clave para no duplicar al reintentar). */
  id: string;
  tipo: TipoOperacion;
  /** Hora real en que se hizo (ISO). */
  hecha_at: string;
  /** Camarero que la hizo (auth.uid). */
  hecha_por: string;
  datos: Record<string, unknown>;
  /** Lo que vio el camarero (nombres, precios, total), para revisar. */
  mostrado: Record<string, unknown>;
}

export interface Operacion extends NuevaOperacion {
  /** Orden de llegada en este ordenador (1, 2, 3…): se envían en este orden. */
  orden: number;
  /** Referencia local para el justificante: «SC-0012». */
  referencia: string;
  estado: EstadoOperacion;
  intentos: number;
  /** No antes de esta hora (ms) se vuelve a intentar. */
  proximo_ms: number;
  ultimo_error: string | null;
  respuesta: RespuestaServidor | null;
  creada_ms: number;
  /** Cuándo la confirmó el servidor (ms). */
  confirmada_ms: number | null;
  /** El camarero ya vio el aviso «por revisar» en este ordenador. */
  vista: boolean;
}

export interface EstadoCola {
  /** La cola está lista (se abrió el almacén del ordenador). */
  lista: boolean;
  pendientes: number;
  /** Por revisar o rechazadas que el camarero aún no ha visto. */
  porRevisar: number;
  sincronizando: boolean;
  /** true / false según el último intento de hablar con el servidor; null si aún no se sabe. */
  servidorResponde: boolean | null;
  /** El navegador garantiza no borrar la cola (almacenamiento persistente). null si no se sabe. */
  persistente: boolean | null;
  /** Último error al enviar (texto para el camarero). */
  error: string | null;
}

export interface Cola {
  /**
   * Abre el almacén y empieza a enviar (solo el TPV la llama). Pide almacenamiento persistente.
   * Si hay varias pestañas abiertas, solo una envía.
   */
  preparar(): Promise<void>;
  /**
   * Guarda la operación en el ordenador. Si falla (no hay almacén), lanza un error: la pantalla NO
   * debe dar la operación por hecha. Si ya existía ese id, devuelve la guardada.
   */
  guardar(op: NuevaOperacion): Promise<Operacion>;
  /** Todas las operaciones guardadas, de la más reciente a la más antigua. */
  lista(): Promise<Operacion[]>;
  estado(): EstadoCola;
  suscribir: Suscribir;
  /** Intenta enviar ya (sin esperar al siguiente reintento). */
  reintentar(): void;
  /** El camarero vio los avisos «por revisar». */
  marcarVistas(): Promise<void>;
  /** Copia de seguridad: todas las operaciones en JSON. */
  exportar(): Promise<string>;
}

/**
 * Copias de lo último que se leyó del servidor (mesas, cuentas abiertas), para trabajar sin red (F4).
 * Si no se puede leer o guardar, no falla: devuelve null o no hace nada.
 */
export interface Copias {
  leer<T>(clave: string): Promise<{ valor: T; guardada_ms: number } | null>;
  guardar<T>(clave: string, valor: T): Promise<void>;
}

/** Cómo terminó un envío al servidor (lo devuelve quien sabe hablar con Supabase). */
export type ResultadoEnvio =
  | { tipo: 'respuesta'; respuesta: RespuestaServidor }
  | { tipo: 'fallo'; red: boolean; codigo: string | null; mensaje: string };

/** Lo que la cola necesita del servidor; lo pone plataforma/app al montar el dispositivo. */
export interface Servidor {
  enviar(op: Operacion): Promise<ResultadoEnvio>;
  /** Una comprobación corta de que el servidor responde. */
  responde(): Promise<boolean>;
  /**
   * Cuenta al servidor lo que este ordenador tiene por enviar (F5, aviso al cerrar la jornada desde
   * otro dispositivo). true si llegó.
   */
  informar(dispositivo: string, informe: { pendientes: number; porRevisar: number; masAntiguaAt: string | null }): Promise<boolean>;
}

export interface Dispositivo {
  aplicacion: Aplicacion;
  impresora: Impresora;
  conexion: Conexion;
  cola: Cola;
  copias: Copias;
}
