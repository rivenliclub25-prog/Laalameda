// Reglas de la cola de operaciones (docs/operacion/SIN-CONEXION.md §6). No dependen del navegador:
// las usa la implementación del navegador (y la usaría la de escritorio) y tienen sus propias pruebas
// (reglas.test.ts).
import type { EstadoCola, NuevaOperacion, Operacion, ResultadoEnvio } from '@/plataforma/dispositivo/tipos';

/** Las operaciones ya confirmadas se guardan 30 días en el ordenador y después se borran (SC-D15). */
export const DIAS_GUARDADAS = 30;
const DIA_MS = 24 * 60 * 60 * 1000;

/** Errores que no se arreglan reintentando: la operación está mal formada. */
const DEFINITIVOS = new Set(['OPERACION_INVALIDA']);

/** «SC-0012». */
export function referencia(orden: number): string {
  return `SC-${String(orden).padStart(4, '0')}`;
}

/** La operación tal como se guarda la primera vez. */
export function operacionNueva(op: NuevaOperacion, orden: number, ahora: number): Operacion {
  return {
    ...op,
    orden,
    referencia: referencia(orden),
    estado: 'pendiente',
    intentos: 0,
    proximo_ms: 0,
    ultimo_error: null,
    respuesta: null,
    creada_ms: ahora,
    confirmada_ms: null,
    vista: false,
  };
}

/** Espera antes del siguiente intento: 2 s, 4 s, 8 s… hasta 1 minuto. */
export function esperaReintento(intentos: number): number {
  return Math.min(60_000, 2_000 * 2 ** Math.max(0, intentos - 1));
}

/** Las pendientes, en el orden en que se hicieron. */
export function pendientesEnOrden(ops: Operacion[]): Operacion[] {
  return ops.filter((o) => o.estado === 'pendiente').sort((a, b) => a.orden - b.orden);
}

export interface Decision {
  /** Lo que cambia en la operación. */
  cambios: Partial<Operacion>;
  /** Seguir con la siguiente de la cola. */
  seguir: boolean;
  /** Si el servidor respondió (para el indicador). */
  servidorResponde: boolean;
  /** Error para enseñar (null si fue bien). */
  error: string | null;
}

/**
 * Qué hacer con una operación según cómo fue el envío.
 * - El servidor respondió (aplicada o por revisar): sale de la cola. «Por revisar» no bloquea lo demás.
 * - Fallo de red, de sesión o del servidor: se queda y se reintenta más tarde, y se para la ronda
 *   para no desordenar la cola (la siguiente puede depender de esta).
 * - Operación mal formada: no se reintenta; queda guardada como «error» y la cola sigue.
 */
export function decidir(op: Operacion, r: ResultadoEnvio, ahora: number): Decision {
  if (r.tipo === 'respuesta') {
    return {
      cambios: { estado: r.respuesta.estado, respuesta: r.respuesta, ultimo_error: null, confirmada_ms: ahora, intentos: op.intentos + 1 },
      seguir: true,
      servidorResponde: true,
      error: null,
    };
  }
  if (!r.red && r.codigo !== null && DEFINITIVOS.has(r.codigo)) {
    return {
      cambios: { estado: 'error', ultimo_error: r.mensaje, confirmada_ms: ahora, intentos: op.intentos + 1 },
      seguir: true,
      servidorResponde: true,
      error: null,
    };
  }
  const intentos = op.intentos + 1;
  return {
    cambios: { intentos, proximo_ms: ahora + esperaReintento(intentos), ultimo_error: r.mensaje },
    seguir: false,
    servidorResponde: !r.red,
    error: r.mensaje,
  };
}

/** Cuándo toca la siguiente ronda (ms desde ahora), o null si no queda nada por enviar. */
export function proximaRonda(ops: Operacion[], ahora: number): number | null {
  const pend = pendientesEnOrden(ops);
  if (pend.length === 0) return null;
  return Math.max(0, pend[0].proximo_ms - ahora);
}

/** Las que ya se pueden borrar del ordenador: confirmadas sin avisos hace más de 30 días. */
export function paraBorrar(ops: Operacion[], ahora: number): string[] {
  const limite = ahora - DIAS_GUARDADAS * DIA_MS;
  return ops
    .filter((o) => o.estado === 'aplicada' && o.confirmada_ms !== null && o.confirmada_ms < limite)
    .map((o) => o.id);
}

/** Recuento para el indicador. */
export function resumen(ops: Operacion[]): Pick<EstadoCola, 'pendientes' | 'porRevisar'> {
  let pendientes = 0;
  let porRevisar = 0;
  for (const o of ops) {
    if (o.estado === 'pendiente') pendientes++;
    else if ((o.estado === 'por_revisar' || o.estado === 'error') && !o.vista) porRevisar++;
  }
  return { pendientes, porRevisar };
}

/** Lo que el TPV cuenta al servidor de su cola (F5): para el aviso al cerrar desde otro dispositivo. */
export interface Informe {
  pendientes: number;
  porRevisar: number;
  /** Hora (hecha_at) de la operación pendiente más antigua, o null si no hay. */
  masAntiguaAt: string | null;
}

/** Cada cuánto se informa aunque nada cambie (así el admin ve el último contacto). */
export const INFORMAR_CADA_MS = 2 * 60_000;

export function informeDe(ops: Operacion[]): Informe {
  const { pendientes, porRevisar } = resumen(ops);
  const primera = pendientesEnOrden(ops)[0];
  return { pendientes, porRevisar, masAntiguaAt: primera ? primera.hecha_at : null };
}

/** Se informa si cambió algo o si hace rato del último informe que llegó. */
export function debeInformar(ultimo: { informe: Informe; ms: number } | null, actual: Informe, ahora: number): boolean {
  if (!ultimo) return true;
  const a = ultimo.informe;
  if (a.pendientes !== actual.pendientes || a.porRevisar !== actual.porRevisar || a.masAntiguaAt !== actual.masAntiguaAt) return true;
  return ahora - ultimo.ms >= INFORMAR_CADA_MS;
}
