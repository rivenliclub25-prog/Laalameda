import { useEffect, useState, type FormEvent } from 'react';
import { FileSignature, Loader2, Pencil, Plus } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, parseEurosToCents } from '@/plataforma/lib/formato';
import { fetchPersonal, guardarPersona } from '@/areas/gestion/gastos/api';
import { NominaForm } from '@/areas/gestion/gastos/admin/NominaForm';
import { FORMAS_PAGO, ZONAS, type FormaPago, type Persona, type ZonaPersonal } from '@/areas/gestion/gastos/types';

const inputClass = 'w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 py-2 text-sm outline-none focus:border-vino';
const sinEuro = (c: number) => formatEuros(c).replace(/\s?€/, '');

interface Edicion {
  id: string | null;
  nombre: string;
  zona: ZonaPersonal;
  forma_pago: FormaPago;
  importe: string;
  activo: boolean;
  notas: string;
}

const mesTexto = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

/**
 * Personal (GASTOS.md §9, G1b): nombre, zona, al mes o por hora, importe. Solo admins; no se borra, se da
 * de baja. Desde aquí se registra cada nómina, con la foto del recibo.
 */
export function PersonalView({ onNomina }: { onNomina: () => void }) {
  const [lista, setLista] = useState<Persona[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [saving, setSaving] = useState(false);
  const [nominaDe, setNominaDe] = useState<Persona | null>(null);

  useEffect(() => {
    fetchPersonal().then(({ data, error: err }) => {
      setLista(data);
      setError(err);
    });
  }, []);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!edicion) return;
    const importe = parseEurosToCents(edicion.importe);
    if (typeof importe !== 'number' || importe <= 0) {
      setError(edicion.forma_pago === 'mes' ? 'Escribe el importe al mes, por ejemplo 1200.' : 'Escribe la tarifa por hora, por ejemplo 9,50.');
      return;
    }
    setSaving(true);
    const { data, error: err } = await guardarPersona({
      id: edicion.id,
      nombre: edicion.nombre,
      zona: edicion.zona,
      forma_pago: edicion.forma_pago,
      importe_centimos: importe,
      activo: edicion.activo,
      notas: edicion.notas.trim() || null,
    });
    setSaving(false);
    setError(err);
    if (data) {
      setLista(data);
      setEdicion(null);
    }
  };

  if (!lista) {
    return error ? <Notice kind="error">{error}</Notice> : <Loader2 size={24} className="animate-spin text-vino" aria-label="Cargando" />;
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-carbon/70">
        Solo lo ven los administradores. Los recibos de nómina llevan datos personales: no salen con miniatura en la lista.
      </p>
      <button
        type="button"
        onClick={() => setEdicion({ id: null, nombre: '', zona: 'barra', forma_pago: 'mes', importe: '', activo: true, notas: '' })}
        className={`btn-outline-vino inline-flex items-center gap-1 px-3 py-2 text-sm ${focusRing}`}
      >
        <Plus size={14} aria-hidden="true" /> Añadir persona
      </button>

      {edicion && (
        <form onSubmit={guardar} className="grid gap-2 rounded-r-sm border border-piedra/60 bg-piedra-suave/40 p-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-carbon/70 sm:col-span-2">
            Nombre
            <input value={edicion.nombre} onChange={(e) => setEdicion({ ...edicion, nombre: e.target.value })} maxLength={120} className={`${inputClass} mt-1`} autoFocus />
          </label>
          <label className="text-xs font-semibold text-carbon/70">
            Zona
            <select value={edicion.zona} onChange={(e) => setEdicion({ ...edicion, zona: e.target.value as ZonaPersonal })} className={`${inputClass} mt-1`}>
              <option value="barra">{ZONAS.barra}</option>
              <option value="cocina">{ZONAS.cocina}</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-carbon/70">
            Forma de pago
            <select value={edicion.forma_pago} onChange={(e) => setEdicion({ ...edicion, forma_pago: e.target.value as FormaPago })} className={`${inputClass} mt-1`}>
              {(Object.keys(FORMAS_PAGO) as FormaPago[]).map((f) => (
                <option key={f} value={f}>
                  {FORMAS_PAGO[f]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-carbon/70">
            {edicion.forma_pago === 'mes' ? 'Importe al mes (€)' : 'Tarifa por hora (€)'}
            <input value={edicion.importe} onChange={(e) => setEdicion({ ...edicion, importe: e.target.value })} inputMode="decimal" placeholder={edicion.forma_pago === 'mes' ? '1200' : '9,50'} className={`${inputClass} mt-1`} />
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={edicion.activo} onChange={(e) => setEdicion({ ...edicion, activo: e.target.checked })} className="h-4 w-4 accent-vino" /> Activo (desmarca para dar de baja)
          </label>
          <label className="text-xs font-semibold text-carbon/70 sm:col-span-2">
            Notas
            <input value={edicion.notas} onChange={(e) => setEdicion({ ...edicion, notas: e.target.value })} maxLength={500} className={`${inputClass} mt-1`} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={saving || !edicion.nombre.trim()} className={`btn-vino px-4 py-2 text-sm disabled:opacity-60 ${focusRing}`}>
              Guardar
            </button>
            <button type="button" onClick={() => setEdicion(null)} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {error && <Notice kind="error">{error}</Notice>}

      {lista.length === 0 ? (
        <p className="text-sm text-carbon/60">Todavía no hay nadie en el personal.</p>
      ) : (
        <ul className="divide-y divide-carbon/10 rounded-r-sm border border-carbon/15 bg-white">
          {lista.map((p) => (
            <li key={p.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm ${p.activo ? '' : 'opacity-60'}`}>
              <span className="min-w-0">
                <span className="font-semibold">{p.nombre}</span>
                <span className="text-carbon/60">
                  {' '}· {ZONAS[p.zona]} · {p.forma_pago === 'mes' ? `${formatEuros(p.importe_centimos)}/mes` : `${formatEuros(p.importe_centimos)}/hora`}
                  {!p.activo ? ' · de baja' : ''}
                </span>
                <span className="block text-xs text-carbon/55">
                  {p.ultima_nomina ? `Última nómina: ${mesTexto(p.ultima_nomina)}` : 'Sin nóminas registradas'}
                </span>
              </span>
              <span className="flex items-center gap-1">
                {p.activo && (
                  <button type="button" onClick={() => setNominaDe(p)} className={`btn-vino inline-flex items-center gap-1 px-3 py-1.5 text-xs ${focusRing}`}>
                    <FileSignature size={14} aria-hidden="true" /> Registrar nómina
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setEdicion({ id: p.id, nombre: p.nombre, zona: p.zona, forma_pago: p.forma_pago, importe: sinEuro(p.importe_centimos), activo: p.activo, notas: p.notas ?? '' })
                  }
                  className={`rounded-r-sm p-2 text-carbon/60 hover:text-vino ${focusRing}`}
                  aria-label={`Editar ${p.nombre}`}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {nominaDe && (
        <NominaForm
          persona={nominaDe}
          onClose={() => setNominaDe(null)}
          onGuardada={() => {
            setNominaDe(null);
            fetchPersonal().then(({ data }) => data && setLista(data));
            onNomina();
          }}
        />
      )}
    </div>
  );
}
