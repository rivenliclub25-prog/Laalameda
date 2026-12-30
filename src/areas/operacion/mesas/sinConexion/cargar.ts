// Leer mesas y cuentas abiertas con o sin red (docs/operacion/SIN-CONEXION.md, F4).
// Con red: del servidor, y se guarda una copia en el ordenador. Sin red (o si el servidor no
// responde): la última copia. En los dos casos se suman las operaciones de la cola que aún no
// están en lo leído, para que la pantalla enseñe lo que el camarero ya hizo.
import { fetchCuentasAbiertas, fetchMesas, type CuentaMesa, type Mesa } from '@/areas/operacion/tpv';
import { dispositivo } from '@/plataforma/dispositivo';
import { proyectarCuentas } from '@/areas/operacion/mesas/sinConexion/proyeccion';

const COPIA_MESAS = 'pos-mesas';
const COPIA_CUENTAS = 'pos-cuentas';

export interface MesasCargadas {
  mesas: Mesa[];
  cuentas: CuentaMesa[];
  error: string | null;
  /** Si lo que se enseña es la copia del ordenador: la hora en que se guardó (ms). */
  copiaDe: number | null;
}

export async function cargarMesasYCuentas(): Promise<MesasCargadas> {
  const d = dispositivo();
  let mesas: Mesa[] | null = null;
  let cuentas: CuentaMesa[] | null = null;
  let leidoMs = 0;
  let error: string | null = null;

  if (d.conexion.enLinea()) {
    const [m, c] = await Promise.all([fetchMesas(), fetchCuentasAbiertas()]);
    if (!m.error && !c.error) {
      mesas = m.mesas;
      cuentas = c.cuentas;
      leidoMs = Date.now();
      await Promise.all([d.copias.guardar(COPIA_MESAS, mesas), d.copias.guardar(COPIA_CUENTAS, cuentas)]);
    } else {
      error = m.error ?? c.error;
    }
  }

  let copiaDe: number | null = null;
  if (!mesas || !cuentas) {
    const [cm, cc] = await Promise.all([d.copias.leer<Mesa[]>(COPIA_MESAS), d.copias.leer<CuentaMesa[]>(COPIA_CUENTAS)]);
    if (!cm || !cc) {
      return {
        mesas: [],
        cuentas: [],
        error: error ?? 'Sin conexión y sin una copia de las mesas en este ordenador. Abre el TPV una vez con Internet.',
        copiaDe: null,
      };
    }
    mesas = cm.valor;
    cuentas = cc.valor;
    leidoMs = cc.guardada_ms;
    copiaDe = Math.min(cm.guardada_ms, cc.guardada_ms);
    error = null;
  }

  const ops = await d.cola.lista();
  return { mesas, cuentas: proyectarCuentas(cuentas, ops, leidoMs), error, copiaDe };
}
