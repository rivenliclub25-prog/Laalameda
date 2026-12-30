// Las cuentas tal como las ve el TPV sin red (docs/operacion/SIN-CONEXION.md, F4): la última copia del
// servidor más las operaciones de la cola que todavía no están en esa copia. No depende del navegador
// (tiene sus pruebas en proyeccion.test.ts).
import type { CuentaMesa, LineaCuenta, TipoLinea } from '@/areas/operacion/tpv';
import type { Operacion } from '@/plataforma/dispositivo';

/** Lo que guarda «mostrado» en una operación «anadir»: el nombre y el tipo de cada línea nueva. */
export interface MostradoAnadir {
  lineas: { id: string; nombre: string; tipo_linea: TipoLinea }[];
}

/** Las ventas hechas sin red se marcan así en sale_id hasta que llegan al servidor. */
export const VENTA_LOCAL = 'local:';

interface ItemOp {
  id: string;
  product_id?: number;
  promo_id?: string;
  cantidad: number;
  precio_centimos: number;
  notas?: string | null;
}

/**
 * Aplica a la copia las operaciones que aún no están en ella: las pendientes y las que el servidor
 * confirmó después de guardar la copia (`copiaMs`). Devuelve solo las cuentas que siguen abiertas.
 */
export function proyectarCuentas(copia: CuentaMesa[], ops: Operacion[], copiaMs: number): CuentaMesa[] {
  const cuentas = new Map<string, CuentaMesa>(copia.map((c) => [c.id, { ...c, order_items: c.order_items.map((l) => ({ ...l })) }]));
  // Id local de una cuenta → la cuenta del servidor (la mesa ya estaba abierta, SC-D10).
  const alias = new Map<string, string>();
  for (const op of ops) {
    if (op.tipo !== 'abrir_cuenta' || !op.respuesta) continue;
    const local = (op.datos as { order_id: string }).order_id;
    const delServidor = (op.respuesta.resultado as { order_id?: string } | null)?.order_id;
    if (delServidor && delServidor !== local) alias.set(local, delServidor);
  }
  const cuentaDe = (id: string) => cuentas.get(alias.get(id) ?? id);
  const lineaDe = (id: string) => {
    for (const c of cuentas.values()) {
      const l = c.order_items.find((x) => x.id === id);
      if (l) return { c, l };
    }
    return null;
  };

  const aplicar = [...ops]
    .filter((o) => o.estado === 'pendiente' || (o.confirmada_ms !== null && o.confirmada_ms > copiaMs && o.estado !== 'error'))
    .sort((a, b) => a.orden - b.orden);

  for (const op of aplicar) {
    const d = op.datos as Record<string, unknown>;
    switch (op.tipo) {
      case 'abrir_cuenta': {
        const id = d.order_id as string;
        const mesa = d.mesa_id as string;
        if (cuentaDe(id)) break;
        const yaAbierta = [...cuentas.values()].find((c) => c.mesa_id === mesa && c.estado === 'abierta');
        if (yaAbierta) alias.set(id, yaAbierta.id);
        else
          cuentas.set(id, { id, mesa_id: mesa, estado: 'abierta', created_at: op.hecha_at, order_items: [], socio_id: null, cuenta_impresa_at: null });
        break;
      }
      case 'anadir': {
        const c = cuentaDe(d.order_id as string);
        if (!c) break;
        const nombres = new Map(((op.mostrado as Partial<MostradoAnadir>).lineas ?? []).map((l) => [l.id, l]));
        for (const it of (d.items as ItemOp[]) ?? []) {
          if (c.order_items.some((l) => l.id === it.id)) continue;
          const m = nombres.get(it.id);
          c.order_items.push(lineaNueva(it, m?.nombre ?? '', m?.tipo_linea ?? (it.product_id !== undefined ? 'producto' : 'pack'), op.hecha_at));
        }
        break;
      }
      case 'servir':
        for (const id of (d.item_ids as string[]) ?? []) {
          const x = lineaDe(id);
          if (x && x.l.estado === 'aceptada') x.l.estado = 'servida';
        }
        break;
      case 'anular': {
        const x = lineaDe(d.item_id as string);
        if (x && !x.l.sale_id) x.l.estado = 'anulada';
        break;
      }
      case 'cuenta_impresa': {
        const c = cuentaDe(d.order_id as string);
        if (c) c.cuenta_impresa_at = op.hecha_at;
        break;
      }
      case 'cobrar': {
        const c = cuentaDe(d.order_id as string);
        if (!c) break;
        const venta = VENTA_LOCAL + op.id;
        for (const id of (d.item_ids as string[]) ?? []) {
          const l = c.order_items.find((x) => x.id === id);
          if (l && !l.sale_id && l.estado !== 'anulada' && l.estado !== 'pendiente') l.sale_id = venta;
        }
        for (const p of (d.partes as { item_id: string; cantidad: number; nuevo_id: string }[]) ?? []) {
          const l = c.order_items.find((x) => x.id === p.item_id);
          if (!l || l.sale_id || l.estado === 'anulada' || l.estado === 'pendiente' || c.order_items.some((x) => x.id === p.nuevo_id)) continue;
          if (p.cantidad >= l.cantidad) {
            l.sale_id = venta;
          } else {
            l.cantidad -= p.cantidad;
            c.order_items.push({ ...l, id: p.nuevo_id, cantidad: p.cantidad, sale_id: venta });
          }
        }
        if (!c.order_items.some((l) => (l.estado === 'aceptada' || l.estado === 'servida') && !l.sale_id)) c.estado = 'pagada';
        break;
      }
      default:
        break;
    }
  }
  return [...cuentas.values()].filter((c) => c.estado === 'abierta');
}

function lineaNueva(it: ItemOp, nombre: string, tipo: TipoLinea, at: string): LineaCuenta {
  return {
    id: it.id,
    product_id: it.product_id ?? null,
    promo_id: it.promo_id ?? null,
    tipo_linea: tipo,
    ticket_codigo: null,
    descuento_centimos: null,
    nombre,
    precio_unitario_centimos: it.precio_centimos,
    cantidad: it.cantidad,
    notas: it.notas ?? null,
    estado: 'aceptada',
    created_at: at,
    ronda: null,
    pedido_por_nombre: null,
    mesa_a_mano: false,
    sale_id: null,
  };
}
