import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { descargarExcel } from '@/plataforma/lib/xlsxEscribir';
import { formatBase, textoCantidad, textoDias } from '@/areas/gestion/inventario/logica';
import { DIAS_AVISO, ESTADOS_STOCK, MIN_JORNADAS, type AvisosInventario, type StockIngrediente } from '@/areas/gestion/inventario/types';

const num1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

/** Orden: primero lo que menos dura; sin cálculo (pocos datos, sin ventas) al final. */
const orden = (a: StockIngrediente, b: StockIngrediente) => (a.dias ?? Infinity) - (b.dias ?? Infinity) || a.nombre.localeCompare(b.nombre, 'es');

/**
 * Informe de cobertura (INVENTARIO.md §8, INV-D30): cuántos días le quedan a cada ingrediente al ritmo de venta del TPV de las
 * últimas 2 semanas, contando solo las jornadas con la caja iniciada. Agrupado por proveedor y ordenado por lo que menos dura;
 * lo que no llega a 5 días, marcado. «Descargar informe»: stock, valor, cobertura y merma (INV-D42).
 */
export function CoberturaView({ stock, avisos }: { stock: StockIngrediente[]; avisos: AvisosInventario | null }) {
  const jornadas = stock[0]?.jornadas ?? avisos?.jornadas ?? 0;
  const grupos = useMemo(() => {
    const m = new Map<string, StockIngrediente[]>();
    for (const i of stock) m.set(i.proveedor?.trim() || 'Sin proveedor', [...(m.get(i.proveedor?.trim() || 'Sin proveedor') ?? []), i]);
    return [...m.entries()]
      .map(([p, l]) => [p, [...l].sort(orden)] as const)
      .sort((a, b) => orden(a[1][0], b[1][0]) || a[0].localeCompare(b[0], 'es'));
  }, [stock]);

  const descargar = () => {
    const merma = new Map((avisos?.merma ?? []).map((m) => [m.insumo_id, m.merma_pct]));
    descargarExcel(`inventario-${new Date().toISOString().slice(0, 10)}.xlsx`, [
      {
        nombre: 'Cobertura',
        notas: [`Ventas del TPV de los últimos 14 días · ${jornadas} jornadas con caja`, `Marcado: menos de ${DIAS_AVISO} días`],
        columnas: [
          { titulo: 'Proveedor', ancho: 22 },
          { titulo: 'Ingrediente', ancho: 30 },
          { titulo: 'Categoría', ancho: 16 },
          { titulo: 'Stock', ancho: 22 },
          { titulo: 'Stock (unidad base)', formato: 'num', ancho: 14 },
          { titulo: 'Unidad', ancho: 8 },
          { titulo: 'Vendido por jornada', formato: 'num', ancho: 14 },
          { titulo: 'Días', formato: 'num', ancho: 8 },
          { titulo: 'Semanas', formato: 'num', ancho: 9 },
          { titulo: 'Estado', ancho: 12 },
          { titulo: 'Valor', formato: 'eur', ancho: 12 },
          { titulo: 'Merma último recuento', formato: 'pct', ancho: 14 },
        ],
        filas: grupos.flatMap(([prov, lista]) =>
          lista.map((i) => [
            prov,
            i.nombre,
            i.categoria,
            textoCantidad(i.stock, i),
            i.stock,
            i.unidad_base,
            i.consumo_jornada ?? null,
            i.dias ?? null,
            i.dias != null ? Math.round((i.dias / 7) * 10) / 10 : null,
            ESTADOS_STOCK[i.estado].label,
            i.valor_centimos != null ? i.valor_centimos / 100 : null,
            merma.get(i.id) ?? null,
          ])
        ),
      },
    ]);
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-xl text-sm text-carbon/70">
          Cuánto dura cada ingrediente al ritmo de venta del TPV de las últimas 2 semanas ({jornadas} {jornadas === 1 ? 'jornada' : 'jornadas'} con la caja
          iniciada). Lo que no llega a {DIAS_AVISO} días sale marcado.
          {jornadas < MIN_JORNADAS && <strong className="block text-amber-900">Con menos de {MIN_JORNADAS} jornadas todavía no se calcula.</strong>}
        </p>
        <button type="button" onClick={descargar} className={`btn-outline-vino inline-flex items-center gap-1.5 px-4 py-2 text-sm ${focusRing}`}>
          <Download size={16} aria-hidden="true" /> Descargar informe
        </button>
      </div>
      {stock.length === 0 ? (
        <p className="mt-4 text-sm text-carbon/60">Todavía no hay ingredientes con «Controlar stock» encendido.</p>
      ) : (
        grupos.map(([prov, lista]) => (
          <section key={prov} className="mt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-carbon/60">{prov}</h3>
            <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
              {lista.map((i) => {
                const marcado = i.dias != null && i.dias < DIAS_AVISO;
                return (
                  <li key={i.id} className={`flex flex-wrap items-center gap-3 px-3 py-2 text-sm ${marcado ? 'bg-amber-50' : ''}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-carbon">{i.nombre}</span>
                      <span className="block text-xs text-carbon/55">
                        {textoCantidad(i.stock, i)}
                        {i.consumo_jornada ? ` · vende ${formatBase(i.consumo_jornada, i.unidad_base)} por jornada` : ''}
                        {!i.contado ? ' · sin contar' : ''}
                      </span>
                    </span>
                    <span className={`w-28 shrink-0 text-right font-semibold tabular-nums ${marcado ? 'text-amber-900' : i.stock < 0 ? 'text-red-700' : 'text-carbon'}`}>
                      {textoDias(i)}
                      {i.dias != null && <span className="block text-xs font-normal text-carbon/55">{num1.format(i.dias / 7)} semanas</span>}
                    </span>
                    {i.valor_centimos != null && <span className="w-20 shrink-0 text-right text-xs tabular-nums text-carbon/60">{formatEuros(i.valor_centimos)}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
