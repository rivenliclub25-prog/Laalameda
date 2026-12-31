// La base de datos del ordenador (IndexedDB con Dexie), con el entorno en el nombre: la cola de
// operaciones (F3) y las copias de lo último que se leyó del servidor (F4). Una sola conexión.
import Dexie, { type Table } from 'dexie';
import { storageKey } from '@/plataforma/lib/entorno';
import type { Operacion } from '@/plataforma/dispositivo/tipos';

export interface Meta {
  clave: string;
  valor: number | string;
}

export interface Copia {
  clave: string;
  valor: unknown;
  guardada_ms: number;
}

export class BaseDatos extends Dexie {
  operaciones!: Table<Operacion, string>;
  meta!: Table<Meta, string>;
  copias!: Table<Copia, string>;
  constructor(nombre: string) {
    super(nombre);
    this.version(1).stores({ operaciones: 'id, orden, estado', meta: 'clave' });
    // F4: copias de mesas y cuentas. Dexie conserva lo de la versión 1.
    this.version(2).stores({ operaciones: 'id, orden, estado', meta: 'clave', copias: 'clave' });
  }
}

export const NOMBRE_BASE = storageKey('alameda-tpv');

let abriendo: Promise<BaseDatos> | null = null;

export function abrirBaseDatos(): Promise<BaseDatos> {
  if (!abriendo) {
    abriendo = (async () => {
      const db = new BaseDatos(NOMBRE_BASE);
      await db.open();
      return db;
    })().catch((e) => {
      abriendo = null;
      throw e;
    });
  }
  return abriendo;
}
