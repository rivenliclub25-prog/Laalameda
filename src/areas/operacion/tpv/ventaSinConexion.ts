// Venta rápida sin conexión (docs/operacion/SIN-CONEXION.md, F3). La venta se guarda en la cola del
// ordenador ANTES de enseñarla como cobrada; la cola la envía a pos_sincronizar cuando vuelve la red.
import { dispositivo } from '@/plataforma/dispositivo';
import { newRequestId, type Metodo, type VentaResultado } from '@/areas/operacion/tpv/pos';

export interface LineaSinConexion {
  product_id?: number;
  promo_id?: string;
  /** Copa (INV9): refresco elegido, o null si «Sola». Sin la clave, el producto no pide refresco. */
  refresco_id?: number | null;
  nombre: string;
  cantidad: number;
  /** El precio por unidad que veía el camarero (céntimos). */
  precio_centimos: number;
}

export const SIN_GUARDAR =
  'No se ha podido guardar la venta en este ordenador, así que NO está cobrada. Cobra cuando vuelva Internet o avisa al encargado.';

/**
 * Guarda la venta en la cola. `id` es el del intento de cobro (el mismo que se usó con red, si se cortó
 * a mitad): así el servidor nunca la registra dos veces.
 */
export async function guardarVentaSinConexion(args: {
  id: string;
  metodo: Metodo;
  lineas: LineaSinConexion[];
  hechaPor: string;
}): Promise<{ venta: VentaResultado | null; error: string | null }> {
  const hecha_at = new Date().toISOString();
  const total = args.lineas.reduce((s, l) => s + l.precio_centimos * l.cantidad, 0);
  const items = args.lineas.map((l) => ({
    id: newRequestId(),
    ...(l.product_id !== undefined ? { product_id: l.product_id } : { promo_id: l.promo_id }),
    ...(l.refresco_id !== undefined ? { refresco_id: l.refresco_id } : {}),
    cantidad: l.cantidad,
    precio_centimos: l.precio_centimos,
  }));
  try {
    const op = await dispositivo().cola.guardar({
      id: args.id,
      tipo: 'venta_rapida',
      hecha_at,
      hecha_por: args.hechaPor,
      datos: { order_id: newRequestId(), metodo: args.metodo, items },
      mostrado: {
        total_centimos: total,
        lineas: args.lineas.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad, precio_centimos: l.precio_centimos })),
      },
    });
    const mostrado = op.mostrado as { total_centimos: number; lineas: { nombre: string; cantidad: number; precio_centimos: number }[] };
    return {
      venta: {
        sale_id: op.id,
        numero: 0,
        referencia: op.referencia,
        bruto_centimos: mostrado.total_centimos,
        total_centimos: mostrado.total_centimos,
        metodo: args.metodo,
        cobrado_at: op.hecha_at,
        repetida: false,
        lineas: mostrado.lineas.map((l) => ({ product_id: null, nombre: l.nombre, cantidad: l.cantidad, precio_unitario_centimos: l.precio_centimos })),
      },
      error: null,
    };
  } catch (e) {
    console.error('[tpv] No se pudo guardar la venta sin conexión:', e);
    return { venta: null, error: SIN_GUARDAR };
  }
}
