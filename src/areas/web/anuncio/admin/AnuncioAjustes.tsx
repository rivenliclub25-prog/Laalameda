import { useEffect, useState, type FormEvent } from 'react';
import { Coffee, Loader2, Save } from 'lucide-react';
import { Notice, Switch, TextField, focusRing } from '@/plataforma/ui/FormControls';
import { TextoAnuncio } from '@/areas/web/anuncio/AnnouncementBar';
import { enlaceValido, fetchAnuncio, updateAnuncio, type Anuncio } from '@/areas/web/anuncio/anuncio';

/** Panel → Promos: la barra de anuncio de arriba del todo de la web. */
export function AnuncioAjustes() {
  const [guardado, setGuardado] = useState<Anuncio | null>(null);
  const [activo, setActivo] = useState(false);
  const [texto, setTexto] = useState('');
  const [textoMovil, setTextoMovil] = useState('');
  const [enlaceTexto, setEnlaceTexto] = useState('');
  const [enlace, setEnlace] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const cargar = (a: Anuncio) => {
    setGuardado(a);
    setActivo(a.activo);
    setTexto(a.texto);
    setTextoMovil(a.texto_movil ?? '');
    setEnlaceTexto(a.enlace_texto);
    setEnlace(a.enlace);
  };

  useEffect(() => {
    fetchAnuncio().then(({ anuncio, error }) => {
      setLoading(false);
      if (error || !anuncio) {
        setResult({ kind: 'error', text: error ?? 'No se ha encontrado el anuncio. Falta aplicar la migración 20261128150000_anuncio.sql.' });
        return;
      }
      cargar(anuncio);
    });
  }, []);

  const dirty =
    guardado !== null &&
    (activo !== guardado.activo ||
      texto !== guardado.texto ||
      textoMovil !== (guardado.texto_movil ?? '') ||
      enlaceTexto !== guardado.enlace_texto ||
      enlace !== guardado.enlace);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const t = texto.trim();
    const tm = textoMovil.trim();
    const et = enlaceTexto.trim();
    const en = enlace.trim();
    if (!t || t.length > 140) return setResult({ kind: 'error', text: 'El texto debe tener entre 1 y 140 caracteres.' });
    if (tm.length > 70) return setResult({ kind: 'error', text: 'El texto del móvil puede tener como mucho 70 caracteres.' });
    if (!et || et.length > 30) return setResult({ kind: 'error', text: 'El texto del enlace debe tener entre 1 y 30 caracteres.' });
    if (!enlaceValido(en)) return setResult({ kind: 'error', text: 'El enlace debe ser una sección de la web (#promos, #promo-…) o empezar por https://' });

    setSaving(true);
    setResult(null);
    const { anuncio, error } = await updateAnuncio({ activo, texto: t, texto_movil: tm || null, enlace_texto: et, enlace: en });
    setSaving(false);
    if (anuncio) {
      cargar(anuncio);
      setResult({
        kind: 'success',
        text: anuncio.activo
          ? 'Guardado. La barra ya sale en la web (también a quien la había cerrado, porque ha cambiado).'
          : 'Guardado. La barra está apagada y no sale en la web.',
      });
    } else {
      setResult({ kind: 'error', text: error ?? 'No se ha podido guardar el anuncio.' });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="mb-6 rounded-r-lg border border-piedra/50 bg-piedra-suave/50 p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-vino">Barra de anuncio</h2>
          <p className="mt-1 text-sm text-carbon/70">
            La franja de arriba del todo de la web. Lo que escribas entre *asteriscos* se resalta. Si un cliente la cierra, no le
            vuelve a salir hasta que la cambies.
          </p>
        </div>
        {!loading && guardado && (
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold text-carbon/80">{activo ? 'Se muestra' : 'Apagada'}</span>
            <Switch checked={activo} onChange={setActivo} label="Mostrar la barra de anuncio en la web" />
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-4 text-sm text-carbon/60" role="status">
          Cargando anuncio…
        </div>
      ) : (
        guardado && (
          <>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <TextField
                label="Texto (escritorio)"
                value={texto}
                maxLength={140}
                onChange={(e) => setTexto(e.target.value)}
                hint={`${texto.length}/140`}
                className="sm:col-span-2"
              />
              <TextField
                label="Texto corto (móvil, opcional)"
                value={textoMovil}
                maxLength={70}
                onChange={(e) => setTextoMovil(e.target.value)}
                hint={`${textoMovil.length}/70 · vacío = el de escritorio`}
              />
              <div className="grid grid-cols-[2fr_3fr] gap-3">
                <TextField label="Texto del enlace" value={enlaceTexto} maxLength={30} onChange={(e) => setEnlaceTexto(e.target.value)} />
                <TextField label="Enlace" value={enlace} onChange={(e) => setEnlace(e.target.value)} hint="#promos, #promo-<id> o https://…" />
              </div>
            </div>

            <div className="mt-4">
              <p className="mb-1 text-xs font-semibold text-carbon/80">Vista previa</p>
              <div className="overflow-hidden rounded-r-md border border-piedra/45 bg-vino px-4 py-2.5 text-sm text-marfil" aria-hidden="true">
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
                  <Coffee size={18} className="shrink-0 text-piedra" />
                  <span className="font-medium">
                    <TextoAnuncio texto={texto || ' '} />
                  </span>
                  <span className="font-bold text-piedra-suave underline decoration-piedra underline-offset-4">{enlaceTexto} →</span>
                </div>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={!dirty || saving}
                className={`btn-vino min-h-11 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:bg-vino ${focusRing}`}
              >
                {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
                Guardar
              </button>
            </div>
          </>
        )
      )}
      {result && (
        <div className="mt-4">
          <Notice kind={result.kind}>{result.text}</Notice>
        </div>
      )}
    </form>
  );
}
