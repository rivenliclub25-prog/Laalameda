import { useEffect, useState, type FormEvent } from 'react';
import { Notice, SubmitButton, TextField } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { createPromo, makeId, type PromotionRow } from '@/nucleo/catalogo';

// Pestaña Promos (ARQUITECTURA.md, A4b; antes dentro de admin/PromosSection.tsx).

export function NuevaPromo({
  open,
  existingIds,
  onClose,
  onCreated,
}: {
  open: boolean;
  existingIds: string[];
  onClose: () => void;
  onCreated: (row: PromotionRow) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setNombre('');
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return setError('Escribe el nombre de la promo.');
    setSaving(true);
    setError(null);
    const res = await createPromo(makeId(nombre, existingIds), nombre.trim());
    setSaving(false);
    if (res.row) onCreated(res.row);
    else setError(res.error);
  };

  return (
    <Modal open title="Nueva promo" onClose={onClose} busy={saving} maxWidth="460px">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <p className="text-sm text-carbon/70">
          Se crea <strong>sin publicar y apagada</strong>. Después rellenas precio, contenidos y horario, y la publicas cuando
          esté lista.
        </p>
        <TextField label="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Tardeo de tercios" required />
        {error && <Notice kind="error">{error}</Notice>}
        <SubmitButton loading={saving} loadingText="Creando…">Crear y editar</SubmitButton>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------
// Editor de una promo: lo que se ve en la web + horario y límites de los tickets
// ---------------------------------------------------------------------
