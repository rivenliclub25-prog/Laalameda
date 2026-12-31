// Cola de operaciones en el navegador (docs/operacion/SIN-CONEXION.md §6): IndexedDB con Dexie y
// envío en orden desde UNA sola pestaña (Web Locks). Las reglas (orden, reintentos, limpieza) están en
// dispositivo/cola/reglas.ts; aquí solo se guarda, se envía y se avisa a la pantalla.
import { liveQuery } from 'dexie';
import { storageKey } from '@/plataforma/lib/entorno';
import {
  debeInformar,
  decidir,
  informeDe,
  operacionNueva,
  paraBorrar,
  pendientesEnOrden,
  proximaRonda,
  resumen,
  type Informe,
} from '@/plataforma/dispositivo/cola/reglas';
import type { Cola, EstadoCola, NuevaOperacion, Operacion, Servidor } from '@/plataforma/dispositivo/tipos';
import { abrirBaseDatos, NOMBRE_BASE, type BaseDatos } from '@/plataforma/dispositivo/navegador/baseDatos';

type Almacen = BaseDatos;

/** Con esta marca, otras páginas del mismo ordenador (p. ej. «Mi perfil») saben que hay cola. */
const MARCA = storageKey('alameda-cola-usada-v1');
/** Con red y nada pendiente, se comprueba el servidor cada 30 s; sin respuesta, cada 10 s. */
const COMPROBAR_MS = 30_000;
const COMPROBAR_SIN_RED_MS = 10_000;

export function crearCola(servidor: Servidor, alCambiarServidor: (responde: boolean | null) => void): Cola {
  const nombre = NOMBRE_BASE;
  let db: Almacen | null = null;
  let abriendo: Promise<Almacen> | null = null;
  let soyQuienEnvia = false;
  let enviando = false;
  let temporizador = 0;
  let ops: Operacion[] = [];
  let ultimoInforme: { informe: Informe; ms: number } | null = null;
  let estado: EstadoCola = {
    lista: false,
    pendientes: 0,
    porRevisar: 0,
    sincronizando: false,
    servidorResponde: null,
    persistente: null,
    error: null,
  };
  const avisos = new Set<() => void>();

  const cambiar = (parcial: Partial<EstadoCola>) => {
    estado = { ...estado, ...parcial };
    if ('servidorResponde' in parcial) alCambiarServidor(estado.servidorResponde);
    avisos.forEach((a) => a());
  };

  const abrir = (): Promise<Almacen> => {
    if (db) return Promise.resolve(db);
    if (!abriendo) {
      abriendo = (async () => {
        const nueva = await abrirBaseDatos();
        db = nueva;
        localStorage.setItem(MARCA, '1');
        // También avisa de los cambios hechos en otra pestaña del mismo ordenador.
        liveQuery(() => nueva.operaciones.toArray()).subscribe({
          next: (todas) => {
            ops = todas;
            cambiar({ lista: true, ...resumen(todas) });
          },
        });
        await recargar();
        return nueva;
      })().catch((e) => {
        abriendo = null;
        throw e;
      });
    }
    return abriendo;
  };

  async function recargar() {
    if (!db) return;
    ops = await db.operaciones.toArray();
    cambiar({ lista: true, ...resumen(ops) });
  }

  /** Id fijo de este ordenador (para el aviso al cerrar, F5). */
  async function idDispositivo(almacen: Almacen): Promise<string> {
    const guardado = (await almacen.meta.get('dispositivo'))?.valor;
    if (typeof guardado === 'string') return guardado;
    const nuevo = crypto.randomUUID();
    await almacen.meta.put({ clave: 'dispositivo', valor: nuevo });
    return nuevo;
  }

  /** Cuenta al servidor lo que queda por enviar, si cambió o si hace rato. Nunca falla. */
  async function informar() {
    if (!db || estado.servidorResponde === false || !navigator.onLine) return;
    const actual = informeDe(ops);
    if (!debeInformar(ultimoInforme, actual, Date.now())) return;
    try {
      if (await servidor.informar(await idDispositivo(db), actual)) ultimoInforme = { informe: actual, ms: Date.now() };
    } catch {
      // Solo es un aviso: se intenta en la siguiente ronda.
    }
  }

  const programar = (ms: number) => {
    window.clearTimeout(temporizador);
    temporizador = window.setTimeout(() => void ronda(), ms);
  };

  /** Envía las pendientes en orden. Solo la pestaña que tiene el candado. */
  async function ronda() {
    if (!soyQuienEnvia || enviando || !db) return;
    enviando = true;
    try {
      await recargar();
      const pendientes = pendientesEnOrden(ops);
      if (pendientes.length === 0) {
        // Nada que enviar: solo se comprueba si el servidor responde (para el indicador).
        cambiar({ servidorResponde: navigator.onLine ? await servidor.responde() : false });
        return;
      }
      cambiar({ sincronizando: true });
      for (const op of pendientes) {
        if (op.proximo_ms > Date.now()) break; // le toca esperar: no se adelanta a las demás
        const r = await servidor.enviar(op);
        const d = decidir(op, r, Date.now());
        await db.operaciones.update(op.id, d.cambios);
        cambiar({ servidorResponde: d.servidorResponde, error: d.error });
        if (!d.seguir) break;
      }
      const borrar = paraBorrar(await db.operaciones.toArray(), Date.now());
      if (borrar.length) await db.operaciones.bulkDelete(borrar);
    } catch (e) {
      cambiar({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      enviando = false;
      await recargar();
      cambiar({ sincronizando: false });
      await informar();
      const siguiente = proximaRonda(ops, Date.now());
      programar(siguiente ?? (estado.servidorResponde === false ? COMPROBAR_SIN_RED_MS : COMPROBAR_MS));
    }
  }

  const empezarAEnviar = () => {
    soyQuienEnvia = true;
    void ronda();
  };

  const cola: Cola = {
    async preparar() {
      await abrir();
      if (navigator.storage?.persist) {
        const ya = (await navigator.storage.persisted?.()) ?? false;
        cambiar({ persistente: ya || (await navigator.storage.persist().catch(() => false)) });
      }
      window.addEventListener('online', () => void ronda());
      window.addEventListener('offline', () => cambiar({ servidorResponde: false }));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void ronda();
      });
      // Una sola pestaña envía: la que consigue el candado lo guarda mientras está abierta.
      if (navigator.locks?.request) {
        void navigator.locks.request(`${nombre}-envio`, () => {
          empezarAEnviar();
          return new Promise<void>(() => {});
        });
      } else {
        empezarAEnviar();
      }
    },

    async guardar(nueva: NuevaOperacion) {
      const almacen = await abrir();
      const guardada = await almacen.transaction('rw', almacen.operaciones, almacen.meta, async () => {
        const existe = await almacen.operaciones.get(nueva.id);
        if (existe) return existe;
        const orden = Number((await almacen.meta.get('orden'))?.valor ?? 0) + 1;
        await almacen.meta.put({ clave: 'orden', valor: orden });
        const op = operacionNueva(nueva, orden, Date.now());
        await almacen.operaciones.add(op);
        return op;
      });
      await recargar();
      if (soyQuienEnvia) programar(0);
      return guardada;
    },

    async lista() {
      const almacen = await abrir();
      return (await almacen.operaciones.toArray()).sort((a, b) => b.orden - a.orden);
    },

    estado: () => estado,

    suscribir(aviso) {
      avisos.add(aviso);
      // Fuera del TPV solo se abre si este ordenador ya tiene cola (p. ej. «Mi perfil» en el TPV).
      if (!db && localStorage.getItem(MARCA)) void abrir().catch(() => {});
      return () => avisos.delete(aviso);
    },

    reintentar() {
      if (!db) return;
      void (async () => {
        await db!.operaciones.where('estado').equals('pendiente').modify({ proximo_ms: 0 });
        if (soyQuienEnvia) programar(0);
      })();
    },

    async marcarVistas() {
      const almacen = await abrir();
      await almacen.operaciones.filter((o) => (o.estado === 'por_revisar' || o.estado === 'error') && !o.vista).modify({ vista: true });
      await recargar();
    },

    async exportar() {
      const lista = await cola.lista();
      return JSON.stringify({ generado_at: new Date().toISOString(), almacen: nombre, operaciones: lista }, null, 2);
    },
  };
  return cola;
}
