import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CupSoda,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Notice, Switch, focusRing } from '@/plataforma/ui/FormControls';
import {
  fetchCarta,
  reorder,
  saveOrder,
  updateCategory,
  updateProduct,
  updateSection,
  type CategoryRow,
  type ProductRow,
  type SectionRow,
} from '@/nucleo/catalogo';
import { AJUSTES_POR_DEFECTO, fetchAjustes, fetchRentabilidad } from '@/areas/gestion/rentabilidad';
import { type InfoCostes, byOrder, iconButton, type Result, type ProductEditorState, type SectionEditorState, type CategoryEditorState } from '@/areas/gestion/carta/components/comun';
import { ProductList } from '@/areas/gestion/carta/components/ProductList';
import { ProductEditor } from '@/areas/gestion/carta/components/ProductEditor';
import { SectionEditor, CategoryEditor } from '@/areas/gestion/carta/components/SeccionCategoriaEditor';
import { RefrescosCopa } from '@/areas/gestion/carta/components/RefrescosCopa';

/** Pestaña "Carta" del panel: categorías, separadores y productos (precio, visibilidad, agotado, orden). */
export function CartaSection() {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [productEditor, setProductEditor] = useState<ProductEditorState | null>(null);
  const [sectionEditor, setSectionEditor] = useState<SectionEditorState | null>(null);
  const [categoryEditor, setCategoryEditor] = useState<CategoryEditorState | null>(null);
  const [refrescosAbierto, setRefrescosAbierto] = useState(false);
  const [info, setInfo] = useState<InfoCostes>({ costes: new Map(), ajustes: AJUSTES_POR_DEFECTO });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    // La rentabilidad es un extra: si falla, la carta se ve igual (sin puntos de color).
    const [data, rent, aj] = await Promise.all([fetchCarta(), fetchRentabilidad(), fetchAjustes()]);
    if (!rent.error) setInfo({ costes: new Map(rent.productos.map((p) => [p.product_id, p.coste])), ajustes: aj.ajustes });
    setCategories(data.categories);
    setSections(data.sections);
    setProducts(data.products);
    setError(data.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // --- Cambios rápidos (el cambio se ve al momento y se deshace si la base de datos lo rechaza) ---

  const patchProduct = async (row: ProductRow, changes: Partial<ProductRow>, label: string) => {
    setResult(null);
    setBusyKey(`p-${row.id}`);
    setProducts((prev) => prev.map((p) => (p.id === row.id ? { ...p, ...changes } : p)));
    const res = await updateProduct(row.id, changes);
    setBusyKey(null);
    if (res.row) {
      setProducts((prev) => prev.map((p) => (p.id === row.id ? res.row! : p)));
      setResult({ kind: 'success', text: `${row.nombre}: ${label}.` });
    } else {
      setProducts((prev) => prev.map((p) => (p.id === row.id ? row : p)));
      setResult({ kind: 'error', text: `${row.nombre}: ${res.error}` });
    }
  };

  const patchCategory = async (row: CategoryRow, changes: Partial<CategoryRow>) => {
    setResult(null);
    setCategories((prev) => prev.map((c) => (c.id === row.id ? { ...c, ...changes } : c)));
    const res = await updateCategory(row.id, changes);
    if (!res.row) {
      setCategories((prev) => prev.map((c) => (c.id === row.id ? row : c)));
      setResult({ kind: 'error', text: `${row.nombre}: ${res.error}` });
    }
  };

  const patchSection = async (row: SectionRow, changes: Partial<SectionRow>) => {
    setResult(null);
    setSections((prev) => prev.map((s) => (s.id === row.id ? { ...s, ...changes } : s)));
    const res = await updateSection(row.id, changes);
    if (!res.row) {
      setSections((prev) => prev.map((s) => (s.id === row.id ? row : s)));
      setResult({ kind: 'error', text: `${row.nombre}: ${res.error}` });
    }
  };

  /** Sube o baja un elemento dentro de su grupo. */
  const move = async (
    table: 'menu_categories' | 'menu_sections' | 'products',
    group: { id: string | number; orden: number }[],
    index: number,
    direction: -1 | 1
  ) => {
    const changes = reorder(group, index, direction, (x) => x.id);
    if (changes.length === 0) return;
    const apply = <T extends { id: string | number; orden: number }>(list: T[]) =>
      list.map((item) => {
        const change = changes.find((c) => c.key === item.id);
        return change ? { ...item, orden: change.orden } : item;
      });
    if (table === 'menu_categories') setCategories(apply);
    if (table === 'menu_sections') setSections(apply);
    if (table === 'products') setProducts(apply);
    const err = await saveOrder(table, changes);
    if (err) {
      setResult({ kind: 'error', text: err });
      load();
    }
  };

  const sortedCategories = [...categories].sort(byOrder);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-vino">Carta</h2>
          <p className="mt-1 text-sm text-carbon/70">
            Los cambios se ven en la web al recargarla. Para quitar algo, apágalo: así no se pierde el historial de ventas.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setRefrescosAbierto(true)} disabled={loading} className={`btn-outline-vino disabled:opacity-60 ${focusRing}`}>
            <CupSoda size={16} aria-hidden="true" /> Refrescos de copas
          </button>
          <button type="button" onClick={() => setCategoryEditor({ mode: 'create' })} className={`btn-outline-vino ${focusRing}`}>
            <Plus size={16} aria-hidden="true" /> Categoría
          </button>
          <button
            type="button"
            onClick={() =>
              sortedCategories[0] &&
              setProductEditor({ mode: 'create', categoria_id: sortedCategories[0].id, seccion_id: null })
            }
            disabled={sortedCategories.length === 0}
            className={`btn-vino disabled:opacity-60 ${focusRing}`}
          >
            <Plus size={16} aria-hidden="true" /> Producto
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            aria-label="Actualizar"
            className={`btn-outline-vino disabled:opacity-60 ${focusRing}`}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>
      </div>

      {result && (
        <div className="mt-4" aria-live="polite">
          <Notice kind={result.kind}>{result.text}</Notice>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center gap-3 py-16 text-carbon/60" role="status">
          <Loader2 size={30} className="animate-spin text-vino" aria-hidden="true" />
          Cargando la carta…
        </div>
      ) : error ? (
        <div className="mt-4 space-y-4">
          <Notice kind="error">{error}</Notice>
          <button type="button" onClick={load} className={`btn-outline-vino ${focusRing}`}>
            <RefreshCw size={16} aria-hidden="true" /> Reintentar
          </button>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {sortedCategories.map((cat, ci) => {
            const catSections = sections.filter((s) => s.categoria_id === cat.id).sort(byOrder);
            const catProducts = products.filter((p) => p.categoria_id === cat.id);
            const sectionIds = new Set(catSections.map((s) => s.id));
            const loose = catProducts.filter((p) => !p.seccion_id || !sectionIds.has(p.seccion_id)).sort(byOrder);
            return (
              <section
                key={cat.id}
                aria-labelledby={`cat-${cat.id}`}
                className={`rounded-r-lg border border-piedra/50 bg-white/80 shadow-sm ${cat.visible ? '' : 'opacity-70'}`}
              >
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-carbon/10 bg-piedra-suave/50 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <h3 id={`cat-${cat.id}`} className="font-display text-xl font-semibold text-vino">
                      {cat.nombre}
                      {!cat.visible && <span className="pend-badge ml-2 align-middle">OCULTA</span>}
                    </h3>
                    <p className="text-xs text-carbon/50">
                      {catProducts.length} productos · id {cat.id}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-xs font-semibold text-carbon/70">
                      <Switch
                        checked={cat.visible}
                        onChange={(v) => patchCategory(cat, { visible: v })}
                        label={`Categoría ${cat.nombre} visible en la web`}
                      />
                      Visible
                    </label>
                    <button type="button" className={iconButton} disabled={ci === 0} onClick={() => move('menu_categories', sortedCategories, ci, -1)} aria-label={`Subir ${cat.nombre}`}>
                      <ArrowUp size={16} />
                    </button>
                    <button type="button" className={iconButton} disabled={ci === sortedCategories.length - 1} onClick={() => move('menu_categories', sortedCategories, ci, 1)} aria-label={`Bajar ${cat.nombre}`}>
                      <ArrowDown size={16} />
                    </button>
                    <button type="button" className={iconButton} onClick={() => setCategoryEditor({ mode: 'edit', row: cat })} aria-label={`Renombrar ${cat.nombre}`}>
                      <Pencil size={15} />
                    </button>
                    <button type="button" onClick={() => setSectionEditor({ mode: 'create', categoria_id: cat.id })} className={`rounded-r-sm px-2 py-1.5 text-xs font-semibold text-vino hover:underline ${focusRing}`}>
                      + Separador
                    </button>
                    <button type="button" onClick={() => setProductEditor({ mode: 'create', categoria_id: cat.id, seccion_id: null })} className={`rounded-r-sm px-2 py-1.5 text-xs font-semibold text-vino hover:underline ${focusRing}`}>
                      + Producto
                    </button>
                  </div>
                </header>

                <ProductList
                  rows={loose}
                  busyKey={busyKey}
                  onPatch={patchProduct}
                  onMove={(i, d) => move('products', loose, i, d)}
                  onEdit={(row) => setProductEditor({ mode: 'edit', row })}
                  info={info}
                />

                {catSections.map((sec, si) => {
                  const secProducts = catProducts.filter((p) => p.seccion_id === sec.id).sort(byOrder);
                  return (
                    <div key={sec.id} className={`border-t border-carbon/10 ${sec.visible ? '' : 'opacity-70'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-marfil/60 px-4 py-2 sm:px-5">
                        <div className="min-w-0 font-display text-lg text-vino">
                          {sec.nombre}
                          {sec.subtitulo && <span className="ml-2 font-primary text-xs text-carbon/60">— {sec.subtitulo}</span>}
                          {!sec.visible && <span className="pend-badge ml-2 align-middle">OCULTO</span>}
                        </div>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={sec.visible}
                            onChange={(v) => patchSection(sec, { visible: v })}
                            label={`Separador ${sec.nombre} visible en la web`}
                          />
                          <button type="button" className={iconButton} disabled={si === 0} onClick={() => move('menu_sections', catSections, si, -1)} aria-label={`Subir ${sec.nombre}`}>
                            <ArrowUp size={16} />
                          </button>
                          <button type="button" className={iconButton} disabled={si === catSections.length - 1} onClick={() => move('menu_sections', catSections, si, 1)} aria-label={`Bajar ${sec.nombre}`}>
                            <ArrowDown size={16} />
                          </button>
                          <button type="button" className={iconButton} onClick={() => setSectionEditor({ mode: 'edit', row: sec })} aria-label={`Editar ${sec.nombre}`}>
                            <Pencil size={15} />
                          </button>
                          <button type="button" onClick={() => setProductEditor({ mode: 'create', categoria_id: cat.id, seccion_id: sec.id })} className={`rounded-r-sm px-2 py-1.5 text-xs font-semibold text-vino hover:underline ${focusRing}`}>
                            + Producto
                          </button>
                        </div>
                      </div>
                      <ProductList
                        rows={secProducts}
                        busyKey={busyKey}
                        onPatch={patchProduct}
                        onMove={(i, d) => move('products', secProducts, i, d)}
                        onEdit={(row) => setProductEditor({ mode: 'edit', row })}
                        info={info}
                      />
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}

      {productEditor && (
      <ProductEditor
        key={productEditor.mode === 'edit' ? `e-${productEditor.row.id}` : 'nuevo'}
        state={productEditor}
        categories={sortedCategories}
        sections={sections}
        products={products}
        info={info}
        onClose={() => setProductEditor(null)}
        onSaved={(row, created, coste, aviso) => {
          setProducts((prev) => (created ? [...prev, row] : prev.map((p) => (p.id === row.id ? row : p))));
          if (coste !== undefined) setInfo((prev) => ({ ...prev, costes: new Map(prev.costes).set(row.id, coste) }));
          setProductEditor(null);
          setResult(
            aviso
              ? { kind: 'error', text: aviso }
              : { kind: 'success', text: created ? `Producto creado con el código ${row.id}.` : `${row.nombre}: guardado.` }
          );
        }}
      />
      )}
      <SectionEditor
        state={sectionEditor}
        sections={sections}
        onClose={() => setSectionEditor(null)}
        onSaved={(row, created) => {
          setSections((prev) => (created ? [...prev, row] : prev.map((s) => (s.id === row.id ? row : s))));
          setSectionEditor(null);
        }}
      />
      {refrescosAbierto && (
        <RefrescosCopa
          categories={categories}
          sections={sections}
          products={products}
          onClose={() => setRefrescosAbierto(false)}
          onProductos={(cambios) =>
            setProducts((ps) => ps.map((p) => {
              const c = cambios.find((x) => x.id === p.id);
              return c ? { ...p, pide_refresco: c.pide_refresco } : p;
            }))
          }
        />
      )}
      <CategoryEditor
        state={categoryEditor}
        categories={categories}
        onClose={() => setCategoryEditor(null)}
        onSaved={(row, created) => {
          setCategories((prev) => (created ? [...prev, row] : prev.map((c) => (c.id === row.id ? row : c))));
          setCategoryEditor(null);
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------
// Lista de productos de un grupo (categoría o separador)
// ---------------------------------------------------------------------
