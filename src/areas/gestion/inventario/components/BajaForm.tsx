import { useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { nuevoId, registrarBaja } from '@/areas/gestion/inventario/api';
import { CANTIDAD_VACIA, aBase, formatBase, textoEscrito, type CantidadEscrita } from '@/areas/gestion/inventario/logica';
import { CantidadFormato } from '@/areas/gestion/inventario/components/CantidadFormato';
import { MOTIVOS_BAJA, type MotivoBaja, type StockIngrediente } from '@/areas/gestion/inventario/types';

const selectClass = `h-11 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-base outline-none focus:border-vino ${focusRing}`;

/**
 * Baja rápida (INV-D21): ingrediente, cantidad, motivo y nota. Resta al momento y en el recuento sale como
 * pérdida explicada. La usan el camarero (#/inventario) y el admin (Panel → Inventario).
 */
export function BajaForm({ stock, onHecha }: { stock: StockIngrediente[]; onHecha: () => void }) {
  const [insumoId, setInsumoId] = useState<number | null>(null);
  const [cantidad, setCantidad] = useState<CantidadEscrita>(CANTIDAD_VACIA);
  const [motivo, setMotivo] = useState<MotivoBaja | null>(null);
  const [nota, setNota] = useState('');
  const [solicitud, setSolicitud] = useState(nuevoId);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);

  const porCategoria = useMemo(() => {
    const m = new Map<string, StockIngrediente[]>();
    for (const i of stock) m.set(i.categoria ?? 'Sin categoría', [...(m.get(i.categoria ?? 'Sin categoría') ?? []), i]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [stock]);

  const ing = stock.find((i) => i.id === insumoId) ?? null;
  const total = ing ? aBase(cantidad, ing.cantidad_formato) : null;
  const faltaNota = motivo === 'otro' && !nota.trim();

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!ing) return setError('Elige el ingrediente.');
    if (total === null) return setError('Escribe la cantidad.');
    if (!motivo) return setError('Elige el motivo.');
    if (faltaNota) return setError('Con «Otro», escribe qué ha pasado.');
    setGuardando(true);
    const { error: err } = await registrarBaja({
      id: solicitud,
      insumoId: ing.id,
      cantidad: total,
      motivo,
      cantidadTexto: textoEscrito(cantidad, ing),
      nota: nota.trim() || null,
    });
    setGuardando(false);
    if (err) return setError(err);
    setHecha(`Baja de ${formatBase(total, ing.unidad_base)} de ${ing.nombre} (${MOTIVOS_BAJA.find((m) => m.id === motivo)?.label}).`);
    setCantidad(CANTIDAD_VACIA);
    setMotivo(null);
    setNota('');
    setSolicitud(nuevoId());
    onHecha();
  };

  if (stock.length === 0) {
    return <Notice kind="info">Todavía no hay ingredientes con «Controlar stock» encendido. Lo enciende un admin en Panel → Inventario → Ajustes.</Notice>;
  }

  return (
    <form onSubmit={enviar} className="space-y-4" noValidate>
      {hecha && (
        <p className="flex items-start gap-2 rounded-r-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> {hecha}
        </p>
      )}
      <label className="block text-xs font-semibold text-carbon/75">
        Ingrediente
        <select
          value={insumoId ?? ''}
          onChange={(e) => {
            setInsumoId(e.target.value ? Number(e.target.value) : null);
            setCantidad(CANTIDAD_VACIA);
            setHecha(null);
          }}
          className={`${selectClass} mt-1 block`}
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

      {ing && <CantidadFormato ingrediente={ing} valor={cantidad} onChange={setCantidad} disabled={guardando} />}

      <fieldset className="min-w-0">
        <legend className="text-xs font-semibold text-carbon/75">Motivo</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {MOTIVOS_BAJA.map((m) => (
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

      <label className="block text-xs font-semibold text-carbon/75">
        Nota {motivo === 'otro' ? '(obligatoria)' : '(opcional)'}
        <input
          value={nota}
          maxLength={300}
          onChange={(e) => setNota(e.target.value)}
          placeholder={motivo === 'invitacion' ? 'A quién se invitó' : 'Qué ha pasado'}
          className={`${selectClass} mt-1 block`}
        />
      </label>

      {error && <Notice kind="error">{error}</Notice>}

      <button type="submit" disabled={guardando} className={`btn-vino inline-flex min-h-11 items-center gap-2 px-5 ${focusRing}`}>
        {guardando && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
        Registrar la baja
      </button>
    </form>
  );
}
