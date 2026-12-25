import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, Loader2, RotateCcw } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { abrirRecuento, fetchRecuentoActual, guardarContado, nuevoId, terminarRecuento } from '@/areas/gestion/inventario/api';
import { CantidadFormato } from '@/areas/gestion/inventario/components/CantidadFormato';
import { CANTIDAD_VACIA, aBaseConCero, fechaHora, textoCantidad, textoEscrito, type CantidadEscrita } from '@/areas/gestion/inventario/logica';
import type { LineaCiega, RecuentoActual, StockIngrediente } from '@/areas/gestion/inventario/types';

const chip = (activo: boolean) =>
  `inline-flex min-h-9 items-center rounded-full border px-3 text-sm font-semibold transition-colors ${focusRing} ${
    activo ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon/75 hover:border-vino'
  }`;

const pendiente = (l: LineaCiega) => l.contado === null || l.volver_a_contar;

/**
 * Recuento ciego (INVENTARIO.md §6, INV-D22 a INV-D26). Lo usan el camarero (#/inventario) y el admin.
 * Quien cuenta nunca ve lo que la web espera: solo la lista, en formato y sueltos, y lo que él mismo ha contado.
 * Primero lo que falta y lo que el admin pidió volver a contar. Al terminar pasa a revisión del admin.
 */
export function RecuentoCiego({ stock, onCambiado }: { stock: StockIngrediente[]; onCambiado?: () => void }) {
  const [actual, setActual] = useState<RecuentoActual | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [ubicaciones, setUbicaciones] = useState<string[]>([]);
  const [abriendo, setAbriendo] = useState(false);
  const [editando, setEditando] = useState<number | null>(null);
  const [valor, setValor] = useState<CantidadEscrita>(CANTIDAD_VACIA);
  const [guardando, setGuardando] = useState(false);
  const [solicitud, setSolicitud] = useState(nuevoId);

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchRecuentoActual();
    setActual(err ? undefined : data);
    setError(err);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const opciones = useMemo(() => {
    const cat = new Set<string>();
    const ubi = new Set<string>();
    for (const i of stock) {
      if (i.categoria) cat.add(i.categoria);
      if (i.ubicacion) ubi.add(i.ubicacion);
    }
    const ord = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b, 'es'));
    return { categorias: ord(cat), ubicaciones: ord(ubi) };
  }, [stock]);

  const entran = useMemo(
    () =>
      stock.filter(
        (i) => (categorias.length === 0 || categorias.includes(i.categoria ?? '')) && (ubicaciones.length === 0 || ubicaciones.includes(i.ubicacion ?? '')),
      ).length,
    [stock, categorias, ubicaciones],
  );

  const alternar = (lista: string[], set: (v: string[]) => void, v: string) => set(lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

  const abrir = async () => {
    setAbriendo(true);
    setError(null);
    const { data, error: err } = await abrirRecuento(solicitud, categorias, ubicaciones);
    setAbriendo(false);
    if (err) return setError(err);
    // Un recuento nuevo la próxima vez (este id ya está usado).
    setSolicitud(nuevoId());
    setActual(data);
    onCambiado?.();
  };

  const lineas = useMemo(() => {
    const l = actual?.lineas ?? [];
    return [...l.filter((x) => x.volver_a_contar), ...l.filter((x) => !x.volver_a_contar && x.contado === null), ...l.filter((x) => !pendiente(x))];
  }, [actual]);
  const faltan = lineas.filter(pendiente).length;

  const empezarEdicion = (l: LineaCiega) => {
    setEditando(l.insumo_id);
    setValor(CANTIDAD_VACIA);
    setError(null);
  };

  const guardar = async (l: LineaCiega) => {
    if (!actual) return;
    const n = aBaseConCero(valor, l.cantidad_formato);
    if (n === null) return setError('Escribe lo que hay (0 si no queda nada).');
    setGuardando(true);
    const { error: err } = await guardarContado(actual.recuento.id, l.insumo_id, n, textoEscrito(valor, l));
    setGuardando(false);
    if (err) return setError(err);
    setEditando(null);
    setError(null);
    // El siguiente que falta, para seguir sin tocar más.
    await cargar();
  };

  const terminar = async () => {
    if (!actual) return;
    setGuardando(true);
    const { data, error: err } = await terminarRecuento(actual.recuento.id);
    setGuardando(false);
    if (err) return setError(err);
    setActual(data);
    onCambiado?.();
  };

  if (actual === undefined && !error) {
    return (
      <p className="flex items-center gap-2 text-sm text-carbon/60" role="status">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando el recuento…
      </p>
    );
  }

  if (!actual) {
    return (
      <div className="space-y-4">
        {error && <Notice kind="error">{error}</Notice>}
        <p className="text-sm text-carbon/70">
          Cuenta lo que hay de verdad. No verás lo que la web espera: así el número es el real. Puedes contarlo todo o solo una parte.
        </p>
        {opciones.categorias.length > 0 && (
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-xs font-semibold text-carbon/75">Categorías (ninguna = todas)</legend>
            <div className="flex flex-wrap gap-2">
              {opciones.categorias.map((c) => (
                <button key={c} type="button" aria-pressed={categorias.includes(c)} onClick={() => alternar(categorias, setCategorias, c)} className={chip(categorias.includes(c))}>
                  {c}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {opciones.ubicaciones.length > 0 && (
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-xs font-semibold text-carbon/75">Ubicaciones (ninguna = todas)</legend>
            <div className="flex flex-wrap gap-2">
              {opciones.ubicaciones.map((u) => (
                <button key={u} type="button" aria-pressed={ubicaciones.includes(u)} onClick={() => alternar(ubicaciones, setUbicaciones, u)} className={chip(ubicaciones.includes(u))}>
                  {u}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        <button type="button" onClick={abrir} disabled={abriendo || entran === 0} className={`btn-vino inline-flex items-center gap-2 px-4 py-2.5 text-sm ${focusRing}`}>
          {abriendo ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ClipboardList size={16} aria-hidden="true" />}
          Empezar recuento ({entran} {entran === 1 ? 'ingrediente' : 'ingredientes'})
        </button>
      </div>
    );
  }

  const r = actual.recuento;
  if (r.estado === 'pendiente') {
    return (
      <div className="space-y-2">
        <p className="flex items-start gap-2 rounded-r-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          Recuento terminado ({r.lineas} {r.lineas === 1 ? 'ingrediente' : 'ingredientes'}). Lo está revisando el admin; si pide volver a contar algo, aparecerá aquí.
        </p>
        <button type="button" onClick={cargar} className={`text-sm font-semibold text-vino hover:underline ${focusRing}`}>
          Actualizar
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-carbon/75">
          Empezado {fechaHora(r.empezado_at)}
          {r.abierto_por_nombre && ` por ${r.abierto_por_nombre}`} · <strong>{lineas.length - faltan}</strong> de {lineas.length} contados
        </p>
        <button type="button" onClick={cargar} className={`text-sm font-semibold text-vino hover:underline ${focusRing}`}>
          Actualizar
        </button>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-carbon/10" aria-hidden="true">
        <div className="h-full bg-vino transition-all" style={{ width: `${lineas.length ? ((lineas.length - faltan) / lineas.length) * 100 : 0}%` }} />
      </div>
      {error && <Notice kind="error">{error}</Notice>}

      <ul className="divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
        {lineas.map((l) => {
          const abierta = editando === l.insumo_id;
          return (
            <li key={l.insumo_id} className={l.volver_a_contar ? 'bg-amber-50/60' : ''}>
              <button
                type="button"
                onClick={() => (abierta ? setEditando(null) : empezarEdicion(l))}
                aria-expanded={abierta}
                className={`flex w-full flex-wrap items-baseline gap-x-3 px-3 py-2.5 text-left ${focusRing}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="font-semibold text-carbon">{l.nombre}</span>
                  <span className="ml-2 text-xs text-carbon/55">{[l.ubicacion, l.categoria].filter(Boolean).join(' · ')}</span>
                </span>
                {l.volver_a_contar ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    <RotateCcw size={12} aria-hidden="true" /> Vuelve a contarlo
                  </span>
                ) : l.contado === null ? (
                  <span className="text-xs font-semibold text-vino">Sin contar</span>
                ) : (
                  <span className="text-sm tabular-nums text-emerald-800">
                    ✔ {l.contado_texto ?? textoCantidad(l.contado, l)}
                    {l.contado_por_nombre && <span className="ml-1 text-xs text-carbon/50">({l.contado_por_nombre})</span>}
                  </span>
                )}
              </button>
              {abierta && (
                <div className="space-y-3 px-3 pb-3">
                  <CantidadFormato ingrediente={l} valor={valor} onChange={setValor} disabled={guardando} permitirCero />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => guardar(l)} disabled={guardando} className={`btn-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
                      {guardando && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Guardar
                    </button>
                    <button type="button" onClick={() => setEditando(null)} disabled={guardando} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <button type="button" onClick={terminar} disabled={guardando || faltan > 0} className={`btn-vino inline-flex items-center gap-2 px-4 py-2.5 text-sm ${focusRing}`}>
        <CheckCircle2 size={16} aria-hidden="true" />
        {faltan > 0 ? `Faltan ${faltan} por contar` : 'Terminar recuento'}
      </button>
      <p className="text-xs text-carbon/55">Todo tiene que tener número: 0 si no queda nada. Varias personas pueden contar a la vez en este recuento.</p>
    </div>
  );
}
