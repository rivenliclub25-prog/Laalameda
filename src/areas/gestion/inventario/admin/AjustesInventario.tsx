import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Notice, Switch, focusRing } from '@/plataforma/ui/FormControls';
import { fetchIngredientesAjustes, guardarAjustes } from '@/areas/gestion/inventario/api';
import { IVAS, TIPOS_ARTICULO, type CambiosAjustes, type IngredienteAjustes, type TipoArticulo } from '@/areas/gestion/inventario/types';

const selectClass = `h-9 rounded-r-sm border border-carbon/25 bg-white px-2 text-sm outline-none focus:border-vino ${focusRing}`;

/**
 * Ajustes de inventario de cada ingrediente (INV-D7, INV-D8): «Controlar stock», tipo, IVA por defecto y ubicación.
 * Se arranca con las bebidas: el botón de cada categoría enciende o apaga todas de una vez.
 */
export function AjustesInventario({ onCambiado }: { onCambiado: () => void }) {
  const [ingredientes, setIngredientes] = useState<IngredienteAjustes[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');

  useEffect(() => {
    fetchIngredientesAjustes().then(({ data, error: err }) => {
      setIngredientes(data);
      setError(err);
    });
  }, []);

  const guardar = async (ids: number[], cambios: CambiosAjustes, clave: string) => {
    setGuardando(clave);
    setError(null);
    const { data, error: err } = await guardarAjustes(ids, cambios);
    setGuardando(null);
    if (err) return setError(err);
    if (data) setIngredientes(data);
    onCambiado();
  };

  const ubicaciones = useMemo(() => [...new Set((ingredientes ?? []).map((i) => i.ubicacion).filter((u): u is string => !!u))].sort((a, b) => a.localeCompare(b, 'es')), [ingredientes]);

  const grupos = useMemo(() => {
    const q = buscar.trim().toLocaleLowerCase('es');
    const m = new Map<string, IngredienteAjustes[]>();
    for (const i of ingredientes ?? []) {
      if (!i.activo && !i.controlar_stock) continue;
      if (q && !`${i.nombre} ${i.categoria ?? ''}`.toLocaleLowerCase('es').includes(q)) continue;
      const c = i.categoria ?? 'Sin categoría';
      m.set(c, [...(m.get(c) ?? []), i]);
    }
    return [...m.entries()];
  }, [ingredientes, buscar]);

  if (!ingredientes) {
    return error ? (
      <Notice kind="error">{error}</Notice>
    ) : (
      <p className="flex items-center gap-2 text-sm text-carbon/60" role="status">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando ingredientes…
      </p>
    );
  }

  const encendidos = ingredientes.filter((i) => i.controlar_stock).length;

  return (
    <div>
      <p className="text-sm text-carbon/70">
        Solo los ingredientes con <strong>Controlar stock</strong> encendido tienen stock ({encendidos} de {ingredientes.length}). Apagado, sigue en la
        receta para el coste pero no deja movimientos. Se arranca con refrescos, vinos y copas (INV-D8).
      </p>
      <label className="mt-3 block max-w-xs">
        <span className="sr-only">Buscar ingrediente</span>
        <input
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar ingrediente o categoría"
          className={`h-10 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-sm outline-none focus:border-vino ${focusRing}`}
        />
      </label>
      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <datalist id="inventario-ubicaciones">
        {ubicaciones.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      {grupos.map(([categoria, lista]) => {
        const todos = lista.every((i) => i.controlar_stock);
        const clave = `cat:${categoria}`;
        return (
          <section key={categoria} className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-carbon/60">{categoria}</h3>
              <button
                type="button"
                disabled={guardando !== null}
                onClick={() => guardar(lista.map((i) => i.id), { controlar_stock: !todos }, clave)}
                className={`inline-flex items-center gap-1.5 rounded-full border border-carbon/20 bg-white px-3 py-1.5 text-xs font-semibold hover:border-vino ${focusRing}`}
              >
                {guardando === clave && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
                {todos ? 'Apagar toda la categoría' : 'Encender toda la categoría'}
              </button>
            </div>
            <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
              {lista.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                  <Switch
                    checked={i.controlar_stock}
                    disabled={guardando !== null}
                    onChange={(v) => guardar([i.id], { controlar_stock: v }, `c:${i.id}`)}
                    label={`Controlar stock de ${i.nombre}`}
                  />
                  <span className="min-w-[160px] flex-1">
                    <span className="block font-semibold text-carbon">
                      {i.nombre}
                      {!i.activo && <span className="ml-1 text-xs font-normal text-carbon/55">(de baja)</span>}
                    </span>
                    <span className="block text-xs text-carbon/55">
                      {i.formato ?? '—'}
                      {i.en_recetas === 0 ? ' · en ninguna receta' : ` · en ${i.en_recetas} ${i.en_recetas === 1 ? 'receta' : 'recetas'}`}
                    </span>
                  </span>
                  <label className="text-xs text-carbon/70">
                    <span className="sr-only">Tipo de {i.nombre}</span>
                    <select
                      value={i.tipo_articulo}
                      disabled={guardando !== null}
                      onChange={(e) => guardar([i.id], { tipo_articulo: e.target.value as TipoArticulo }, `t:${i.id}`)}
                      className={selectClass}
                    >
                      {TIPOS_ARTICULO.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs text-carbon/70">
                    <span className="sr-only">IVA por defecto de {i.nombre}</span>
                    <select
                      value={i.iva_defecto_pct ?? ''}
                      disabled={guardando !== null}
                      onChange={(e) => guardar([i.id], { iva_defecto_pct: e.target.value === '' ? null : Number(e.target.value) }, `i:${i.id}`)}
                      className={selectClass}
                    >
                      <option value="">IVA —</option>
                      {IVAS.map((v) => (
                        <option key={v} value={v}>
                          IVA {v} %
                        </option>
                      ))}
                    </select>
                  </label>
                  <UbicacionInput
                    valor={i.ubicacion}
                    nombre={i.nombre}
                    disabled={guardando !== null}
                    onGuardar={(u) => guardar([i.id], { ubicacion: u }, `u:${i.id}`)}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Ubicación en texto libre con sugerencias (Barra, Cámara, Almacén…). Se guarda al salir del campo. */
function UbicacionInput({ valor, nombre, disabled, onGuardar }: { valor: string | null; nombre: string; disabled: boolean; onGuardar: (u: string | null) => void }) {
  const [texto, setTexto] = useState(valor ?? '');
  useEffect(() => setTexto(valor ?? ''), [valor]);
  const guardar = () => {
    const t = texto.trim() || null;
    if (t !== (valor ?? null)) onGuardar(t);
  };
  return (
    <label className="text-xs text-carbon/70">
      <span className="sr-only">Ubicación de {nombre}</span>
      <input
        value={texto}
        list="inventario-ubicaciones"
        maxLength={60}
        disabled={disabled}
        placeholder="Ubicación"
        onChange={(e) => setTexto(e.target.value)}
        onBlur={guardar}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        className={`${selectClass} w-32`}
      />
    </label>
  );
}
