import { useEffect, useState, type FormEvent } from 'react';
import {
  Checkbox,
  Notice,
  SubmitButton,
  TextField,
  focusRing,
} from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { parseEurosToCents } from '@/plataforma/lib/formato';
import {
  centsToInput,
  createProduct,
  updateProduct,
  guardarReceta,
  type CategoryRow,
  type ProductRow,
  type SectionRow,
} from '@/nucleo/catalogo';
import { RecetaEditor, useReceta } from '@/areas/gestion/rentabilidad';
import { type InfoCostes, byOrder, type ProductEditorState, selectClass } from '@/areas/gestion/carta/components/comun';
import { MargenBajoPrecio } from '@/areas/gestion/carta/components/Margen';

// Pestaña Carta (ARQUITECTURA.md, A4a; antes dentro de admin/CartaSection.tsx).

export function ProductEditor({
  state,
  categories,
  sections,
  products,
  info,
  onClose,
  onSaved,
}: {
  state: ProductEditorState | null;
  categories: CategoryRow[];
  sections: SectionRow[];
  products: ProductRow[];
  info: InfoCostes;
  onClose: () => void;
  /** coste: el de su receta (undefined = no se ha tocado) · aviso: si el producto se guardó pero la receta no. */
  onSaved: (row: ProductRow, created: boolean, coste?: number | null, aviso?: string) => void;
}) {
  const receta = useReceta(state && state.mode === 'edit' ? state.row.id : null);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [precio, setPrecio] = useState('');
  const [categoria, setCategoria] = useState('');
  const [seccion, setSeccion] = useState('');
  const [recomendado, setRecomendado] = useState(false);
  const [activo, setActivo] = useState(true);
  const [disponible, setDisponible] = useState(true);
  const [pideRefresco, setPideRefresco] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state) return;
    const row = state.mode === 'edit' ? state.row : null;
    setNombre(row?.nombre ?? '');
    setDescripcion(row?.descripcion ?? '');
    setPrecio(centsToInput(row?.precio_centimos ?? null));
    setCategoria(row?.categoria_id ?? (state.mode === 'create' ? state.categoria_id : ''));
    setSeccion((row ? row.seccion_id : state.mode === 'create' ? state.seccion_id : null) ?? '');
    setRecomendado(row?.recomendado ?? false);
    setActivo(row?.activo ?? true);
    setDisponible(row?.disponible ?? true);
    setPideRefresco(row?.pide_refresco ?? false);
    setError(null);
  }, [state]);

  if (!state) return null;
  const catSections = sections.filter((s) => s.categoria_id === categoria).sort(byOrder);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = parseEurosToCents(precio);
    if (!nombre.trim()) return setError('Escribe el nombre del producto.');
    if (cents === undefined) return setError('Escribe el precio como 2,50, o déjalo vacío si no tiene precio.');
    const seccionId = catSections.some((s) => s.id === seccion) ? seccion : null;
    // La receta se valida antes de guardar nada.
    const guardarRecetaAhora = receta.cambiada;
    const r = receta.paraGuardar();
    if (guardarRecetaAhora && 'error' in r) return setError(r.error);
    const data = {
      nombre: nombre.trim(),
      descripcion: descripcion.trim() || null,
      precio_centimos: cents,
      categoria_id: categoria,
      seccion_id: seccionId,
      recomendado,
      activo,
      disponible,
      pide_refresco: pideRefresco,
    };
    setSaving(true);
    setError(null);
    if (state.mode === 'create') {
      const group = products.filter((p) => p.categoria_id === categoria && (p.seccion_id ?? null) === seccionId);
      const orden = Math.max(0, ...group.map((p) => p.orden)) + 10;
      const res = await createProduct({ ...data, orden });
      if (!res.row) {
        setSaving(false);
        return setError(res.error);
      }
      await terminar(res.row, true);
    } else {
      const res = await updateProduct(state.row.id, data);
      if (!res.row) {
        setSaving(false);
        return setError(res.error);
      }
      await terminar(res.row, false);
    }

    /** Guarda la receta (si se ha tocado) del producto ya guardado. */
    async function terminar(row: ProductRow, creado: boolean) {
      if (guardarRecetaAhora && 'lineas' in r) {
        const g = await guardarReceta(row.id, r.lineas);
        setSaving(false);
        if (g.error) return onSaved(row, creado, undefined, `${row.nombre}: producto guardado, pero la receta no (${g.error}). Ábrelo y vuelve a guardarla.`);
        return onSaved(row, creado, receta.coste);
      }
      setSaving(false);
      onSaved(row, creado, receta.insumos ? receta.coste : undefined);
    }
  };

  return (
    <Modal
      open
      title={state.mode === 'create' ? 'Nuevo producto' : `Editar #${state.row.id} · ${state.row.nombre}`}
      onClose={onClose}
      busy={saving}
      maxWidth="680px"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <TextField label="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        <TextField label="Descripción (opcional)" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} hint="Por ejemplo: «Estrella, 25cl»." />
        <TextField label="Precio (€)" value={precio} onChange={(e) => setPrecio(e.target.value)} inputMode="decimal" placeholder="2,50" hint="Vacío = sin precio en la carta." />
        {receta.insumos !== null && <MargenBajoPrecio precio={parseEurosToCents(precio) ?? null} coste={receta.coste} ajustes={info.ajustes} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prod-categoria" className="mb-1 block text-xs font-semibold text-carbon/80">Categoría</label>
            <select id="prod-categoria" value={categoria} onChange={(e) => { setCategoria(e.target.value); setSeccion(''); }} className={selectClass}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.nombre}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="prod-seccion" className="mb-1 block text-xs font-semibold text-carbon/80">Separador</label>
            <select id="prod-seccion" value={seccion} onChange={(e) => setSeccion(e.target.value)} className={selectClass} disabled={catSections.length === 0}>
              <option value="">Sin separador</option>
              {catSections.map((s) => (
                <option key={s.id} value={s.id}>{s.nombre}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="space-y-2">
          <Checkbox checked={activo} onChange={setActivo}>Sale en la carta</Checkbox>
          <Checkbox checked={disponible} onChange={setDisponible}>Disponible hoy (si no, aparece como «Agotado»)</Checkbox>
          <Checkbox checked={recomendado} onChange={setRecomendado}>Recomendado (★ en la carta)</Checkbox>
          <Checkbox checked={pideRefresco} onChange={setPideRefresco}>
            Se sirve con refresco a elegir (copa): en el TPV se elige «Sola», «Coca-Cola», «Tónica»… y resta también ese refresco
          </Checkbox>
        </div>
        {state.mode === 'create' && (
          <p className="text-xs text-carbon/60">El código del producto se asigna solo: el siguiente número libre.</p>
        )}
        <fieldset className="rounded-r-md border border-piedra/50 bg-piedra-suave/30 p-3 sm:p-4">
          <legend className="px-1 font-display text-lg font-semibold text-vino">Receta y ganancia</legend>
          <p className="mb-3 text-xs text-carbon/60">Ingredientes y cantidades de una unidad. El % de ganancia es sobre el precio de venta.</p>
          <RecetaEditor receta={receta} precioCentimos={parseEurosToCents(precio) ?? null} ajustes={info.ajustes} disabled={saving} />
        </fieldset>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={`btn-outline-vino flex-1 py-3 ${focusRing}`}>Cancelar</button>
          <div className="flex-1">
            <SubmitButton loading={saving} loadingText="Guardando…">{state.mode === 'create' ? 'Crear producto' : 'Guardar'}</SubmitButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}
