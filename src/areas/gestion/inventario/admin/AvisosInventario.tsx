import { AlertTriangle } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { fechaHora, textoCantidad, textoDias } from '@/areas/gestion/inventario/logica';
import { AVISO_MERMA_PCT, DIAS_AVISO, type AvisosInventario as Avisos } from '@/areas/gestion/inventario/types';

/**
 * Avisos de Inventario (INVENTARIO.md §9, INV6): stock negativo, «Bajo» (no llega a 5 días), merma por encima del 3 % en el último
 * recuento, productos que se venden sin restar stock (sin receta) y ventas que no restaron por un fallo (INV4a).
 * Cada uno se despliega con su lista. Si no hay ninguno, no enseña nada.
 */
export function AvisosInventario({ avisos }: { avisos: Avisos }) {
  const grupos = [
    avisos.negativos.length > 0 && (
      <Grupo key="neg" titulo={`${avisos.negativos.length} en negativo`} pie="Probablemente falta una entrada o la receta está mal. La venta nunca se bloquea.">
        {avisos.negativos.map((i) => (
          <li key={i.id}>
            <strong>{i.nombre}</strong>: {textoCantidad(i.stock, i)}
          </li>
        ))}
      </Grupo>
    ),
    avisos.bajos.length > 0 && (
      <Grupo key="bajo" titulo={`${avisos.bajos.length} no ${avisos.bajos.length === 1 ? 'llega' : 'llegan'} a ${DIAS_AVISO} días`} pie="Al ritmo de venta de las últimas 2 semanas. Detalle en la pestaña Cobertura.">
        {avisos.bajos.map((i) => (
          <li key={i.id}>
            <strong>{i.nombre}</strong>: {textoCantidad(i.stock, i)} · {textoDias(i)}
            {i.proveedor && <span className="text-carbon/60"> · {i.proveedor}</span>}
          </li>
        ))}
      </Grupo>
    ),
    avisos.merma.length > 0 && (
      <Grupo key="merma" titulo={`${avisos.merma.length} con merma de más del ${AVISO_MERMA_PCT} %`} pie="En el último recuento confirmado de cada ingrediente.">
        {avisos.merma.map((m) => (
          <li key={m.insumo_id}>
            <strong>{m.nombre}</strong>: {String(m.merma_pct).replace('.', ',')} %
            {m.valor_perdida_centimos !== null && ` · ${formatEuros(m.valor_perdida_centimos)}`}
            <span className="text-carbon/60"> · recuento del {fechaHora(m.empezado_at)}</span>
          </li>
        ))}
      </Grupo>
    ),
    avisos.sin_receta.length > 0 && (
      <Grupo key="receta" titulo={`${avisos.sin_receta.length} ${avisos.sin_receta.length === 1 ? 'producto se vende' : 'productos se venden'} sin restar stock`} pie="No tienen receta (o es una promo con algún producto sin receta). Pónsela en la Carta; «Venta directa» para lo que se vende tal cual. Últimos 14 días.">
        {avisos.sin_receta.map((p) => (
          <li key={p.nombre}>
            <strong>{p.nombre}</strong>: {p.unidades} {p.unidades === 1 ? 'vendido' : 'vendidos'} · última {fechaHora(p.ultima)}
          </li>
        ))}
      </Grupo>
    ),
    avisos.incidencias.length > 0 && (
      <Grupo key="inc" titulo={`${avisos.incidencias.length} ${avisos.incidencias.length === 1 ? 'venta no ha restado' : 'ventas no han restado'} stock por un fallo`} pie="El cobro se hizo igual. Revisa la receta de ese producto; el próximo recuento corrige el stock.">
        {avisos.incidencias.map((x) => (
          <li key={x.id}>
            {fechaHora(x.creado_at)} · <strong>{x.nombre ?? '—'}</strong>: {x.error}
          </li>
        ))}
      </Grupo>
    ),
  ].filter(Boolean);

  if (grupos.length === 0) return null;
  return (
    <section aria-label="Avisos de inventario" className="mb-4 space-y-1.5 rounded-r-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
      <p className="flex items-center gap-1.5 font-semibold">
        <AlertTriangle size={16} aria-hidden="true" /> Avisos
      </p>
      {grupos}
    </section>
  );
}

function Grupo({ titulo, pie, children }: { titulo: string; pie: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className={`cursor-pointer font-semibold ${focusRing}`}>{titulo}</summary>
      <ul className="ml-4 mt-1 space-y-0.5">{children}</ul>
      <p className="ml-4 mt-1 text-xs text-amber-900/80">{pie}</p>
    </details>
  );
}
