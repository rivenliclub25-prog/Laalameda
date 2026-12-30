// La caja cuando no hay red (SIN-CONEXION.md §8, F3; SC-D1). Se guarda en el ordenador el último estado
// conocido y la hora de cierre; sin red, se decide con eso. Iniciar la caja sin red es una operación de
// la cola, como una venta: llega al servidor antes que las ventas de esa jornada.
import { storageKey } from '@/plataforma/lib/entorno';
import { dispositivo } from '@/plataforma/dispositivo';
import { jornadaDe } from '@/areas/operacion/caja/jornadaLocal';
import type { EstadoCaja } from '@/areas/operacion/caja/apertura';

const CLAVE = storageKey('alameda-caja-v1');

interface Guardado {
  estado: EstadoCaja | null;
  horaCierre: string;
  /** Caja iniciada en este ordenador sin red (aún sin confirmar por el servidor). */
  sinConexion: { jornada: string; efectivo_centimos: number; abierta_at: string; notas: string | null } | null;
}

function leer(): Guardado {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Guardado | null;
    if (g && typeof g.horaCierre === 'string') return g;
  } catch {
    // Copia estropeada: se empieza de cero.
  }
  return { estado: null, horaCierre: '03:00:00', sinConexion: null };
}

function escribir(g: Guardado) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(g));
  } catch {
    // Sin espacio: no pasa nada, con red se vuelve a pedir.
  }
}

/** Con red: guarda lo que dijo el servidor (y la hora de cierre, si se conoce). */
export function guardarEstadoCaja(estado: EstadoCaja, horaCierre?: string) {
  const g = leer();
  escribir({
    estado,
    horaCierre: horaCierre ?? g.horaCierre,
    // Si el servidor ya conoce la caja de esa jornada, la de «sin conexión» sobra.
    sinConexion: g.sinConexion && !(estado.jornada === g.sinConexion.jornada && estado.abierta) ? g.sinConexion : null,
  });
}

/** Sin red: el estado de la caja de la jornada de ahora, según lo guardado en el ordenador. */
export function estadoCajaSinConexion(ahora = new Date()): EstadoCaja {
  const g = leer();
  const jornada = jornadaDe(ahora, g.horaCierre);
  if (g.estado && g.estado.jornada === jornada && g.estado.abierta) return g.estado;
  if (g.sinConexion && g.sinConexion.jornada === jornada) {
    return {
      jornada,
      actual: true,
      abierta: true,
      apertura: {
        efectivo_centimos: g.sinConexion.efectivo_centimos,
        version: 1,
        desglose: null,
        fondo_anterior_centimos: null,
        notas: g.sinConexion.notas,
        abierta_por: null,
        abierta_por_nombre: 'sin conexión',
        abierta_at: g.sinConexion.abierta_at,
      },
      fondo_propuesto_centimos: null,
      fondo_jornada: null,
    };
  }
  return {
    jornada,
    actual: true,
    abierta: false,
    apertura: null,
    // El fondo que se dejó en el último cierre, si el ordenador lo sabía para esta jornada.
    fondo_propuesto_centimos: g.estado && g.estado.jornada === jornada ? g.estado.fondo_propuesto_centimos : null,
    fondo_jornada: null,
  };
}

/** Inicia la caja sin red: la guarda en la cola. Devuelve el error para el camarero, o null. */
export async function abrirCajaSinConexion(args: {
  efectivo: number;
  desglose: Record<string, number> | null;
  notas: string | null;
  hechaPor: string;
}): Promise<{ estado: EstadoCaja | null; error: string | null }> {
  const abierta_at = new Date().toISOString();
  const jornada = jornadaDe(new Date(abierta_at), leer().horaCierre);
  try {
    await dispositivo().cola.guardar({
      id: crypto.randomUUID(),
      tipo: 'abrir_caja',
      hecha_at: abierta_at,
      hecha_por: args.hechaPor,
      datos: { efectivo_centimos: args.efectivo, desglose: args.desglose, notas: args.notas },
      mostrado: { jornada, efectivo_centimos: args.efectivo },
    });
  } catch (e) {
    console.error('[caja] No se pudo guardar la apertura sin conexión:', e);
    return { estado: null, error: 'No se ha podido guardar en este ordenador. Inicia la caja cuando vuelva Internet.' };
  }
  const g = leer();
  escribir({ ...g, sinConexion: { jornada, efectivo_centimos: args.efectivo, abierta_at, notas: args.notas } });
  return { estado: estadoCajaSinConexion(new Date(abierta_at)), error: null };
}
