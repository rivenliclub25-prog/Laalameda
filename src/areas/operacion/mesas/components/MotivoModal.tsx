import { useState, type FormEvent } from 'react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';

// TPV, Mesas (ARQUITECTURA.md, A4c; antes dentro de MesasPanel.tsx).

// ---------------------------------------------------------------------
// Ventana de motivo (anular línea, cancelar cuenta)
// ---------------------------------------------------------------------

export function MotivoModal({
  title,
  texto,
  sugerencias,
  confirmLabel,
  disabled,
  onClose,
  onConfirm,
}: {
  title: string;
  texto: string;
  sugerencias: string[];
  confirmLabel: string;
  disabled?: boolean;
  onClose: () => void;
  onConfirm: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!motivo.trim()) return setError('Escribe o elige un motivo.');
    setSaving(true);
    await onConfirm(motivo.trim());
    setSaving(false);
  };

  return (
    <Modal open title={title} onClose={onClose} busy={saving} maxWidth="480px">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <p className="text-sm text-carbon/75">{texto}</p>
        {!disabled && (
          <>
            <div className="flex flex-wrap gap-2">
              {sugerencias.map((s) => (
                <button key={s} type="button" aria-pressed={motivo === s} onClick={() => setMotivo(s)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${focusRing} ${motivo === s ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/75 hover:border-vino'}`}>
                  {s}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="motivo-texto" className="mb-1 block text-xs font-semibold text-carbon/80">Motivo</label>
              <input id="motivo-texto" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} className="w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino sm:text-sm" />
            </div>
            {error && <Notice kind="error">{error}</Notice>}
            <SubmitButton loading={saving} loadingText="Guardando…">{confirmLabel}</SubmitButton>
          </>
        )}
      </form>
    </Modal>
  );
}
