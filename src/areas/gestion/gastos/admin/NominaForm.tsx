import { useRef, useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Modal } from '@/plataforma/ui/Modal';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, isoDate, parseEurosToCents } from '@/plataforma/lib/formato';
import { nuevoIdGasto, registrarNomina, subirArchivos } from '@/areas/gestion/gastos/api';
import { SelectorArchivos, type Adjunto } from '@/areas/gestion/gastos/components/SelectorArchivos';
import { METODOS_FORMULARIO, METODOS_PAGO, ZONAS, importePropuesto, type MetodoPago, type Persona } from '@/areas/gestion/gastos/types';

const inputClass = 'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino sm:text-sm';
const sinEuro = (c: number) => formatEuros(c).replace(/\s?€/, '');

/** El mes anterior (lo normal: la nómina del mes que acaba de terminar), como AAAA-MM. */
function mesAnterior(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** «42», «42,5» o «42,25» → número; vacío o mal escrito → null (máximo dos decimales, como la base de datos). */
function leerHoras(v: string): number | null {
  const limpio = v.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(limpio)) return null;
  const n = Number(limpio);
  return n > 0 && n <= 744 ? n : null;
}

/**
 * Registrar una nómina (GASTOS.md §9): la persona y el mes; al mes se propone su importe, por hora se
 * calcula horas × tarifa. Se puede ajustar con nota. La foto del recibo es obligatoria y no se muestra en
 * miniatura (datos personales).
 */
export function NominaForm({ persona, onClose, onGuardada }: { persona: Persona; onClose: () => void; onGuardada: () => void }) {
  const [gastoId, setGastoId] = useState(nuevoIdGasto);
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [mes, setMes] = useState(mesAnterior);
  const [horas, setHoras] = useState('');
  const [importe, setImporte] = useState(persona.forma_pago === 'mes' ? sinEuro(persona.importe_centimos) : '');
  const [importeTocado, setImporteTocado] = useState(false);
  const [fecha, setFecha] = useState(() => isoDate(new Date()));
  const [metodo, setMetodo] = useState<MetodoPago>('transferencia');
  const [notas, setNotas] = useState('');
  const [saving, setSaving] = useState(false);
  const [paso, setPaso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repetida, setRepetida] = useState(false);
  const [hecha, setHecha] = useState<number | null>(null);
  const subidas = useRef<string[] | null>(null);

  const porHora = persona.forma_pago === 'hora';
  const h = leerHoras(horas);
  const propuesto = importePropuesto(persona, h);
  const cents = parseEurosToCents(importe);
  const ajustado = typeof cents === 'number' && propuesto !== null && cents !== propuesto;

  const cambiarHoras = (v: string) => {
    setHoras(v);
    // Mientras no se toque el importe, sigue al cálculo.
    const nuevo = importePropuesto(persona, leerHoras(v));
    if (!importeTocado) setImporte(nuevo === null ? '' : sinEuro(nuevo));
  };

  const cambiarAdjuntos = (nuevos: Adjunto[]) => {
    setAdjuntos(nuevos);
    subidas.current = null;
    setGastoId(nuevoIdGasto());
  };

  const guardar = async (confirmar: boolean) => {
    if (adjuntos.length === 0) return setError('Haz la foto del recibo (es obligatoria).');
    if (!mes) return setError('Elige el mes trabajado.');
    if (porHora && h === null) return setError('Escribe las horas trabajadas (por ejemplo 42 o 42,5).');
    if (typeof cents !== 'number' || cents <= 0) return setError('Escribe el importe.');
    if (ajustado && !notas.trim()) return setError('El importe no coincide con el calculado: explica el ajuste en la nota.');

    setSaving(true);
    setError(null);
    setRepetida(false);
    let rutas = subidas.current;
    if (!rutas) {
      setPaso('Subiendo el recibo…');
      const r = await subirArchivos(gastoId, adjuntos, new Date());
      if (!r.rutas) {
        setSaving(false);
        setPaso(null);
        return setError(r.error);
      }
      rutas = r.rutas;
      subidas.current = rutas;
    }
    setPaso('Guardando…');
    const { data, error: err, codigo } = await registrarNomina(
      gastoId,
      {
        personal_id: persona.id,
        mes,
        horas: porHora ? h : null,
        importe_centimos: cents,
        fecha,
        metodo_pago: metodo,
        notas: notas.trim() || null,
        confirmar_repetido: confirmar,
      },
      rutas
    );
    setSaving(false);
    setPaso(null);
    if (!data) {
      if (codigo === 'NOMINA_REPETIDA') setRepetida(true);
      return setError(err);
    }
    setHecha(data.total_centimos);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    guardar(false);
  };

  return (
    <Modal open title={`Nómina de ${persona.nombre}`} onClose={hecha !== null ? onGuardada : onClose} busy={saving} maxWidth="560px">
      {hecha !== null ? (
        <div className="space-y-4">
          <Notice kind="success">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 size={18} aria-hidden="true" /> Nómina guardada: {formatEuros(hecha)}
            </span>
          </Notice>
          <button type="button" onClick={onGuardada} className={`btn-vino w-full ${focusRing}`}>
            Hecho
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <p className="text-sm text-carbon/70">
            {ZONAS[persona.zona]} · {porHora ? `${formatEuros(persona.importe_centimos)} por hora` : `${formatEuros(persona.importe_centimos)} al mes`}
          </p>

          <div>
            <p className="mb-2 text-sm font-semibold text-carbon/85">
              Foto del recibo <span className="font-normal text-carbon/55">(obligatoria)</span>
            </p>
            <SelectorArchivos adjuntos={adjuntos} onChange={cambiarAdjuntos} onError={setError} onPreparando={setPreparando} disabled={saving} sinVistaPrevia />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-carbon/80">
              Mes trabajado
              <input type="month" value={mes} max={isoDate(new Date()).slice(0, 7)} onChange={(e) => setMes(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            {porHora && (
              <label className="text-xs font-semibold text-carbon/80">
                Horas trabajadas
                <input value={horas} onChange={(e) => cambiarHoras(e.target.value)} inputMode="decimal" placeholder="42" className={`${inputClass} mt-1`} />
              </label>
            )}
          </div>

          <div>
            <label htmlFor="nomina-importe" className="mb-1 block text-xs font-semibold text-carbon/80">
              Importe de la nómina
            </label>
            <div className="flex items-center overflow-hidden rounded-r-sm border border-carbon/25 bg-white focus-within:border-vino">
              <input
                id="nomina-importe"
                value={importe}
                onChange={(e) => {
                  setImporte(e.target.value);
                  setImporteTocado(true);
                }}
                inputMode="decimal"
                placeholder="0,00"
                className="min-w-0 flex-1 px-3 py-2.5 text-lg font-semibold tabular-nums outline-none"
              />
              <span className="px-3 text-carbon/60" aria-hidden="true">€</span>
            </div>
            {propuesto !== null && (
              <p className={`mt-1 text-xs ${ajustado ? 'font-semibold text-[#7a4e00]' : 'text-carbon/60'}`}>
                {porHora && h !== null ? `${String(h).replace('.', ',')} h × ${formatEuros(persona.importe_centimos)} = ` : 'Propuesto: '}
                {formatEuros(propuesto)}
                {ajustado ? ' · ajustado: explica el motivo en la nota' : ''}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-carbon/80">
              Fecha del pago
              <input type="date" value={fecha} max={isoDate(new Date())} onChange={(e) => setFecha(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs font-semibold text-carbon/80">
              Cómo se pagó
              <select value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoPago)} className={`${inputClass} mt-1`}>
                {METODOS_FORMULARIO.map((m) => (
                  <option key={m} value={m}>
                    {METODOS_PAGO[m]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-semibold text-carbon/80">
            Nota {ajustado ? '(obligatoria: extras, días sin trabajar…)' : '(opcional)'}
            <textarea value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500} rows={2} className={`${inputClass} mt-1`} />
          </label>

          {error && <Notice kind="error">{error}</Notice>}
          {repetida && (
            <button type="button" onClick={() => guardar(true)} disabled={saving} className={`btn-outline-vino w-full ${focusRing}`}>
              Es otra (anticipo, resto…): guardar igualmente
            </button>
          )}
          <SubmitButton loading={saving} loadingText={paso ?? 'Guardando…'} disabled={preparando}>
            Guardar nómina{typeof cents === 'number' && cents > 0 ? ` · ${formatEuros(cents)}` : ''}
          </SubmitButton>
        </form>
      )}
    </Modal>
  );
}
