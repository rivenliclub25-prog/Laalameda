import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Plus } from 'lucide-react';
import { PageShell } from '@/areas/web/marco';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { getHashParams, navigate, routeHref } from '@/plataforma/app/router';
import { useAuth } from '@/plataforma/sesion/AuthContext';
import { fetchMisGastosHoy, fetchOpcionesGasto } from '@/areas/gestion/gastos/api';
import { FormularioGasto, type GastoGuardado } from '@/areas/gestion/gastos/components/FormularioGasto';
import { FacturaRapida } from '@/areas/gestion/gastos/components/FacturaRapida';
import { PorRepartir } from '@/areas/gestion/gastos/components/PorRepartir';
import { ResumenEntrada } from '@/areas/gestion/inventario';
import { MisGastosHoy } from '@/areas/gestion/gastos/components/MisGastosHoy';
import type { GastoDeHoy, OpcionesGasto } from '@/areas/gestion/gastos/types';

/**
 * #/gasto: registrar un gasto con su foto (GASTOS.md §6), desde el móvil del camarero o del admin.
 * Por defecto, la factura rápida (G2a): la factura de la mercancía, repartida por líneas y con lo que toque sumado al
 * inventario. «Otro tipo de gasto» abre el formulario de siempre (cuenta de cobro, Respaldo…).
 * #/gasto?origen=caja: lo abre el TPV («Sacar efectivo → Pagar un gasto»); al guardar se crea también la
 * salida de caja y se vuelve al TPV. El TPV no importa nada de Gastos: solo navega aquí (ARQUITECTURA.md §4).
 */
export function GastoPage() {
  const { isAdmin } = useAuth();
  const [desdeCaja] = useState(() => getHashParams().get('origen') === 'caja');
  const [opciones, setOpciones] = useState<OpcionesGasto | null>(null);
  const [hoy, setHoy] = useState<GastoDeHoy[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<GastoGuardado | null>(null);
  const [vuelta, setVuelta] = useState(0);
  const [modo, setModo] = useState<'factura' | 'otro'>('factura');

  const cargarHoy = useCallback(async () => {
    const { data } = await fetchMisGastosHoy();
    if (data) setHoy(data);
  }, []);

  useEffect(() => {
    fetchOpcionesGasto().then(({ data, error: err }) => {
      setOpciones(data);
      setError(err);
    });
    cargarHoy();
  }, [cargarHoy]);

  const volverTpv = () => navigate('/pos');

  return (
    <PageShell>
      <div className="mx-auto max-w-[720px]">
        <header>
          <div className="eyebrow text-vino">Personal del bar · Gastos</div>
          <h1 className="mt-2 font-display text-[2rem] font-semibold leading-[1.05] text-vino sm:text-[2.4rem]">
            {desdeCaja ? 'Pagar un gasto con la caja' : 'Registrar un gasto'}
          </h1>
          <div className="mt-3 flex flex-wrap gap-3 text-sm">
            {desdeCaja && (
              <a href={routeHref('/pos')} className={`inline-flex items-center gap-1 font-semibold text-vino hover:underline ${focusRing}`}>
                <ArrowLeft size={16} aria-hidden="true" /> Volver al TPV sin pagar
              </a>
            )}
            {isAdmin && !desdeCaja && (
              <a href={routeHref('/admin', { seccion: 'gastos' })} className={`font-semibold text-vino hover:underline ${focusRing}`}>
                Panel → Gastos
              </a>
            )}
          </div>
          <div className="divider-gold mb-6 ml-0 mt-4" />
        </header>

        {hecho ? (
          <div className="space-y-4">
            <Notice kind="success">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CheckCircle2 size={18} aria-hidden="true" /> Gasto guardado: {hecho.proveedor} · {formatEuros(hecho.total)}
              </span>
              {hecho.conCaja && <span className="block">Salida de caja apuntada: el cierre la tendrá en cuenta.</span>}
              {hecho.porRepartir && <span className="block">Tiene varias categorías sin importe: se reparte abajo, en «Por repartir».</span>}
              {hecho.entrada && (
                <div className="mt-1">
                  Mercancía sumada al stock:
                  <ResumenEntrada lineas={hecho.entrada} />
                </div>
              )}
              {hecho.preciosCambiados && hecho.preciosCambiados.length > 0 && !isAdmin && (
                <span className="block">Precio actualizado: {hecho.preciosCambiados.join(', ')}.</span>
              )}
            </Notice>
            {hecho.sinPrecio && hecho.sinPrecio.length > 0 && (
              <Notice kind="info">
                Sumado al stock sin cambiar el precio (no tiene IVA por defecto): {hecho.sinPrecio.join(', ')}. Un admin puede ponerle el IVA en Panel → Inventario →
                Ajustes.
              </Notice>
            )}
            {hecho.repartoFallo && <Notice kind="error">El reparto no se guardó ({hecho.repartoFallo}): la factura queda «Por repartir».</Notice>}
            {hecho.mercanciaPendiente && (
              <Notice kind="info">
                La mercancía de esta factura aún no está en el stock.{' '}
                <a href={routeHref('/inventario', { factura: hecho.gastoId })} className={`font-semibold text-vino underline ${focusRing}`}>
                  Sumar al inventario
                </a>
              </Notice>
            )}
            <div className="flex flex-wrap gap-2">
              {desdeCaja ? (
                <button type="button" onClick={volverTpv} className={`btn-vino flex-1 ${focusRing}`}>
                  <ArrowLeft size={16} aria-hidden="true" /> Volver al TPV
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setHecho(null);
                    setVuelta((v) => v + 1);
                  }}
                  className={`btn-vino flex-1 ${focusRing}`}
                >
                  <Plus size={16} aria-hidden="true" /> Registrar otro gasto
                </button>
              )}
            </div>
          </div>
        ) : !opciones ? (
          error ? (
            <Notice kind="error">{error}</Notice>
          ) : (
            <div className="flex justify-center py-10" role="status">
              <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
              <span className="sr-only">Cargando…</span>
            </div>
          )
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-carbon/80">{modo === 'factura' ? 'Factura de proveedor' : 'Otro tipo de gasto'}</span>
              <button
                type="button"
                onClick={() => setModo((m) => (m === 'factura' ? 'otro' : 'factura'))}
                className={`font-semibold text-vino hover:underline ${focusRing}`}
              >
                {modo === 'factura' ? 'Otro tipo de gasto (cuenta de cobro, Respaldo…)' : '← Factura de proveedor'}
              </button>
            </div>
            {modo === 'factura' ? (
              <FacturaRapida
                key={`f${vuelta}`}
                opciones={opciones}
                desdeCaja={desdeCaja}
                onGuardado={(info) => {
                  setHecho(info);
                  window.scrollTo(0, 0);
                  cargarHoy();
                }}
              />
            ) : (
              <FormularioGasto
                key={`o${vuelta}`}
                opciones={opciones}
                desdeCaja={desdeCaja}
                onGuardado={(info) => {
                  setHecho(info);
                  window.scrollTo(0, 0);
                  cargarHoy();
                }}
              />
            )}
          </>
        )}

        {opciones && !desdeCaja && (
          <section className="mt-10" aria-labelledby="g-repartir">
            <h2 id="g-repartir" className="mb-2 font-display text-xl font-semibold text-vino">Por repartir</h2>
            <PorRepartir opciones={opciones} recarga={hoy.length} />
          </section>
        )}

        <section className="mt-10" aria-labelledby="g-hoy">
          <h2 id="g-hoy" className="mb-2 font-display text-xl font-semibold text-vino">Lo que he registrado hoy</h2>
          <MisGastosHoy gastos={hoy} />
        </section>
      </div>
    </PageShell>
  );
}
