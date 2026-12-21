import type { InformeTiempo } from '@/areas/gestion/informes/informeTiempo';

/**
 * SOLO FUERA DE LA WEB REAL (local y web de pruebas, con «&demo=1»): datos de ejemplo con la forma de
 * admin_informe_tiempo, para ver las gráficas llenas. Inventados, sin nada de la base de datos. No llega a
 * la web real: solo se importa cuando VITE_APP_ENV no es «produccion» (informeTiempo.ts).
 */

// Ventas medias por hora (forma típica de un bar: café por la mañana, tardeo y noche fuerte en fin de semana).
const PERFIL_HORA: Record<number, number> = {
  8: 4, 9: 9, 10: 11, 11: 8, 12: 6, 13: 7, 14: 6, 15: 4, 16: 3, 17: 5, 18: 8, 19: 10, 20: 11,
  21: 12, 22: 13, 23: 11, 0: 8, 1: 5, 2: 2,
};
const PESO_DIA = [0.75, 0.8, 0.85, 1, 1.35, 1.6, 1.05]; // L … D
const TICKET_MEDIO = [380, 520, 760]; // céntimos: café, caña/tapa, copa

/** Aleatorio con semilla: el mismo periodo da siempre los mismos números. */
function azar(semilla: number) {
  let s = semilla % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function informeTiempoDemo(desde: string, hasta: string): InformeTiempo {
  const [y1, m1, d1] = desde.split('-').map(Number);
  const [y2, m2, d2] = hasta.split('-').map(Number);
  const inicio = new Date(y1, m1 - 1, d1);
  const fin = new Date(y2, m2 - 1, d2);

  const celdas = new Map<string, { dia: number; hora: number; ventas: number; cobrado_centimos: number }>();
  const dias = new Map<number, { jornadas: number; conVentas: Set<string>; ventas: number; cobrado: number }>();
  const semanas = new Map<string, { ventas: number; cobrado: number }>();
  for (let i = 1; i <= 7; i++) dias.set(i, { jornadas: 0, conVentas: new Set(), ventas: 0, cobrado: 0 });

  for (const d = new Date(inicio); d <= fin; d.setDate(d.getDate() + 1)) {
    const jornada = iso(d);
    const dia = ((d.getDay() + 6) % 7) + 1;
    const lunes = new Date(d);
    lunes.setDate(d.getDate() - (dia - 1));
    const semana = iso(lunes);
    // Cada semana un poco distinta (tendencia suave al alza), para que comparar semanas tenga sentido.
    const tendencia = 1 + ((Math.floor(d.getTime() / 6.048e8) % 5) - 2) * 0.06;
    const rnd = azar(y1 * 10000 + d.getMonth() * 100 + d.getDate() + d.getFullYear());
    const info = dias.get(dia)!;
    info.jornadas++;
    // Antes del 20 de octubre no hay ventas: sirve para probar «semana anterior a 0 €» (sale «nuevo»).
    if (jornada < '2026-10-20') continue;
    if (dia === 1 && rnd() < 0.5) continue; // algún lunes flojo, casi cerrado
    for (const [h, base] of Object.entries(PERFIL_HORA)) {
      const hora = Number(h);
      const noche = hora >= 21 || hora < 8;
      const peso = PESO_DIA[dia - 1] * (noche && dia >= 5 ? 1.4 : 1) * tendencia;
      const ventas = Math.max(0, Math.round(base * peso * (0.7 + rnd() * 0.6)));
      if (!ventas) continue;
      const ticket = TICKET_MEDIO[hora < 13 && hora >= 8 ? 0 : noche ? 2 : 1];
      const cobrado = Math.round(ventas * ticket * (0.85 + rnd() * 0.3));
      const k = `${dia}-${hora}`;
      const c = celdas.get(k) ?? { dia, hora, ventas: 0, cobrado_centimos: 0 };
      c.ventas += ventas;
      c.cobrado_centimos += cobrado;
      celdas.set(k, c);
      info.ventas += ventas;
      info.cobrado += cobrado;
      info.conVentas.add(jornada);
      const s = semanas.get(semana) ?? { ventas: 0, cobrado: 0 };
      s.ventas += ventas;
      s.cobrado += cobrado;
      semanas.set(semana, s);
    }
  }

  return {
    desde,
    hasta,
    por_dia_hora: [...celdas.values()].sort((a, b) => a.dia - b.dia || a.hora - b.hora),
    por_dia: [...dias.entries()].map(([dia, v]) => ({
      dia,
      jornadas: v.jornadas,
      jornadas_con_ventas: v.conVentas.size,
      ventas: v.ventas,
      cobrado_centimos: v.cobrado,
    })),
    por_semana: [...semanas.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([semana, v]) => ({ semana, ventas: v.ventas, cobrado_centimos: v.cobrado, devuelto_centimos: 0, neto_centimos: v.cobrado })),
  };
}
