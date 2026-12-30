// Las acciones de una cuenta de mesa o de barra (docs/operacion/SIN-CONEXION.md, F4). Con red y nada
// pendiente, las funciones de siempre. Sin red, o con operaciones por enviar (para no adelantarlas), van
// a la cola del ordenador con ids puestos por el TPV; la pantalla las ve al momento (proyeccion.ts).
import { useMemo } from 'react';
import { dispositivo, useEnLinea, useEstadoCola, type NuevaOperacion, type TipoOperacion } from '@/plataforma/dispositivo';
import { useAuth } from '@/plataforma/sesion/AuthContext';
import {
  abrirMesa,
  anadirLineas,
  anularLinea,
  cobrarCuenta,
  cobrarParte,
  lineaPorCobrar,
  newRequestId,
  registrarCuentaImpresa,
  servirLineas,
  type CuentaMesa,
  type ItemPedido,
  type LineaCuenta,
  type Metodo,
  type TipoLinea,
  type VentaResultado,
} from '@/areas/operacion/tpv';
import type { MostradoAnadir } from '@/areas/operacion/mesas/sinConexion/proyeccion';

type Resultado<T> = Promise<{ data: T | null; error: string | null }>;

/** Lo que vio el camarero de cada línea nueva (mismo orden que los items). */
export interface LineaMostrada {
  nombre: string;
  precio_centimos: number;
  tipo_linea: TipoLinea;
}

export interface AccionesCuenta {
  /** true: las acciones van a la cola (sin red o con pendientes). */
  sinRed: boolean;
  abrir(mesaId: string): Resultado<string>;
  anadir(orderId: string, items: ItemPedido[], requestId: string, mostradas: LineaMostrada[]): Resultado<unknown>;
  servir(itemIds: string[]): Resultado<unknown>;
  anular(itemId: string, motivo: string): Resultado<unknown>;
  cuentaImpresa(orderId: string): Resultado<unknown>;
  cobrarEntera(cuenta: CuentaMesa, metodo: Metodo): Resultado<VentaResultado>;
  cobrarParte(cuenta: CuentaMesa, items: { item_id: string; cantidad: number }[], metodo: Metodo, requestId: string): Resultado<VentaResultado>;
}

const SIN_GUARDAR = 'No se ha podido guardar en este ordenador. Inténtalo cuando vuelva Internet.';
const CLUB_SIN_RED = 'Las promos del club necesitan Internet para comprobar el ticket.';

/** Si una acción con red falla por la red, que la cola compruebe ya la conexión (el indicador cambia). */
async function conAviso<T>(r: Resultado<T>): Resultado<T> {
  const x = await r;
  if (x.error && /conectar|conexión/i.test(x.error)) dispositivo().cola.reintentar();
  return x;
}

/** conRed: siempre las funciones de siempre (la cuenta de un evento, que necesita Internet). */
export function useAccionesCuenta({ conRed = false }: { conRed?: boolean } = {}): AccionesCuenta {
  const enLinea = useEnLinea();
  const { pendientes } = useEstadoCola();
  const { user } = useAuth();
  const sinRed = !conRed && (!enLinea || pendientes > 0);

  return useMemo<AccionesCuenta>(() => {
    if (!sinRed) {
      return {
        sinRed,
        abrir: (mesaId) => conAviso(abrirMesa(mesaId)),
        anadir: (orderId, items, requestId) => conAviso(anadirLineas(orderId, items, requestId)),
        servir: (ids) => conAviso(servirLineas(ids)),
        anular: (id, motivo) => conAviso(anularLinea(id, motivo)),
        cuentaImpresa: (orderId) => conAviso(registrarCuentaImpresa(orderId)),
        cobrarEntera: (cuenta, metodo) => conAviso(cobrarCuenta(cuenta.id, metodo)),
        cobrarParte: (cuenta, items, metodo, requestId) => conAviso(cobrarParte(cuenta.id, items, metodo, requestId)),
      };
    }

    const guardar = async (tipo: TipoOperacion, datos: Record<string, unknown>, mostrado: Record<string, unknown> = {}, id = newRequestId()) => {
      if (!user) throw new Error('sin sesión');
      return dispositivo().cola.guardar({ id, tipo, hecha_at: new Date().toISOString(), hecha_por: user.id, datos, mostrado } satisfies NuevaOperacion);
    };
    const intentar = async <T>(f: () => Promise<T>): Resultado<T> => {
      try {
        return { data: await f(), error: null };
      } catch (e) {
        console.error('[tpv] No se pudo guardar la operación sin conexión:', e);
        return { data: null, error: user ? SIN_GUARDAR : 'La sesión no está disponible en este ordenador. Vuelve a entrar cuando haya Internet.' };
      }
    };

    /** La venta tal como se enseña al cobrar sin red (referencia «SC-»). */
    const ventaLocal = async (cuenta: CuentaMesa, lineas: { l: LineaCuenta; cantidad: number }[], datos: Record<string, unknown>, metodo: Metodo, id: string, quedan: boolean) => {
      const total = lineas.reduce((s, x) => s + x.l.precio_unitario_centimos * x.cantidad, 0);
      const op = await guardar(
        'cobrar',
        { order_id: cuenta.id, metodo, ...datos },
        { total_centimos: total, lineas: lineas.map((x) => ({ nombre: x.l.nombre, cantidad: x.cantidad, precio_centimos: x.l.precio_unitario_centimos })) },
        id
      );
      const venta: VentaResultado = {
        sale_id: op.id,
        numero: 0,
        referencia: op.referencia,
        bruto_centimos: total,
        total_centimos: total,
        metodo,
        cobrado_at: op.hecha_at,
        repetida: false,
        cuenta_cerrada: !quedan,
        lineas: lineas.map((x) => ({ product_id: x.l.product_id, nombre: x.l.nombre, cantidad: x.cantidad, precio_unitario_centimos: x.l.precio_unitario_centimos })),
      };
      return venta;
    };

    return {
      sinRed,
      abrir: (mesaId) =>
        intentar(async () => {
          const orderId = newRequestId();
          await guardar('abrir_cuenta', { order_id: orderId, mesa_id: mesaId });
          return orderId;
        }),
      anadir: async (orderId, items, requestId, mostradas) => {
        if (items.some((i) => 'ticket_codigo' in i && i.ticket_codigo)) return { data: null, error: CLUB_SIN_RED };
        return intentar(async () => {
          const conId = items.map((i) => ({ ...i, id: newRequestId(), precio_centimos: 0 }));
          conId.forEach((x, n) => (x.precio_centimos = mostradas[n]?.precio_centimos ?? 0));
          const mostrado: MostradoAnadir = { lineas: conId.map((x, n) => ({ id: x.id, nombre: mostradas[n]?.nombre ?? '', tipo_linea: mostradas[n]?.tipo_linea ?? 'producto' })) };
          return guardar('anadir', { order_id: orderId, items: conId }, mostrado as unknown as Record<string, unknown>, requestId);
        });
      },
      servir: (ids) => intentar(() => guardar('servir', { item_ids: ids })),
      anular: (id, motivo) => intentar(() => guardar('anular', { item_id: id, motivo })),
      cuentaImpresa: (orderId) => intentar(() => guardar('cuenta_impresa', { order_id: orderId })),
      cobrarEntera: (cuenta, metodo) =>
        intentar(() => {
          const lineas = cuenta.order_items.filter(lineaPorCobrar).map((l) => ({ l, cantidad: l.cantidad }));
          return ventaLocal(cuenta, lineas, { item_ids: lineas.map((x) => x.l.id), entera: true }, metodo, newRequestId(), false);
        }),
      cobrarParte: (cuenta, items, metodo, requestId) =>
        intentar(() => {
          const porCobrar = cuenta.order_items.filter(lineaPorCobrar);
          const elegidas = items
            .map((i) => ({ l: porCobrar.find((l) => l.id === i.item_id), cantidad: i.cantidad }))
            .filter((x): x is { l: LineaCuenta; cantidad: number } => !!x.l && x.cantidad > 0);
          const enteras = elegidas.filter((x) => x.cantidad >= x.l.cantidad);
          const partes = elegidas.filter((x) => x.cantidad < x.l.cantidad).map((x) => ({ item_id: x.l.id, cantidad: x.cantidad, nuevo_id: newRequestId() }));
          const unidadesElegidas = elegidas.reduce((s, x) => s + x.cantidad, 0);
          const unidadesPendientes = porCobrar.reduce((s, l) => s + l.cantidad, 0);
          return ventaLocal(cuenta, elegidas, { item_ids: enteras.map((x) => x.l.id), partes }, metodo, requestId, unidadesElegidas < unidadesPendientes);
        }),
    };
  }, [sinRed, user]);
}
