import { useCallback, useEffect, useState } from 'react';
import { Boxes, CalendarCheck, ClipboardList, ExternalLink, FileSpreadsheet, Gauge, Loader2, PackageMinus, PackagePlus, SlidersHorizontal } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { routeHref } from '@/plataforma/app/router';
import { fetchAvisos, fetchStock } from '@/areas/gestion/inventario/api';
import { AvisosInventario } from '@/areas/gestion/inventario/admin/AvisosInventario';
import { CoberturaView } from '@/areas/gestion/inventario/admin/CoberturaView';
import { ListaStock } from '@/areas/gestion/inventario/components/ListaStock';
import { BajaForm } from '@/areas/gestion/inventario/components/BajaForm';
import { FichaIngrediente } from '@/areas/gestion/inventario/admin/FichaIngrediente';
import { EntradasView } from '@/areas/gestion/inventario/admin/EntradasView';
import { AjustesInventario } from '@/areas/gestion/inventario/admin/AjustesInventario';
import { ImportarCatalogo } from '@/areas/gestion/inventario/admin/ImportarCatalogo';
import { ImportarStock } from '@/areas/gestion/inventario/admin/ImportarStock';
import { RecuentosView } from '@/areas/gestion/inventario/admin/RecuentosView';
import { EventosView } from '@/areas/gestion/inventario/admin/EventosView';
import type { AvisosInventario as Avisos, StockIngrediente } from '@/areas/gestion/inventario/types';

type Vista = 'stock' | 'cobertura' | 'recuentos' | 'eventos' | 'entrada' | 'baja' | 'ajustes' | 'importar';

const VISTAS: { id: Vista; label: string; icon: typeof Boxes }[] = [
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'cobertura', label: 'Cobertura', icon: Gauge },
  { id: 'recuentos', label: 'Recuentos', icon: ClipboardList },
  { id: 'eventos', label: 'Eventos', icon: CalendarCheck },
  { id: 'entrada', label: 'Entradas', icon: PackagePlus },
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
  const [avisos, setAvisos] = useState<Avisos | null>(null);

  const cargar = useCallback(async () => {
    const [{ data, error: err }, av] = await Promise.all([fetchStock(), fetchAvisos()]);
    setStock(data);
    setError(err);
    setAvisos(av.data);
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
            Cuánto hay de cada ingrediente. Parte del último recuento confirmado; restan las ventas al cobrar, lo servido en los eventos y las bajas, y suman las entradas de mercancía (con o sin factura).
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
        {avisos && <AvisosInventario avisos={avisos} />}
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
        ) : vista === 'cobertura' ? (
          <CoberturaView stock={stock} avisos={avisos} />
        ) : vista === 'recuentos' ? (
          <RecuentosView stock={stock} onCambiado={cargar} />
        ) : vista === 'eventos' ? (
          <EventosView stock={stock} onCambiado={cargar} />
        ) : vista === 'entrada' ? (
          <EntradasView stock={stock} onCambiado={cargar} />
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
