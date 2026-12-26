import { useCallback, useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { fetchPorRepartir, repartirGastoPersonal } from '@/areas/gestion/gastos/api';
import { RepartirForm } from '@/areas/gestion/gastos/components/RepartirForm';
import type { GastoPorRepartir, OpcionesGasto } from '@/areas/gestion/gastos/types';

/**
 * «Por repartir» en #/gasto (INV5b): las facturas con varias categorías a las que les falta el importe de cada una.
 * El camarero también las reparte (las del bar, no las de Respaldo ni las nóminas). Cambiar un reparto hecho es del admin.
 * `recarga` cambia cuando se registra un gasto nuevo, para volver a pedir la lista.
 */
export function PorRepartir({ opciones, recarga }: { opciones: OpcionesGasto; recarga: number }) {
  const [lista, setLista] = useState<GastoPorRepartir[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hecho, setHecho] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchPorRepartir();
    setLista(data);
    setError(err);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar, recarga]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!lista) return null;
  if (lista.length === 0) return <p className="text-sm text-carbon/60">No hay ninguna factura por repartir.</p>;

  return (
    <div className="space-y-2">
      {hecho && <Notice kind="success">{hecho}</Notice>}
      <ul className="divide-y divide-carbon/10 rounded-r-sm border border-carbon/15 bg-white">
        {lista.map((g) => (
          <li key={g.id} className="px-3 py-2.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-carbon">{g.proveedor ?? '—'}</p>
                <p className="text-xs text-carbon/60">
                  {g.fecha.split('-').reverse().join('/')}
                  {g.numero ? ` · nº ${g.numero}` : ''} · {g.lineas.map((l) => l.categoria).join(', ')}
                  {g.creado_por_nombre ? ` · ${g.creado_por_nombre}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tabular-nums">{formatEuros(g.total_centimos)}</span>
                {abierto !== g.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setAbierto(g.id);
                      setHecho(null);
                      setFallo(null);
                    }}
                    className={`btn-outline-vino inline-flex items-center gap-1.5 px-3 py-1.5 text-sm ${focusRing}`}
                  >
                    <Scale size={14} aria-hidden="true" /> Repartir
                  </button>
                )}
              </div>
            </div>
            {abierto === g.id && (
              <div className="mt-2 space-y-2">
                {fallo && <Notice kind="error">{fallo}</Notice>}
                <RepartirForm
                  total={g.total_centimos}
                  lineasIniciales={g.lineas}
                  opciones={opciones}
                  esAdmin={opciones.es_admin}
                  saving={saving}
                  onCancel={() => setAbierto(null)}
                  onGuardar={async (lineas) => {
                    setSaving(true);
                    const { error: err } = await repartirGastoPersonal(g.id, lineas);
                    setSaving(false);
                    if (err) return setFallo(err);
                    setFallo(null);
                    setAbierto(null);
                    setHecho(`Repartido: ${g.proveedor ?? 'la factura'} · ${formatEuros(g.total_centimos)}.`);
                    cargar();
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
