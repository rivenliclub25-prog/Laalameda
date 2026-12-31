import { describe, expect, it } from 'vitest';
import { debeInformar, decidir, esperaReintento, informeDe, INFORMAR_CADA_MS, operacionNueva, paraBorrar, pendientesEnOrden, proximaRonda, referencia, resumen } from './reglas';
import type { Operacion, ResultadoEnvio } from '@/plataforma/dispositivo/tipos';

const AHORA = Date.parse('2026-12-31T22:00:00Z');
const op = (orden: number, cambios: Partial<Operacion> = {}): Operacion => ({
  ...operacionNueva(
    { id: `op-${orden}`, tipo: 'venta_rapida', hecha_at: new Date(AHORA).toISOString(), hecha_por: 'c1', datos: {}, mostrado: {} },
    orden,
    AHORA
  ),
  ...cambios,
});
const respuesta = (estado: 'aplicada' | 'por_revisar'): ResultadoEnvio => ({
  tipo: 'respuesta',
  respuesta: { id: 'x', estado, avisos: [], resultado: null, motivo: null, repetida: false },
});
const red: ResultadoEnvio = { tipo: 'fallo', red: true, codigo: null, mensaje: 'Sin conexión' };

describe('referencia', () => {
  it('es SC- con cuatro cifras', () => {
    expect(referencia(12)).toBe('SC-0012');
    expect(referencia(12345)).toBe('SC-12345');
  });
});

describe('orden', () => {
  it('envía las pendientes en el orden en que se hicieron', () => {
    const ops = [op(3), op(1), op(2, { estado: 'aplicada' }), op(4)];
    expect(pendientesEnOrden(ops).map((o) => o.orden)).toEqual([1, 3, 4]);
  });
});

describe('decidir', () => {
  it('confirmada por el servidor: sale de la cola y sigue', () => {
    const d = decidir(op(1), respuesta('aplicada'), AHORA);
    expect(d.cambios.estado).toBe('aplicada');
    expect(d.cambios.confirmada_ms).toBe(AHORA);
    expect(d.seguir).toBe(true);
  });

  it('por revisar no bloquea las siguientes', () => {
    const d = decidir(op(1), respuesta('por_revisar'), AHORA);
    expect(d.cambios.estado).toBe('por_revisar');
    expect(d.seguir).toBe(true);
  });

  it('fallo de red: se queda, se reintenta más tarde y se para la ronda', () => {
    const d = decidir(op(1), red, AHORA);
    expect(d.cambios.estado).toBeUndefined();
    expect(d.cambios.intentos).toBe(1);
    expect(d.cambios.proximo_ms).toBe(AHORA + 2_000);
    expect(d.seguir).toBe(false);
    expect(d.servidorResponde).toBe(false);
  });

  it('sesión caducada o error del servidor: se reintenta (nunca se pierde)', () => {
    const d = decidir(op(1, { intentos: 3 }), { tipo: 'fallo', red: false, codigo: 'PGRST301', mensaje: 'JWT expired' }, AHORA);
    expect(d.cambios.estado).toBeUndefined();
    expect(d.cambios.proximo_ms).toBe(AHORA + 16_000);
    expect(d.seguir).toBe(false);
    expect(d.servidorResponde).toBe(true);
  });

  it('mal formada: queda como error, no se reintenta y la cola sigue', () => {
    const d = decidir(op(1), { tipo: 'fallo', red: false, codigo: 'OPERACION_INVALIDA', mensaje: 'No válida' }, AHORA);
    expect(d.cambios.estado).toBe('error');
    expect(d.seguir).toBe(true);
  });
});

describe('reintentos', () => {
  it('cada vez más espaciados, hasta un minuto', () => {
    expect([1, 2, 3, 4, 5, 6, 10].map(esperaReintento)).toEqual([2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000]);
  });

  it('la siguiente ronda espera a la primera pendiente (no se salta el orden)', () => {
    const ops = [op(1, { proximo_ms: AHORA + 5_000 }), op(2)];
    expect(proximaRonda(ops, AHORA)).toBe(5_000);
    expect(proximaRonda([op(1, { estado: 'aplicada' })], AHORA)).toBeNull();
  });
});

describe('sin duplicados al repetir', () => {
  it('una operación repetida por el servidor también sale de la cola', () => {
    const r: ResultadoEnvio = { tipo: 'respuesta', respuesta: { id: 'op-1', estado: 'aplicada', avisos: [], resultado: null, motivo: null, repetida: true } };
    expect(decidir(op(1), r, AHORA).cambios.estado).toBe('aplicada');
  });
});

describe('limpieza (SC-D15)', () => {
  it('borra solo las confirmadas sin avisos de hace más de 30 días', () => {
    const viejo = AHORA - 31 * 24 * 3600e3;
    const ops = [
      op(1, { estado: 'aplicada', confirmada_ms: viejo }),
      op(2, { estado: 'aplicada', confirmada_ms: AHORA - 3600e3 }),
      op(3, { estado: 'por_revisar', confirmada_ms: viejo }),
      op(4, { estado: 'error', confirmada_ms: viejo }),
      op(5, { estado: 'pendiente' }),
    ];
    expect(paraBorrar(ops, AHORA)).toEqual(['op-1']);
  });
});

describe('resumen', () => {
  it('cuenta pendientes y por revisar sin ver', () => {
    const ops = [op(1), op(2), op(3, { estado: 'por_revisar' }), op(4, { estado: 'error' }), op(5, { estado: 'por_revisar', vista: true }), op(6, { estado: 'aplicada' })];
    expect(resumen(ops)).toEqual({ pendientes: 2, porRevisar: 2 });
  });
});

describe('informar al servidor (F5)', () => {
  const vacio = { pendientes: 0, porRevisar: 0, masAntiguaAt: null };
  it('la operación pendiente más antigua manda', () => {
    const ops = [op(2, { hecha_at: '2026-12-31T21:00:00Z' }), op(1, { hecha_at: '2026-12-31T20:00:00Z' }), op(3, { estado: 'aplicada', hecha_at: '2026-12-31T19:00:00Z' })];
    expect(informeDe(ops)).toEqual({ pendientes: 2, porRevisar: 0, masAntiguaAt: '2026-12-31T20:00:00Z' });
    expect(informeDe([])).toEqual(vacio);
  });
  it('informa la primera vez, al cambiar algo y cada cierto tiempo', () => {
    expect(debeInformar(null, vacio, AHORA)).toBe(true);
    expect(debeInformar({ informe: vacio, ms: AHORA - 1000 }, vacio, AHORA)).toBe(false);
    expect(debeInformar({ informe: vacio, ms: AHORA - 1000 }, { ...vacio, pendientes: 1 }, AHORA)).toBe(true);
    expect(debeInformar({ informe: vacio, ms: AHORA - INFORMAR_CADA_MS }, vacio, AHORA)).toBe(true);
  });
});
