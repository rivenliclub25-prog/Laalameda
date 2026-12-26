import { useCallback, useEffect, useState } from 'react';
import { Boxes, CalendarCheck, ClipboardList, ExternalLink, FileSpreadsheet, Loader2, PackageMinus, PackagePlus, SlidersHorizontal } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { routeHref } from '@/plataforma/app/router';
import { fetchIncidencias, fetchStock } from '@/areas/gestion/inventario/api';
import { fechaHora } from '@/areas/gestion/inventario/logica';
import { ListaStock } from '@/areas/gestion/inventario/components/ListaStock';
import { BajaForm } from '@/areas/gestion/inventario/components/BajaForm';
import { FichaIngrediente } from '@/areas/gestion/inventario/admin/FichaIngrediente';
import { EntradaSinFactura } from '@/areas/gestion/inventario/admin/EntradaSinFactura';
import { AjustesInventario } from '@/areas/gestion/inventario/admin/AjustesInventario';
import { ImportarCatalogo } from '@/areas/gestion/inventario/admin/ImportarCatalogo';
import { ImportarStock } from '@/areas/gestion/inventario/admin/ImportarStock';
import { RecuentosView } from '@/areas/gestion/inventario/admin/RecuentosView';
import { EventosView } from '@/areas/gestion/inventario/admin/EventosView';
import type { StockIngrediente } from '@/areas/gestion/inventario/types';

type Vista = 'stock' | 'recuentos' | 'eventos' | 'entrada' | 'baja' | 'ajustes' | 'importar';

const VISTAS: { id: Vista; label: string; icon: typeof Boxes }[] = [
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'recuentos', label: 'Recuentos', icon: ClipboardList },
  { id: 'eventos', label: 'Eventos', icon: CalendarCheck },
  { id: 'entrada', label: 'Entrada sin factura', icon: PackagePlus },
  { id: 'baja', label: 'Baja', icon: PackageMinus },
  { id: 'ajustes', label: 'Ajustes', icon: SlidersHorizontal },
  { id: 'importar', label: 'Importar / Exportar', icon: FileSpreadsheet },
];

/**
 * Pestaña «Inventario» del panel (INVENTARIO.md §9, fase INV1): lista de stock con su valor y la ficha de cada
 * ingrediente, recuentos ciegos (INV3), entrada sin factura, baja, ajustes e importar o exportar el catálogo (INV2) y el stock (INV3). Solo admins. Las ventas restan solas al cobrar (INV4, disparador de la base de datos).
 */
export function InventarioSection() {
  const [vista, setVista] = useState<Vista>('stock');
  const [stock, setStock] = useState<StockIngrediente[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ficha, setFicha] = useState<StockIngrediente | null>(null);
  const [incidencias, setIncidencias] = useState<{ id: number; creado_at: string; nombre: string | null; error: string }[]>([]);

  const cargar = useCallback(async () => {
    const [{ data, error: err }, inc] = await Promise.all([fetchStock(), fetchIncidencias()]);
    setStock(data);
    setError(err);
    setIncidencias(inc.data ?? []);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-vino">Inventario</h2>
          <p className="mt-1 text-sm text-carbon/70">
            Cuánto hay de cada ingrediente. Parte del último recuento confirmado; restan las ventas al cobrar, lo servido en los eventos y las bajas, y suman las entradas sin factura.
          </p>
        </div>
        <a href={routeHref('/inventario')} className={`btn-outline-vino inline-flex items-center gap-1.5 px-4 py-2 text-sm ${focusRing}`}>
          <ExternalLink size={16} aria-hidden="true" /> Pantalla del camarero
        </a>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Apartados de inventario">
        {VISTAS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={vista === id}
            onClick={() => setVista(id)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-r-sm border px-3 text-sm font-semibold transition-colors ${focusRing} ${
              vista === id ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon/75 hover:border-vino'
            }`}
          >
            <Icon size={16} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {error && <Notice kind="error">{error}</Notice>}
        {incidencias.length > 0 && (
          <details className="mb-4 rounded-r-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <summary className={`cursor-pointer font-semibold ${focusRing}`}>
              {incidencias.length} {incidencias.length === 1 ? 'venta no ha restado' : 'ventas no han restado'} stock por un fallo (el cobro se hizo igual)
            </summary>
            <ul className="mt-1 space-y-0.5">
              {incidencias.map((x) => (
                <li key={x.id}>
                  {fechaHora(x.creado_at)} · <strong>{x.nombre ?? '—'}</strong>: {x.error}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs">Revisa la receta de ese producto. El próximo recuento corrige el stock.</p>
          </details>
        )}
        {vista === 'ajustes' ? (
          <AjustesInventario onCambiado={cargar} />
        ) : vista === 'importar' ? (
          <div className="space-y-10">
            <ImportarCatalogo onImportado={cargar} />
            <ImportarStock stock={stock} onImportado={cargar} />
          </div>
        ) : !stock ? (
          !error && (
            <div className="flex justify-center py-10" role="status">
              <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
              <span className="sr-only">Cargando el stock…</span>
            </div>
          )
        ) : vista === 'stock' ? (
          <ListaStock stock={stock} onAbrir={setFicha} />
        ) : vista === 'recuentos' ? (
          <RecuentosView stock={stock} onCambiado={cargar} />
        ) : vista === 'eventos' ? (
          <EventosView stock={stock} onCambiado={cargar} />
        ) : vista === 'entrada' ? (
          <EntradaSinFactura stock={stock} onHecha={cargar} />
        ) : (
          <div className="max-w-[640px]">
            <BajaForm stock={stock} onHecha={cargar} />
          </div>
        )}
      </div>

      {ficha && <FichaIngrediente insumoId={ficha.id} nombre={ficha.nombre} onClose={() => setFicha(null)} onCambiado={cargar} />}
    </>
  );
}
