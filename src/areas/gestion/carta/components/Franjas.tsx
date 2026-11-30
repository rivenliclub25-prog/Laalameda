import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react';
import {
  Notice,
  SubmitButton,
  Switch,
  TextField,
  focusRing,
} from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import {
  createSegment,
  makeId,
  reorder,
  saveOrder,
  updateSegment,
  type SegmentRow,
} from '@/nucleo/catalogo';
import { iconButton } from '@/areas/gestion/carta/components/promosComun';

// Pestaña Promos (ARQUITECTURA.md, A4b; antes dentro de admin/PromosSection.tsx).

export function FranjasManager({
  segments,
  onChange,
}: {
  segments: SegmentRow[];
  onChange: (segments: SegmentRow[]) => void;
}) {
  const [editing, setEditing] = useState<SegmentRow | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sorted = [...segments].sort((a, b) => a.orden - b.orden || a.id.localeCompare(b.id));

  const patch = async (row: SegmentRow, changes: Partial<SegmentRow>) => {
    setError(null);
    onChange(segments.map((s) => (s.id === row.id ? { ...s, ...changes } : s)));
    const res = await updateSegment(row.id, changes);
    if (!res.row) {
      onChange(segments);
      setError(`${row.nombre}: ${res.error}`);
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    const changes = reorder(sorted, index, direction, (s) => s.id);
    if (changes.length === 0) return;
    onChange(segments.map((s) => ({ ...s, orden: changes.find((c) => c.key === s.id)?.orden ?? s.orden })));
    const err = await saveOrder('promo_segments', changes);
    if (err) setError(err);
  };

  return (
    <section aria-labelledby="franjas-title" className="mt-8 rounded-r-lg border border-piedra/50 bg-white/80 p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="franjas-title" className="font-display text-2xl font-semibold text-vino">Franjas</h2>
          <p className="mt-1 text-sm text-carbon/70">Las pestañas de Promociones en la web (Mañanas, Noche…). Las ocultas no se ven.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={`btn-outline-vino ${focusRing}`}>
          <Plus size={16} aria-hidden="true" /> Franja
        </button>
      </div>
      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      <ul className="mt-4 divide-y divide-carbon/10">
        {sorted.map((seg, i) => (
          <li key={seg.id} className={`flex flex-wrap items-center justify-between gap-3 py-2.5 ${seg.visible ? '' : 'opacity-60'}`}>
            <div className="min-w-0">
              <span className="font-semibold text-carbon">{seg.nombre}</span>
              {!seg.visible && <span className="pend-badge ml-2">OCULTA</span>}
              {seg.publico && <span className="block text-xs text-carbon/60">{seg.publico}</span>}
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={seg.visible} onChange={(v) => patch(seg, { visible: v })} label={`Franja ${seg.nombre} visible`} />
              <button type="button" className={iconButton} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Subir ${seg.nombre}`}>
                <ArrowUp size={16} />
              </button>
              <button type="button" className={iconButton} disabled={i === sorted.length - 1} onClick={() => move(i, 1)} aria-label={`Bajar ${seg.nombre}`}>
                <ArrowDown size={16} />
              </button>
              <button type="button" className={iconButton} onClick={() => setEditing(seg)} aria-label={`Editar ${seg.nombre}`}>
                <Pencil size={15} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <FranjaEditor
        state={editing}
        segments={segments}
        onClose={() => setEditing(null)}
        onSaved={(row, created) => {
          onChange(created ? [...segments, row] : segments.map((s) => (s.id === row.id ? row : s)));
          setEditing(null);
        }}
      />
    </section>
  );
}

function FranjaEditor({
  state,
  segments,
  onClose,
  onSaved,
}: {
  state: SegmentRow | 'new' | null;
  segments: SegmentRow[];
  onClose: () => void;
  onSaved: (row: SegmentRow, created: boolean) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [publico, setPublico] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!state) return;
    setNombre(state === 'new' ? '' : state.nombre);
    setPublico(state === 'new' ? '' : (state.publico ?? ''));
    setError(null);
  }, [state]);

  if (!state) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return setError('Escribe el nombre de la franja.');
    setSaving(true);
    setError(null);
    const res =
      state === 'new'
        ? await createSegment({
            id: makeId(nombre.replace(/\p{Extended_Pictographic}/gu, ''), segments.map((s) => s.id)),
            nombre: nombre.trim(),
            publico: publico.trim() || null,
            orden: Math.max(0, ...segments.map((s) => s.orden)) + 10,
            visible: true,
          })
        : await updateSegment(state.id, { nombre: nombre.trim(), publico: publico.trim() || null });
    setSaving(false);
    if (res.row) onSaved(res.row, state === 'new');
    else setError(res.error);
  };

  return (
    <Modal open title={state === 'new' ? 'Nueva franja' : 'Editar franja'} onClose={onClose} busy={saving} maxWidth="460px">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <TextField label="Nombre (puede llevar emoji)" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="🌙 Noche" required />
        <TextField label="Para quién (texto bajo las pestañas)" value={publico} onChange={(e) => setPublico(e.target.value)} placeholder="Grupos" />
        {error && <Notice kind="error">{error}</Notice>}
        <SubmitButton loading={saving} loadingText="Guardando…">{state === 'new' ? 'Crear franja' : 'Guardar'}</SubmitButton>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// Nueva promo (nace sin publicar y apagada)
// ---------------------------------------------------------------------
