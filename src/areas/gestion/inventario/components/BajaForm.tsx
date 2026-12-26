import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, Minus, Plus } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { fetchProductosBaja, nuevoId, registrarBaja, registrarBajaProducto } from '@/areas/gestion/inventario/api';
import { CANTIDAD_VACIA, aBase, formatBase, textoEscrito, type CantidadEscrita } from '@/areas/gestion/inventario/logica';
import { CantidadFormato } from '@/areas/gestion/inventario/components/CantidadFormato';
import { MOTIVOS_BAJA, MOTIVOS_BAJA_PRODUCTO, type MotivoBaja, type ProductoBaja, type ResultadoBajaProducto, type StockIngrediente } from '@/areas/gestion/inventario/types';

const selectClass = `h-11 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-base outline-none focus:border-vino ${focusRing}`;

type Modo = 'producto' | 'ingrediente';

/**
 * Baja rápida (INV-D21, INV7). Dos modos:
 * · Por producto: eliges un producto de la carta y cuántos; resta su receta como una venta, sin cobrarla. Es lo que se
 *   usa cuando se repone un producto en mal estado (el bar no devuelve dinero) o se invita a algo de la carta.
 * · Por ingrediente: ingrediente y cantidad (en formato o sueltos).
 * Resta al momento y en el recuento sale como pérdida explicada. La usan el camarero (#/inventario) y el admin.
 */
export function BajaForm({ stock, onHecha }: { stock: StockIngrediente[]; onHecha: () => void }) {
  const [modo, setModo] = useState<Modo>('producto');
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Cómo dar de baja" className="inline-flex rounded-r-sm border border-carbon/20 bg-white p-0.5">
        {(
          [
            ['producto', 'Por producto'],
            ['ingrediente', 'Por ingrediente'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={modo === id}
            onClick={() => setModo(id)}
            className={`min-h-10 rounded-r-sm px-4 text-sm font-semibold ${focusRing} ${modo === id ? 'bg-vino text-white' : 'text-carbon/75 hover:text-vino'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {modo === 'producto' ? <BajaProducto onHecha={onHecha} /> : <BajaIngrediente stock={stock} onHecha={onHecha} />}
    </div>
  );
}

function BajaProducto({ onHecha }: { onHecha: () => void }) {
  const [productos, setProductos] = useState<ProductoBaja[] | null>(null);
  const [errorLista, setErrorLista] = useState<string | null>(null);
  const [productoId, setProductoId] = useState<number | null>(null);
  const [cantidad, setCantidad] = useState(1);
  const [motivo, setMotivo] = useState<MotivoBaja>('reposicion');
  const [nota, setNota] = useState('');
  const [solicitud, setSolicitud] = useState(nuevoId);
  const [vista, setVista] = useState<ResultadoBajaProducto | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecha, setHecha] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void fetchProductosBaja().then(({ data, error: err }) => {
      if (!vivo) return;
      setProductos(data ?? []);
      setErrorLista(err);
    });
    return () => {
      vivo = false;
    };
  }, []);

  // Qué restaría: se pide a la base de datos (misma fórmula que la venta) al elegir producto o cantidad.
  useEffect(() => {
    if (!productoId) return;
    let vivo = true;
    void registrarBajaProducto({ id: solicitud, productId: productoId, cantidad, motivo: 'reposicion', nota: null, vista: true }).then(({ data }) => {
      if (vivo) setVista(data);
    });
    return () => {
      vivo = false;
    };
  }, [productoId, cantidad, solicitud]);

  const porCategoria = useMemo(() => {
    const m = new Map<string, ProductoBaja[]>();
    for (const p of productos ?? []) m.set(p.categoria, [...(m.get(p.categoria) ?? []), p]);
    return [...m.entries()];
  }, [productos]);

  const producto = productos?.find((p) => p.id === productoId) ?? null;
  const faltaNota = motivo === 'otro' && !nota.trim();

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!producto) return setError('Elige el producto.');
    if (faltaNota) return setError('Con «Otro», escribe qué ha pasado.');
    setGuardando(true);
    const { data, error: err } = await registrarBajaProducto({ id: solicitud, productId: producto.id, cantidad, motivo, nota: nota.trim() || null, vista: false });
    setGuardando(false);
    if (err || !data) return setError(err ?? 'No se pudo registrar la baja.');
    const restado = data.lineas.map((l) => `${formatBase(l.cantidad, l.unidad_base)} de ${l.nombre}`).join(', ');
    setHecha(`${cantidad} × ${producto.nombre} (${MOTIVOS_BAJA_PRODUCTO.find((m) => m.id === motivo)?.label}). Restado: ${restado}.`);
    setProductoId(null);
    setCantidad(1);
    setMotivo('reposicion');
    setNota('');
    setVista(null);
    setSolicitud(nuevoId());
    onHecha();
  };

  if (productos === null) return <p className="text-sm text-carbon/60">Cargando productos…</p>;
  if (errorLista) return <Notice kind="error">{errorLista}</Notice>;
  if (productos.length === 0) {
    return <Notice kind="info">Ningún producto de la carta tiene ingredientes con «Controlar stock» encendido. Usa «Por ingrediente».</Notice>;
  }

  return (
    <form onSubmit={enviar} className="space-y-4" noValidate>
      {hecha && (
        <p className="flex items-start gap-2 rounded-r-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> {hecha}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-0 flex-1 text-xs font-semibold text-carbon/75">
          Producto
          <select
            value={productoId ?? ''}
            onChange={(e) => {
              setProductoId(e.target.value ? Number(e.target.value) : null);
              setVista(null);
              setHecha(null);
            }}
            className={`${selectClass} mt-1 block`}
          >
            <option value="">— Elegir —</option>
            {porCategoria.map(([cat, lista]) => (
              <optgroup key={cat} label={cat}>
                {lista.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="text-xs font-semibold text-carbon/75">
          <span id="baja-cuantos">Cuántos</span>
          <div className="mt-1 flex items-center gap-1" role="group" aria-labelledby="baja-cuantos">
            <button type="button" aria-label="Uno menos" disabled={cantidad <= 1} onClick={() => setCantidad((c) => Math.max(1, c - 1))} className={`grid h-11 w-11 place-items-center rounded-r-sm border border-carbon/20 bg-white disabled:opacity-40 ${focusRing}`}>
              <Minus size={16} aria-hidden="true" />
            </button>
            <span className="w-10 text-center text-lg font-semibold tabular-nums text-carbon" aria-live="polite">{cantidad}</span>
            <button type="button" aria-label="Uno más" disabled={cantidad >= 50} onClick={() => setCantidad((c) => Math.min(50, c + 1))} className={`grid h-11 w-11 place-items-center rounded-r-sm border border-carbon/20 bg-white disabled:opacity-40 ${focusRing}`}>
              <Plus size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {producto && vista && vista.lineas.length > 0 && (
        <p className="rounded-r-md border border-carbon/10 bg-white px-3 py-2 text-sm text-carbon/80">
          Resta: {vista.lineas.map((l) => `${formatBase(l.cantidad, l.unidad_base)} de ${l.nombre}`).join(' · ')}
        </p>
      )}

      <fieldset className="min-w-0">
        <legend className="text-xs font-semibold text-carbon/75">Motivo</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {MOTIVOS_BAJA_PRODUCTO.map((m) => (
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
        {motivo === 'reposicion' && <p className="mt-1 text-xs text-carbon/60">El que se da a cambio, sin cobrarlo. El que salió mal ya restó al cobrarlo.</p>}
      </fieldset>

      <label className="block text-xs font-semibold text-carbon/75">
        Nota {motivo === 'otro' ? '(obligatoria)' : '(opcional)'}
        <input
          value={nota}
          maxLength={150}
          onChange={(e) => setNota(e.target.value)}
          placeholder={motivo === 'invitacion' ? 'A quién se invitó' : motivo === 'reposicion' ? 'Qué le pasaba (opcional)' : 'Qué ha pasado'}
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

function BajaIngrediente({ stock, onHecha }: { stock: StockIngrediente[]; onHecha: () => void }) {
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
