import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Save } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { fetchAppSettings, hhmm, updateAppSettings, type AppSettings } from '@/nucleo/catalogo';
import { inputClass } from '@/areas/gestion/carta/components/promosComun';

// Pestaña Promos (ARQUITECTURA.md, A4b; antes dentro de admin/PromosSection.tsx).

export function AjustesJornada() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [horaCierre, setHoraCierre] = useState('');
  const [margen, setMargen] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    fetchAppSettings().then(({ settings: s, error }) => {
      setLoading(false);
      if (error || !s) {
        setResult({ kind: 'error', text: error ?? 'No se han encontrado los ajustes. Ejecuta supabase/tickets.sql.' });
        return;
      }
      setSettings(s);
      setHoraCierre(hhmm(s.hora_cierre));
      setMargen(String(s.margen_cortesia_min));
    });
  }, []);

  const dirty = settings !== null && (horaCierre !== hhmm(settings.hora_cierre) || margen !== String(settings.margen_cortesia_min));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const minutos = Number(margen);
    if (!horaCierre || !Number.isInteger(minutos) || minutos < 0 || minutos > 240) {
      setResult({ kind: 'error', text: 'Indica una hora de cierre y un margen entre 0 y 240 minutos.' });
      return;
    }
    setSaving(true);
    setResult(null);
    const { settings: saved, error } = await updateAppSettings({ hora_cierre: horaCierre, margen_cortesia_min: minutos });
    setSaving(false);
    if (saved) {
      setSettings(saved);
      setHoraCierre(hhmm(saved.hora_cierre));
      setMargen(String(saved.margen_cortesia_min));
      setResult({ kind: 'success', text: 'Ajustes guardados. Se aplican a los tickets nuevos.' });
    } else {
      setResult({ kind: 'error', text: error ?? 'No se han podido guardar los ajustes.' });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="rounded-r-lg border border-piedra/50 bg-piedra-suave/50 p-4 shadow-sm sm:p-6">
      <h2 className="font-display text-2xl font-semibold text-vino">Ajustes de la jornada</h2>
      <p className="mt-1 text-sm text-carbon/70">
        Los tickets caducan, como muy tarde, al cierre más el margen de cortesía. Si el cierre es de madrugada, lo que pase
        después de medianoche cuenta para la jornada anterior.
      </p>
      {loading ? (
        <div className="py-4 text-sm text-carbon/60" role="status">
          Cargando ajustes…
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label htmlFor="hora-cierre" className="mb-1 block text-xs font-semibold text-carbon/80">
              Hora de cierre
            </label>
            <input
              id="hora-cierre"
              type="time"
              value={horaCierre}
              onChange={(e) => setHoraCierre(e.target.value)}
              disabled={!settings}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="margen" className="mb-1 block text-xs font-semibold text-carbon/80">
              Margen de cortesía (minutos)
            </label>
            <input
              id="margen"
              type="number"
              min={0}
              max={240}
              inputMode="numeric"
              value={margen}
              onChange={(e) => setMargen(e.target.value)}
              disabled={!settings}
              className={inputClass}
            />
          </div>
          <button
            type="submit"
            disabled={!dirty || saving}
            className={`btn-vino min-h-11 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:bg-vino ${focusRing}`}
          >
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
            Guardar
          </button>
        </div>
      )}
      {result && (
        <div className="mt-4">
          <Notice kind={result.kind}>{result.text}</Notice>
        </div>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------
// Franjas de promos (promo_segments)
// ---------------------------------------------------------------------
