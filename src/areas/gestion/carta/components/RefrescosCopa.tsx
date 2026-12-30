import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react';
import { Checkbox, Notice, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { parseEurosToCents } from '@/plataforma/lib/formato';
import {
  centsToInput,
  fetchRefrescosAdmin,
  guardarRefrescos,
  marcarPideRefresco,
  type CategoryRow,
  type IngredienteRefresco,
  type ProductRow,
  type RefrescoAdmin,
  type RefrescoGuardar,
  type SectionRow,
} from '@/nucleo/catalogo';
import { byOrder, iconButton, selectClass } from '@/areas/gestion/carta/components/comun';

// Refrescos de las copas (docs/gestion/INVENTARIO.md, INV9): qué refrescos se eligen en el TPV y qué copas los piden.

interface Fila {
  key: string;
  id?: number;
  insumo_id: string;
  nombre: string;
  suplemento: string;
  activo: boolean;
}

const aFila = (r: RefrescoAdmin): Fila => ({
  key: `r${r.id}`,
  id: r.id,
  insumo_id: String(r.insumo_id),
  nombre: r.nombre,
  suplemento: r.suplemento_centimos ? centsToInput(r.suplemento_centimos) : '',
  activo: r.activo,
});

const inputClass =
  'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino focus:ring-1 focus:ring-vino/30 sm:text-sm';

export function RefrescosCopa({
  categories,
  sections,
  products,
  onClose,
  onProductos,
}: {
  categories: CategoryRow[];
  sections: SectionRow[];
  products: ProductRow[];
  onClose: () => void;
  /** Los productos cuya marca «pide refresco» ha cambiado (ya guardados). */
  onProductos: (cambios: { id: number; pide_refresco: boolean }[]) => void;
}) {
  const [cargando, setCargando] = useState(true);
  const [ingredientes, setIngredientes] = useState<IngredienteRefresco[]>([]);
  const [controlados, setControlados] = useState<Map<number, boolean>>(new Map());
  const [filas, setFilas] = useState<Fila[]>([]);
  const [marcados, setMarcados] = useState<Set<number>>(() => new Set(products.filter((p) => p.pide_refresco).map((p) => p.id)));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    fetchRefrescosAdmin().then(({ datos, error: e }) => {
      if (!vivo) return;
      setCargando(false);
      if (!datos) return setError(e);
      setIngredientes(datos.ingredientes);
      setControlados(new Map(datos.ingredientes.map((i) => [i.id, i.controlar_stock])));
      setFilas(datos.refrescos.map(aFila));
    });
    return () => {
      vivo = false;
    };
  }, []);

  const cambiar = (key: string, cambio: Partial<Fila>) => {
    setHecho(null);
    setFilas((fs) => fs.map((f) => (f.key === key ? { ...f, ...cambio } : f)));
  };
  const mover = (i: number, d: -1 | 1) =>
    setFilas((fs) => {
      const j = i + d;
      if (j < 0 || j >= fs.length) return fs;
      const copia = [...fs];
      [copia[i], copia[j]] = [copia[j], copia[i]];
      return copia;
    });
  const elegirIngrediente = (key: string, insumoId: string, nombreActual: string) => {
    const ing = ingredientes.find((i) => String(i.id) === insumoId);
    // El nombre que sale en el TPV se propone a partir del ingrediente, si aún está vacío.
    cambiar(key, { insumo_id: insumoId, ...(nombreActual.trim() === '' && ing ? { nombre: ing.nombre } : {}) });
  };

  // Las categorías de copas (por su nombre o código). Las demás (vinos, refrescos…) se esconden para no marcarlas sin querer.
  const esCategoriaCopas = (c: CategoryRow) => /copa/i.test(`${c.id} ${c.nombre}`);
  const [verTodas, setVerTodas] = useState(false);

  // Copas por categoría y separador, para marcar cuáles piden refresco.
  const grupos = useMemo(() => {
    const out: { key: string; titulo: string; productos: ProductRow[] }[] = [];
    for (const c of [...categories].sort(byOrder)) {
      if (!verTodas && !esCategoriaCopas(c)) continue;
      const prods = products.filter((p) => p.categoria_id === c.id && p.activo).sort(byOrder);
      if (prods.length === 0) continue;
      const secs = sections.filter((s) => s.categoria_id === c.id).sort(byOrder);
      const ids = new Set(secs.map((s) => s.id));
      const sueltos = prods.filter((p) => !p.seccion_id || !ids.has(p.seccion_id));
      if (sueltos.length) out.push({ key: c.id, titulo: c.nombre, productos: sueltos });
      for (const s of secs) {
        const ps = prods.filter((p) => p.seccion_id === s.id);
        if (ps.length) out.push({ key: `${c.id}/${s.id}`, titulo: `${c.nombre} · ${s.nombre}`, productos: ps });
      }
    }
    return out;
  }, [categories, sections, products, verTodas]);
  const [grupoAbierto, setGrupoAbierto] = useState<string | null>(null);

  const marcar = (ids: number[], valor: boolean) => {
    setHecho(null);
    setMarcados((m) => {
      const n = new Set(m);
      for (const id of ids) if (valor) n.add(id);
      else n.delete(id);
      return n;
    });
  };

  const guardar = async () => {
    setError(null);
    setHecho(null);
    const lista: RefrescoGuardar[] = [];
    for (const f of filas) {
      if (!f.insumo_id) return setError('Elige el ingrediente de cada refresco (o quita la fila).');
      if (!f.nombre.trim()) return setError('Escribe el nombre de cada refresco, como sale en el TPV.');
      const sup = parseEurosToCents(f.suplemento);
      if (sup === undefined) return setError(`${f.nombre}: escribe el suplemento como 0,50, o déjalo vacío.`);
      lista.push({ ...(f.id ? { id: f.id } : {}), insumo_id: Number(f.insumo_id), nombre: f.nombre.trim(), suplemento_centimos: sup ?? 0, activo: f.activo });
    }
    const repetido = lista.find((l, i) => lista.findIndex((x) => x.insumo_id === l.insumo_id) !== i);
    if (repetido) return setError(`${repetido.nombre}: ese ingrediente ya está en otra fila.`);

    setGuardando(true);
    const r = await guardarRefrescos(lista);
    if (!r.datos) {
      setGuardando(false);
      return setError(r.error);
    }
    setFilas(r.datos.refrescos.map(aFila));

    const antes = new Set(products.filter((p) => p.pide_refresco).map((p) => p.id));
    const encender = [...marcados].filter((id) => !antes.has(id));
    const apagar = [...antes].filter((id) => !marcados.has(id));
    const e1 = await marcarPideRefresco(encender, true);
    const e2 = e1 ?? (await marcarPideRefresco(apagar, false));
    setGuardando(false);
    if (e2) return setError(`La lista de refrescos se ha guardado, pero las copas no: ${e2}`);
    onProductos([...encender.map((id) => ({ id, pide_refresco: true })), ...apagar.map((id) => ({ id, pide_refresco: false }))]);
    setHecho('Guardado. El TPV lo verá al recargar la carta (F5).');
  };

  const sinControl = filas.filter((f) => f.insumo_id && controlados.get(Number(f.insumo_id)) === false);
  // El TPV solo pregunta si hay algún refresco activo ya guardado.
  const hayGuardados = filas.some((f) => f.id && f.activo);
  // Marcados fuera de las categorías de copas (un vino o una Coca-Cola no llevan refresco).
  const fueraDeCopas = useMemo(() => {
    const copas = new Set(categories.filter(esCategoriaCopas).map((c) => c.id));
    const porCategoria = new Map<string, number[]>();
    for (const p of products) {
      if (!marcados.has(p.id) || copas.has(p.categoria_id)) continue;
      porCategoria.set(p.categoria_id, [...(porCategoria.get(p.categoria_id) ?? []), p.id]);
    }
    return [...porCategoria].map(([id, ids]) => ({ nombre: categories.find((c) => c.id === id)?.nombre ?? id, ids }));
  }, [categories, products, marcados]);

  return (
    <Modal open title="Refrescos de las copas" onClose={onClose} busy={guardando} maxWidth="760px">
      {cargando ? (
        <div className="flex items-center gap-2 py-10 text-carbon/60" role="status">
          <Loader2 size={20} className="animate-spin text-vino" aria-hidden="true" /> Cargando…
        </div>
      ) : (
        <div className="space-y-6">
          <section>
            <h3 className="font-display text-lg font-semibold text-vino">1. Los refrescos que se eligen</h3>
            <p className="mt-1 text-sm text-carbon/65">
              Al pedir una copa, el TPV enseña «Sola» y estos botones, en este orden. Cada uno resta 1 unidad de su ingrediente (la lata o
              botella pequeña). El primero es el de referencia para el coste de la copa en Rentabilidad.
            </p>
            {filas.length === 0 && <p className="mt-3 text-sm text-carbon/60">Todavía no hay refrescos. Añade el primero.</p>}
            <ul className="mt-3 space-y-2">
              {filas.map((f, i) => (
                <li key={f.key} className={`rounded-r-sm border p-3 ${f.activo ? 'border-carbon/15 bg-white' : 'border-carbon/10 bg-carbon/5'}`}>
                  <div className="grid gap-2 sm:grid-cols-[1.3fr_1fr_90px_auto] sm:items-end">
                    <div>
                      <label htmlFor={`rf-ing-${f.key}`} className="mb-1 block text-xs font-semibold text-carbon/80">Ingrediente</label>
                      <select id={`rf-ing-${f.key}`} value={f.insumo_id} onChange={(e) => elegirIngrediente(f.key, e.target.value, f.nombre)} className={selectClass}>
                        <option value="">Elige…</option>
                        {ingredientes.map((ing) => (
                          <option key={ing.id} value={ing.id}>{ing.nombre}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`rf-nom-${f.key}`} className="mb-1 block text-xs font-semibold text-carbon/80">Nombre en el TPV</label>
                      <input id={`rf-nom-${f.key}`} value={f.nombre} maxLength={40} onChange={(e) => cambiar(f.key, { nombre: e.target.value })} placeholder="Coca-Cola" className={inputClass} />
                    </div>
                    <div>
                      <label htmlFor={`rf-sup-${f.key}`} className="mb-1 block text-xs font-semibold text-carbon/80">Suplemento €</label>
                      <input id={`rf-sup-${f.key}`} value={f.suplemento} inputMode="decimal" onChange={(e) => cambiar(f.key, { suplemento: e.target.value })} placeholder="0" className={inputClass} />
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={`Subir ${f.nombre || 'refresco'}`} className={iconButton}>
                        <ArrowUp size={16} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => mover(i, 1)} disabled={i === filas.length - 1} aria-label={`Bajar ${f.nombre || 'refresco'}`} className={iconButton}>
                        <ArrowDown size={16} aria-hidden="true" />
                      </button>
                      {!f.id && (
                        <button type="button" onClick={() => setFilas((fs) => fs.filter((x) => x.key !== f.key))} aria-label="Quitar esta fila" className={iconButton}>
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  {f.id && (
                    <div className="mt-2">
                      <Checkbox checked={f.activo} onChange={(v) => cambiar(f.key, { activo: v })}>
                        Sale en el TPV (apágalo en vez de borrarlo: las ventas antiguas lo nombran)
                      </Checkbox>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setFilas((fs) => [...fs, { key: `n${Date.now()}`, insumo_id: '', nombre: '', suplemento: '', activo: true }])}
              className={`btn-outline-vino mt-3 ${focusRing}`}
            >
              <Plus size={16} aria-hidden="true" /> Añadir refresco
            </button>
            {ingredientes.length === 0 && (
              <p className="mt-2 text-sm text-carbon/60">No hay ingredientes que se cuenten por unidades. Créalos en Rentabilidad (unidad «ud»).</p>
            )}
            {!hayGuardados && (
              <div className="mt-3">
                <Notice kind="error">
                  Hasta que añadas al menos un refresco y pulses «Guardar», el TPV no pregunta «¿con qué refresco?»: las copas se cobran como siempre.
                </Notice>
              </div>
            )}
            {sinControl.length > 0 && (
              <div className="mt-3">
                <Notice kind="info">
                  {sinControl.map((f) => f.nombre || 'Un refresco').join(', ')}: su ingrediente no tiene «Controlar stock». Se puede elegir en el TPV,
                  pero no restará del inventario hasta que lo enciendas en Panel → Inventario → Ajustes.
                </Notice>
              </div>
            )}
          </section>

          <section>
            <h3 className="font-display text-lg font-semibold text-vino">2. Qué copas piden refresco</h3>
            <p className="mt-1 text-sm text-carbon/65">
              Marcadas: {marcados.size}. Abre un grupo para marcar sus copas (también se marca una a una al editar el producto).
              {!verTodas && ' Solo se enseñan las categorías de copas.'}
            </p>
            {fueraDeCopas.length > 0 && (
              <div className="mt-3">
                <Notice kind="error">
                  Hay productos marcados fuera de las copas: {fueraDeCopas.map((g) => `${g.nombre} (${g.ids.length})`).join(', ')}. Un vino o un refresco no
                  llevan refresco: si se quedan marcados, el TPV preguntará «¿con qué refresco?» al venderlos.
                  <button
                    type="button"
                    onClick={() => marcar(fueraDeCopas.flatMap((g) => g.ids), false)}
                    className={`mt-2 block rounded-full border border-vino/40 bg-white px-3 py-1 text-xs font-semibold text-vino ${focusRing}`}
                  >
                    Quitar los de fuera de las copas
                  </button>
                </Notice>
              </div>
            )}
            <ul className="mt-3 divide-y divide-carbon/10 rounded-r-sm border border-carbon/15 bg-white">
              {grupos.map((g) => {
                const ids = g.productos.map((p) => p.id);
                const n = ids.filter((id) => marcados.has(id)).length;
                const abierto = grupoAbierto === g.key;
                return (
                  <li key={g.key} className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button type="button" onClick={() => setGrupoAbierto(abierto ? null : g.key)} aria-expanded={abierto} className={`text-left text-sm font-semibold text-carbon hover:text-vino ${focusRing}`}>
                        {g.titulo} <span className="font-normal text-carbon/60">({n} de {ids.length})</span>
                      </button>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => marcar(ids, true)} disabled={n === ids.length} className={`rounded-full border border-vino/40 px-3 py-1 text-xs font-semibold text-vino disabled:opacity-40 ${focusRing}`}>
                          Marcar todas
                        </button>
                        <button type="button" onClick={() => marcar(ids, false)} disabled={n === 0} className={`rounded-full border border-carbon/25 px-3 py-1 text-xs font-semibold text-carbon/70 disabled:opacity-40 ${focusRing}`}>
                          Quitar todas
                        </button>
                      </div>
                    </div>
                    {abierto && (
                      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                        {g.productos.map((p) => (
                          <Checkbox key={p.id} checked={marcados.has(p.id)} onChange={(v) => marcar([p.id], v)}>
                            {p.nombre}
                          </Checkbox>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {!verTodas && grupos.length === 0 && (
              <p className="mt-2 text-sm text-carbon/60">No hay ninguna categoría que se llame «Copas».</p>
            )}
            <button type="button" onClick={() => setVerTodas((v) => !v)} className={`mt-2 text-sm font-semibold text-vino underline-offset-2 hover:underline ${focusRing}`}>
              {verTodas ? 'Ver solo las copas' : 'Ver también las demás categorías'}
            </button>
          </section>

          {error && <Notice kind="error">{error}</Notice>}
          {hecho && <Notice kind="success">{hecho}</Notice>}
          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            <button type="button" onClick={onClose} disabled={guardando} className={`btn-outline-vino flex-1 py-3 ${focusRing}`}>Cerrar</button>
            <button type="button" onClick={guardar} disabled={guardando} className={`btn-vino flex flex-1 items-center justify-center gap-2 py-3 disabled:opacity-60 ${focusRing}`}>
              {guardando && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
