import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { PageShell } from '@/areas/web/marco';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { getHashParams, routeHref } from '@/plataforma/app/router';
import { useAuth } from '@/plataforma/sesion/AuthContext';
import { fetchStock } from '@/areas/gestion/inventario/api';
import { BajaForm } from '@/areas/gestion/inventario/components/BajaForm';
import { EntradaConFactura } from '@/areas/gestion/inventario/components/EntradaConFactura';
import { ListaStock } from '@/areas/gestion/inventario/components/ListaStock';
import { RecuentoCiego } from '@/areas/gestion/inventario/components/RecuentoCiego';
import type { StockIngrediente } from '@/areas/gestion/inventario/types';

/**
 * #/inventario (INVENTARIO.md §9): la pantalla del personal. Entrada de mercancía con factura (INV5a; #/inventario?factura=<id> la abre con esa factura), baja rápida, recuento ciego (INV3) y la lista de stock, sin euros
 * (INV-D27: los euros solo los ve el admin; la base de datos no se los manda al camarero).
 */
export function InventarioPage() {
  const { isAdmin } = useAuth();
  const [stock, setStock] = useState<StockIngrediente[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [factura] = useState(() => getHashParams().get('factura'));

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchStock();
    setStock(data);
    setError(err);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <PageShell>
      <div className="mx-auto max-w-[720px]">
        <header>
          <div className="eyebrow text-vino">Personal del bar · Inventario</div>
          <h1 className="mt-2 font-display text-[2rem] font-semibold leading-[1.05] text-vino sm:text-[2.4rem]">Inventario</h1>
          {isAdmin && (
            <a href={routeHref('/admin', { seccion: 'inventario' })} className={`mt-3 inline-block text-sm font-semibold text-vino hover:underline ${focusRing}`}>
              Panel → Inventario
            </a>
          )}
        </header>

        {error && (
          <div className="mt-6">
            <Notice kind="error">{error}</Notice>
          </div>
        )}
        {!stock && !error && (
          <div className="flex justify-center py-10" role="status">
            <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
            <span className="sr-only">Cargando…</span>
          </div>
        )}
        {stock && (
          <>
            <section className="mt-8 rounded-r-md border border-carbon/10 bg-white p-4 sm:p-5" aria-labelledby="inv-entrada">
              <h2 id="inv-entrada" className="font-display text-xl font-semibold text-vino">
                Llegó mercancía
              </h2>
              <p className="mb-4 mt-1 text-sm text-carbon/70">
                Elige su factura y apunta lo que ha llegado. Suma al stock; si pones el importe, también actualiza el precio.
              </p>
              <EntradaConFactura stock={stock} facturaInicial={factura} onHecha={cargar} />
            </section>
            <section className="mt-8 rounded-r-md border border-carbon/10 bg-white p-4 sm:p-5" aria-labelledby="inv-baja">
              <h2 id="inv-baja" className="font-display text-xl font-semibold text-vino">
                Dar de baja
              </h2>
              <p className="mb-4 mt-1 text-sm text-carbon/70">Algo que se rompe, caduca, se toma el personal o se invita. Resta al momento.</p>
              <BajaForm stock={stock} onHecha={cargar} />
            </section>
            <section className="mt-8 rounded-r-md border border-carbon/10 bg-white p-4 sm:p-5" aria-labelledby="inv-recuento">
              <h2 id="inv-recuento" className="font-display text-xl font-semibold text-vino">
                Recuento
              </h2>
              <div className="mt-3">
                <RecuentoCiego stock={stock} onCambiado={cargar} />
              </div>
            </section>
            <section className="mt-8" aria-labelledby="inv-stock">
              <h2 id="inv-stock" className="font-display text-xl font-semibold text-vino">
                Stock
              </h2>
              <div className="mt-3">
                <ListaStock stock={stock} />
              </div>
            </section>
          </>
        )}
      </div>
    </PageShell>
  );
}
