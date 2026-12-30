import { describe, expect, it } from 'vitest';
import { proyectarCuentas, VENTA_LOCAL } from './proyeccion';
import { operacionNueva } from '@/plataforma/dispositivo/cola/reglas';
import type { CuentaMesa } from '@/areas/operacion/tpv';
import type { Operacion, TipoOperacion } from '@/plataforma/dispositivo';

const T = Date.parse('2026-12-31T21:00:00Z');
let orden = 0;
const op = (tipo: TipoOperacion, datos: Record<string, unknown>, mostrado: Record<string, unknown> = {}, cambios: Partial<Operacion> = {}): Operacion => ({
  ...operacionNueva({ id: `op-${++orden}`, tipo, hecha_at: new Date(T + orden * 1000).toISOString(), hecha_por: 'c1', datos, mostrado }, orden, T),
  ...cambios,
});
const item = (id: string, cantidad = 1, precio = 250) => ({ id, product_id: 201, cantidad, precio_centimos: precio });
const nombres = (...ids: string[]) => ({ lineas: ids.map((id) => ({ id, nombre: 'Caña', tipo_linea: 'producto' })) });
const cuentaServidor = (): CuentaMesa => ({
  id: 'srv-1',
  mesa_id: 'mesa-1',
  estado: 'abierta',
  created_at: '2026-12-31T20:00:00Z',
  socio_id: null,
  cuenta_impresa_at: null,
  order_items: [
    { id: 's1', product_id: 203, promo_id: null, tipo_linea: 'producto', ticket_codigo: null, descuento_centimos: null, nombre: 'Tercio', precio_unitario_centimos: 300, cantidad: 2, notas: null, estado: 'servida', created_at: '2026-12-31T20:00:00Z', ronda: null, pedido_por_nombre: null, mesa_a_mano: false, sale_id: null },
  ],
});

describe('proyectarCuentas', () => {
  it('abrir, añadir, servir, anular e imprimir sin red', () => {
    const ops = [
      op('abrir_cuenta', { order_id: 'loc-1', mesa_id: 'mesa-2' }),
      op('anadir', { order_id: 'loc-1', items: [item('a', 2), item('b'), item('c')] }, nombres('a', 'b', 'c')),
      op('servir', { item_ids: ['a'] }),
      op('anular', { item_id: 'c', motivo: 'error' }),
      op('cuenta_impresa', { order_id: 'loc-1' }),
    ];
    const [c] = proyectarCuentas([], ops, T);
    expect(c.id).toBe('loc-1');
    expect(c.mesa_id).toBe('mesa-2');
    expect(c.order_items.map((l) => [l.id, l.estado, l.cantidad, l.nombre])).toEqual([
      ['a', 'servida', 2, 'Caña'],
      ['b', 'aceptada', 1, 'Caña'],
      ['c', 'anulada', 1, 'Caña'],
    ]);
    expect(c.cuenta_impresa_at).toBe(ops[4].hecha_at);
  });

  it('cobrar una parte de una línea y luego el resto: la cuenta se cierra', () => {
    const base = [op('abrir_cuenta', { order_id: 'loc-2', mesa_id: 'mesa-3' }), op('anadir', { order_id: 'loc-2', items: [item('x', 3)] }, nombres('x'))];
    const parte = op('cobrar', { order_id: 'loc-2', partes: [{ item_id: 'x', cantidad: 2, nuevo_id: 'x2' }], metodo: 'efectivo' });
    const [c] = proyectarCuentas([], [...base, parte], T);
    expect(c.order_items.map((l) => [l.id, l.cantidad, l.sale_id])).toEqual([
      ['x', 1, null],
      ['x2', 2, VENTA_LOCAL + parte.id],
    ]);
    const resto = op('cobrar', { order_id: 'loc-2', item_ids: ['x'], metodo: 'tarjeta', entera: true });
    expect(proyectarCuentas([], [...base, parte, resto], T)).toEqual([]);
  });

  it('añade sin red a una cuenta que venía del servidor', () => {
    const ops = [op('anadir', { order_id: 'srv-1', items: [item('n1')] }, nombres('n1')), op('cobrar', { order_id: 'srv-1', item_ids: ['s1'], metodo: 'efectivo' })];
    const [c] = proyectarCuentas([cuentaServidor()], ops, T);
    expect(c.order_items.map((l) => [l.id, l.sale_id !== null])).toEqual([
      ['s1', true],
      ['n1', false],
    ]);
  });

  it('la mesa ya estaba abierta en el servidor: lo de la cuenta local va a esa', () => {
    const ops = [op('abrir_cuenta', { order_id: 'loc-3', mesa_id: 'mesa-1' }), op('anadir', { order_id: 'loc-3', items: [item('z')] }, nombres('z'))];
    const cs = proyectarCuentas([cuentaServidor()], ops, T);
    expect(cs).toHaveLength(1);
    expect(cs[0].id).toBe('srv-1');
    expect(cs[0].order_items.map((l) => l.id)).toEqual(['s1', 'z']);
  });

  it('lo ya confirmado antes de la copia no se aplica dos veces; lo confirmado después, sí', () => {
    const vieja = op('anadir', { order_id: 'srv-1', items: [item('v')] }, nombres('v'), { estado: 'aplicada', confirmada_ms: T - 1000 });
    const reciente = op('anadir', { order_id: 'srv-1', items: [item('r')] }, nombres('r'), { estado: 'aplicada', confirmada_ms: T + 1000 });
    const [c] = proyectarCuentas([cuentaServidor()], [vieja, reciente], T);
    expect(c.order_items.map((l) => l.id)).toEqual(['s1', 'r']);
  });

  it('usa la cuenta del servidor que respondió el alta (alias) aunque la copia sea posterior', () => {
    const abrir = op('abrir_cuenta', { order_id: 'loc-4', mesa_id: 'mesa-1' }, {}, {
      estado: 'aplicada',
      confirmada_ms: T - 500,
      respuesta: { id: 'x', estado: 'aplicada', avisos: ['mesa_ya_abierta'], resultado: { order_id: 'srv-1' }, motivo: null, repetida: false },
    });
    const anadir = op('anadir', { order_id: 'loc-4', items: [item('w')] }, nombres('w'));
    const [c] = proyectarCuentas([cuentaServidor()], [abrir, anadir], T);
    expect(c.order_items.map((l) => l.id)).toEqual(['s1', 'w']);
  });

  it('no toca la copia original', () => {
    const copia = [cuentaServidor()];
    proyectarCuentas(copia, [op('servir', { item_ids: ['s1'] }), op('anular', { item_id: 's1', motivo: 'm' })], T);
    expect(copia[0].order_items[0].estado).toBe('servida');
  });
});
