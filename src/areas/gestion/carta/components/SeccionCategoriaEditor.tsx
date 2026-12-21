import { useEffect, useState, type FormEvent } from 'react';
import { Notice, SubmitButton, TextField } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import {
  createCategory,
  createSection,
  makeId,
  updateCategory,
  updateSection,
  type CategoryRow,
  type SectionRow,
} from '@/nucleo/catalogo';
import { type SectionEditorState, type CategoryEditorState } from '@/areas/gestion/carta/components/comun';

// Pestaña Carta (ARQUITECTURA.md, A4a; antes dentro de admin/CartaSection.tsx).

export function SectionEditor({
  state,
  sections,
  onClose,
  onSaved,
}: {
  state: SectionEditorState | null;
  sections: SectionRow[];
  onClose: () => void;
  onSaved: (row: SectionRow, created: boolean) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [subtitulo, setSubtitulo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state) return;
    setNombre(state.mode === 'edit' ? state.row.nombre : '');
    setSubtitulo(state.mode === 'edit' ? (state.row.subtitulo ?? '') : '');
    setError(null);
  }, [state]);

  if (!state) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return setError('Escribe el nombre del separador.');
    setSaving(true);
    setError(null);
    if (state.mode === 'create') {
      const siblings = sections.filter((s) => s.categoria_id === state.categoria_id);
      const res = await createSection({
        id: makeId(nombre, sections.map((s) => s.id), `${state.categoria_id}-`),
        categoria_id: state.categoria_id,
        nombre: nombre.trim(),
        subtitulo: subtitulo.trim() || null,
        orden: Math.max(0, ...siblings.map((s) => s.orden)) + 10,
        visible: true,
      });
      setSaving(false);
      if (res.row) onSaved(res.row, true);
      else setError(res.error);
    } else {
      const res = await updateSection(state.row.id, { nombre: nombre.trim(), subtitulo: subtitulo.trim() || null });
      setSaving(false);
      if (res.row) onSaved(res.row, false);
      else setError(res.error);
    }
  };

  return (
    <Modal open title={state.mode === 'create' ? 'Nuevo separador' : `Editar separador`} onClose={onClose} busy={saving} maxWidth="460px">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <p className="text-sm text-carbon/70">Un separador agrupa productos dentro de una categoría (por ejemplo, «Ginebras» en Copas).</p>
        <TextField label="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        <TextField label="Subtítulo (opcional)" value={subtitulo} onChange={(e) => setSubtitulo(e.target.value)} placeholder="solas o con tónica/refresco" />
        {error && <Notice kind="error">{error}</Notice>}
        <SubmitButton loading={saving} loadingText="Guardando…">{state.mode === 'create' ? 'Crear separador' : 'Guardar'}</SubmitButton>
      </form>
    </Modal>
  );
}

export function CategoryEditor({
  state,
  categories,
  onClose,
  onSaved,
}: {
  state: CategoryEditorState | null;
  categories: CategoryRow[];
  onClose: () => void;
  onSaved: (row: CategoryRow, created: boolean) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state) return;
    setNombre(state.mode === 'edit' ? state.row.nombre : '');
    setError(null);
  }, [state]);

  if (!state) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return setError('Escribe el nombre de la categoría.');
    setSaving(true);
    setError(null);
    const res =
      state.mode === 'create'
        ? await createCategory({
            id: makeId(nombre, categories.map((c) => c.id)),
            nombre: nombre.trim(),
            orden: Math.max(0, ...categories.map((c) => c.orden)) + 10,
            visible: true,
          })
        : await updateCategory(state.row.id, { nombre: nombre.trim() });
    setSaving(false);
    if (res.row) onSaved(res.row, state.mode === 'create');
    else setError(res.error);
  };

  return (
    <Modal open title={state.mode === 'create' ? 'Nueva categoría' : 'Renombrar categoría'} onClose={onClose} busy={saving} maxWidth="460px">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <p className="text-sm text-carbon/70">Las categorías son las pestañas de la carta (Cafetería, Cervezas…).</p>
        <TextField label="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        {error && <Notice kind="error">{error}</Notice>}
        <SubmitButton loading={saving} loadingText="Guardando…">{state.mode === 'create' ? 'Crear categoría' : 'Guardar'}</SubmitButton>
      </form>
    </Modal>
  );
}
