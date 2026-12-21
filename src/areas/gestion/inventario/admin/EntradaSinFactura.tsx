import { useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { nuevoId, registrarEntradaSinFactura, type LineaEntrada } from '@/areas/gestion/inventario/api';
import { CANTIDAD_VACIA, aBase, aDatetimeLocal, leerNumero, textoEscrito, type CantidadEscrita } from '@/areas/gestion/inventario/logica';
import { CantidadFormato } from '@/areas/gestion/inventario/components/CantidadFormato';
import { MOTIVOS_ENTRADA, type MotivoEntrada, type StockIngrediente } from '@/areas/gestion/inventario/types';

const inputClass = `h-11 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-base outline-none focus:border-vino ${focusRing}`;

interface Linea {
  key: number;
  insumoId: number | null;
  cantidad: CantidadEscrita;
}

let clave = 1;

/**
 * Entrada sin factura (INV-D20, solo admin): Regalo del proveedor, Traspaso u Otro. Suma al stock con la hora
 * en que llegó (pasada o ahora, nunca futura). Las compras con factura llegan en INV5.
 */
export function EntradaSinFactura({ stock, onHecha }: { stock: StockIngrediente[]; onHecha: () => void }) {
  const [motivo, setMotivo] = useState<MotivoEntrada | null>(null);
  const [recepcion, setRecepcion] = useState(() => aDatetimeLocal(new Date()));
  const [lineas, setLineas] = useState<Linea[]>(() => [{ key: clave++, insumoId: null, cantidad: CANTIDAD_VACIA }]);
  const [notas, setNotas] = useState('');
  const [solicitud, setSolicitud] = useState(nuevoId);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);

  const porId = useMemo(() => new Map(stock.map((i) => [i.id, i])), [stock]);
  const porCategoria = useMemo(() => {
    const m = new Map<string, StockIngrediente[]>();
    for (const i of stock) m.set(i.categoria ?? 'Sin categoría', [...(m.get(i.categoria ?? 'Sin categoría') ?? []), i]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [stock]);

  const cambiar = (key: number, cambios: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.key === key ? { ...l, ...cambios } : l)));

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!motivo) return setError('Elige el motivo de la entrada.');
    if (motivo === 'otro' && !notas.trim()) return setError('Con «Otro», escribe de dónde viene la mercancía.');
    const fecha = new Date(recepcion);
    if (Number.isNaN(fecha.getTime())) return setError('Revisa la hora de llegada.');
    if (fecha.getTime() > Date.now() + 5 * 60_000) return setError('La hora de llegada no puede ser futura.');
    const usadas = lineas.filter((l) => l.insumoId !== null || l.cantidad.envases.trim() || l.cantidad.sueltos.trim());
    if (usadas.length === 0) return setError('Añade al menos un ingrediente.');
    const ids = usadas.map((l) => l.insumoId);
    if (new Set(ids).size !== ids.length) return setError('Hay un ingrediente repetido: júntalo en una sola línea.');
    const envio: LineaEntrada[] = [];
    for (const l of usadas) {
      const ing = l.insumoId !== null ? porId.get(l.insumoId) : undefined;
      if (!ing) return setError('Elige el ingrediente de cada línea.');
      const base = aBase(l.cantidad, ing.cantidad_formato);
      if (base === null) return setError(`Revisa la cantidad de ${ing.nombre}.`);
      const soloEnvases = !l.cantidad.sueltos.trim() && l.cantidad.envases.trim() && ing.cantidad_formato > 1;
      envio.push(
        soloEnvases
          ? { insumo_id: ing.id, cantidad: leerNumero(l.cantidad.envases)!, unidad: 'formato', cantidad_texto: textoEscrito(l.cantidad, ing) }
          : { insumo_id: ing.id, cantidad: base, unidad: 'base', cantidad_texto: textoEscrito(l.cantidad, ing) }
      );
    }
    setGuardando(true);
    const { error: err } = await registrarEntradaSinFactura({
      id: solicitud,
      motivo,
      recepcionAt: fecha.toISOString(),
      lineas: envio,
      notas: notas.trim() || null,
    });
    setGuardando(false);
    if (err) return setError(err);
    setHecha(`Entrada registrada: ${envio.length} ${envio.length === 1 ? 'ingrediente' : 'ingredientes'}.`);
    setMotivo(null);
    setNotas('');
    setLineas([{ key: clave++, insumoId: null, cantidad: CANTIDAD_VACIA }]);
    setRecepcion(aDatetimeLocal(new Date()));
    setSolicitud(nuevoId());
    onHecha();
  };

  if (stock.length === 0) {
    return <Notice kind="info">Primero enciende «Controlar stock» en los ingredientes, en la pestaña Ajustes.</Notice>;
  }

  return (
    <form onSubmit={enviar} className="max-w-[640px] space-y-4" noValidate>
      <p className="text-sm text-carbon/70">
        Para mercancía que llega <strong>sin factura</strong>: un regalo del proveedor o un traspaso. Las compras con factura se sumarán desde
        Gastos (llega en INV5).
      </p>
      {hecha && (
        <p className="flex items-start gap-2 rounded-r-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> {hecha}
        </p>
      )}

      <fieldset className="min-w-0">
        <legend className="text-xs font-semibold text-carbon/75">Motivo</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {MOTIVOS_ENTRADA.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={motivo === m.id}
              onClick={() => setMotivo(m.id)}
              className={`min-h-11 rounded-r-sm border px-3 text-sm font-semibold ${focusRing} ${
                motivo === m.id ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon/80 hover:border-vino'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="block max-w-xs text-xs font-semibold text-carbon/75">
        Cuándo llegó
        <input type="datetime-local" value={recepcion} max={aDatetimeLocal(new Date())} onChange={(e) => setRecepcion(e.target.value)} className={`${inputClass} mt-1 block`} />
      </label>

      <ul className="space-y-3">
        {lineas.map((l) => {
          const ing = l.insumoId !== null ? porId.get(l.insumoId) : undefined;
          return (
            <li key={l.key} className="rounded-r-md border border-carbon/10 bg-white p-3">
              <div className="flex items-end gap-2">
                <label className="min-w-0 flex-1 text-xs font-semibold text-carbon/75">
                  Ingrediente
                  <select
                    value={l.insumoId ?? ''}
                    onChange={(e) => cambiar(l.key, { insumoId: e.target.value ? Number(e.target.value) : null, cantidad: CANTIDAD_VACIA })}
                    className={`${inputClass} mt-1 block`}
                  >
                    <option value="">— Elegir —</option>
                    {porCategoria.map(([cat, lista]) => (
                      <optgroup key={cat} label={cat}>
                        {lista.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.nombre}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                {lineas.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setLineas((ls) => ls.filter((x) => x.key !== l.key))}
                    aria-label={`Quitar ${ing?.nombre ?? 'línea'}`}
                    className={`flex h-11 w-11 items-center justify-center rounded-full border border-carbon/15 text-carbon/60 hover:border-vino hover:text-vino ${focusRing}`}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
              {ing && (
                <div className="mt-3">
                  <CantidadFormato ingrediente={ing} valor={l.cantidad} onChange={(c) => cambiar(l.key, { cantidad: c })} disabled={guardando} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => setLineas((ls) => [...ls, { key: clave++, insumoId: null, cantidad: CANTIDAD_VACIA }])} className={`btn-outline-vino inline-flex items-center gap-1.5 ${focusRing}`}>
        <Plus size={16} aria-hidden="true" /> Otro ingrediente
      </button>

      <label className="block text-xs font-semibold text-carbon/75">
        Notas {motivo === 'otro' ? '(obligatorias)' : '(opcional)'}
        <input value={notas} maxLength={300} onChange={(e) => setNotas(e.target.value)} placeholder="De dónde viene" className={`${inputClass} mt-1 block`} />
      </label>

      {error && <Notice kind="error">{error}</Notice>}

      <button type="submit" disabled={guardando} className={`btn-vino inline-flex min-h-11 items-center gap-2 px-5 ${focusRing}`}>
        {guardando && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
        Registrar la entrada
      </button>
    </form>
  );
}
