import { parseNumero } from '@/nucleo/catalogo';
import type { LibroExcel } from '@/plataforma/lib/xlsx';
import type { HojaExcel } from '@/plataforma/lib/xlsxEscribir';
import type { FilaEnvioStock } from '@/areas/gestion/inventario/api';
import { claveExcel, normalizar } from '@/areas/gestion/inventario/catalogo';
import type { IngredienteAjustes, StockIngrediente } from '@/areas/gestion/inventario/types';

// Stock desde Excel (INVENTARIO.md §7, INV-D39, fase INV3).
// · «Inventario general»: la columna «Stock inicial», en lo que diga «Se cuenta en» (unidades o envases).
//   Las filas «botellas (hoja Licores)» se saltan: su número viene de la otra hoja.
// · «Licores y vinos»: la columna que empieza por «Botellas» (el recuento real, en botellas con cuartos), unida
//   por «Clave» con el nombre del catálogo; «ml botella» se compara con la web.
// · Una celda vacía no se envía: el ingrediente queda «Sin contar». El navegador empareja (Id → emparejamiento
//   guardado al importar el catálogo → mismo nombre); lo que no encuentra se envía sin pareja y la base de datos
//   lo marca como error («importa primero el catálogo»).

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

function columnas(celdas: Record<string, string>) {
  const entradas = Object.entries(celdas).map(([c, v]) => [c, sinAcentos(v)] as const);
  return (pred: (t: string) => boolean) => entradas.find(([, t]) => pred(t))?.[0] ?? null;
}

/** Una fila leída, antes de emparejar. */
export interface FilaStock extends Omit<FilaEnvioStock, 'insumo_id'> {
  id: number | null;
  /** El texto de la celda, por si no es un número (para enseñarlo en el error). */
  celda: string;
}

function modo(texto: string): FilaEnvioStock['se_cuenta_en'] | 'licores' | null {
  const t = sinAcentos(texto);
  if (t.startsWith('botella')) return 'licores';
  if (t.startsWith('envase')) return 'envases';
  if (t.startsWith('unidad')) return 'unidades';
  return null;
}

export function leerStock(libro: LibroExcel): { filas: FilaStock[]; error: string | null; hojas: string[] } {
  const out: FilaStock[] = [];
  const leidas: string[] = [];

  const ig = libro.hojas.find((h) => sinAcentos(h) === 'inventario general');
  if (ig) {
    const filas = libro.filas(ig);
    const titulo = filas.find((f) => {
      const v = Object.values(f.celdas).map(sinAcentos);
      return v.includes('producto') && v.some((t) => t.startsWith('stock inicial'));
    });
    if (titulo) {
      const col = columnas(titulo.celdas);
      const cId = col((t) => t === 'id');
      const cNombre = col((t) => t === 'producto');
      const cModo = col((t) => t.startsWith('se cuenta en'));
      const cStock = col((t) => t.startsWith('stock inicial'));
      if (cNombre && cStock) {
        leidas.push(ig);
        for (const f of filas) {
          if (f.numero <= titulo.numero) continue;
          const nombre = (f.celdas[cNombre] ?? '').replace(/\s+/g, ' ').trim();
          const celda = (f.celdas[cStock] ?? '').trim();
          if (!nombre || !celda) continue;
          const m = cModo ? modo(f.celdas[cModo] ?? '') : 'unidades';
          if (m === 'licores') continue;
          const id = cId ? parseNumero(f.celdas[cId]) : null;
          out.push({
            fila: f.numero,
            hoja: ig,
            nombre,
            id: id !== null && Number.isInteger(id) && id > 0 ? id : null,
            valor: parseNumero(celda),
            // Sin «Se cuenta en» (o con un texto raro) se toma como unidades.
            se_cuenta_en: m ?? 'unidades',
            celda,
          });
        }
      }
    }
  }

  const lv = libro.hojas.find((h) => sinAcentos(h).startsWith('licores'));
  if (lv) {
    const filas = libro.filas(lv);
    const titulo = filas.find((f) => Object.values(f.celdas).some((v) => sinAcentos(v).startsWith('clave')));
    if (titulo) {
      const col = columnas(titulo.celdas);
      const cClave = col((t) => t.startsWith('clave'));
      const cBotellas = col((t) => t.startsWith('botellas'));
      const cMl = col((t) => t.startsWith('ml botella'));
      if (cClave && cBotellas) {
        leidas.push(lv);
        for (const f of filas) {
          if (f.numero <= titulo.numero) continue;
          const nombre = (f.celdas[cClave] ?? '').replace(/\s+/g, ' ').trim();
          const celda = (f.celdas[cBotellas] ?? '').trim();
          if (!nombre || !celda) continue;
          out.push({
            fila: f.numero,
            hoja: lv,
            nombre,
            id: null,
            valor: parseNumero(celda),
            se_cuenta_en: 'botellas',
            ml_botella: cMl ? parseNumero(f.celdas[cMl]) : null,
            celda,
          });
        }
      }
    }
  }

  if (leidas.length === 0) {
    return {
      filas: [],
      hojas: [],
      error: `No encuentro el stock: ni «Inventario general» con la columna «Stock inicial», ni «Licores y vinos» con «Clave» y «Botellas…». Hojas del archivo: ${libro.hojas.join(', ')}.`,
    };
  }
  if (out.length === 0) return { filas: [], hojas: leidas, error: 'El archivo no trae ningún número de stock (las celdas están vacías).' };
  return { filas: out, hojas: leidas, error: null };
}

/** Qué ingrediente es cada fila: Id → emparejamiento guardado → mismo nombre (sin mayúsculas, acentos ni signos). */
export function emparejarStock(filas: FilaStock[], ingredientes: IngredienteAjustes[], guardados: Map<string, number>): FilaEnvioStock[] {
  const ids = new Set(ingredientes.map((i) => i.id));
  const porNombre = new Map<string, number[]>();
  for (const i of ingredientes) porNombre.set(normalizar(i.nombre), [...(porNombre.get(normalizar(i.nombre)) ?? []), i.id]);
  return filas.map(({ id, fila, hoja, nombre, valor, se_cuenta_en, ml_botella }) => {
    const f = { fila, hoja, nombre, valor, se_cuenta_en, ml_botella };
    let insumo: number | null = null;
    if (id !== null && ids.has(id)) insumo = id;
    else if (guardados.has(claveExcel(f.nombre)) && ids.has(guardados.get(claveExcel(f.nombre))!)) insumo = guardados.get(claveExcel(f.nombre))!;
    else {
      const iguales = porNombre.get(normalizar(f.nombre));
      if (iguales?.length === 1) insumo = iguales[0];
    }
    return { ...f, insumo_id: insumo };
  });
}

// ---------------------------------------------------------------------
// Exportar (INV-D42): hoja para contar y stock actual, con las columnas que se vuelven a importar
// ---------------------------------------------------------------------

const MEDIDA: Record<string, string> = { ud: 'UND', g: 'gr', ml: 'ml' };

/** En qué se cuenta un ingrediente en la hoja: lo que va por unidades, en unidades; lo demás, en envases. */
const seCuentaEn = (i: StockIngrediente) => (i.unidad_base === 'ud' ? 'unidades' : 'envases');
/** Lo que hay, en lo que se cuenta (un negativo se exporta como 0: no se puede contar menos de nada). */
const enSuUnidad = (i: StockIngrediente) =>
  seCuentaEn(i) === 'unidades' ? Math.round(Math.max(i.stock, 0) * 1000) / 1000 : Math.round((Math.max(i.stock, 0) / i.cantidad_formato) * 100) / 100;

/**
 * conStock = false: la hoja para contar, con «Stock inicial» vacío. conStock = true: el stock actual (y su valor, si
 * llega); importarla tal cual deja el stock igual.
 */
export function hojaStock(stock: StockIngrediente[], conStock: boolean): HojaExcel {
  const conValor = conStock && stock.some((i) => i.valor_centimos !== null);
  return {
    nombre: 'Inventario general',
    notas: [
      conStock
        ? 'Stock actual de La Alameda según la web. «Stock inicial» va en lo que dice «Se cuenta en».'
        : 'Hoja para contar. Escribe lo que hay en «Stock inicial», en lo que dice «Se cuenta en» (envases con cuartos: 0,25 · 0,5 · 0,75). Vacío = sin contar.',
      'Se importa en Panel → Inventario → Importar / Exportar → Importar stock. El Id es la llave: no lo cambies.',
    ],
    columnas: [
      { titulo: 'Id', formato: 'num', ancho: 7 },
      { titulo: 'Categoría', ancho: 16 },
      { titulo: 'Producto', ancho: 34 },
      { titulo: 'Ubicación', ancho: 14 },
      { titulo: 'Medida', ancho: 8 },
      { titulo: 'Contenido por envase', formato: 'num', ancho: 12 },
      { titulo: 'Se cuenta en', ancho: 12 },
      { titulo: 'Stock inicial', formato: 'num', ancho: 12 },
      ...(conValor ? [{ titulo: 'Valor (€)', formato: 'eur' as const, ancho: 12 }] : []),
    ],
    filas: stock.map((i) => [
      i.id,
      i.categoria,
      i.nombre,
      i.ubicacion,
      MEDIDA[i.unidad_base] ?? i.unidad_base,
      i.cantidad_formato,
      seCuentaEn(i),
      conStock ? enSuUnidad(i) : null,
      ...(conValor ? [i.valor_centimos === null ? null : i.valor_centimos / 100] : []),
    ]),
  };
}
