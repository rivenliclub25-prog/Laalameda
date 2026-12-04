import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarPlus, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { addDays, formatEuros, isoDate } from '@/plataforma/lib/formato';
import type { AdminUser } from '@/areas/club/socios';
import {
  altaMembresia,
  cancelarMembresia,
  fechaCorta,
  fetchMembresiasAdmin,
  fetchPlanesAdmin,
  type MembresiaAdmin,
  type PlanAdmin,
} from '@/areas/club/membresias/membresias';

const AVISO_DIAS = 5;
const campo = 'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino sm:text-sm';

/**
 * Panel → Membresías: quién la tiene, hasta cuándo, el pago y los cafés tomados. Alta manual (excepciones:
 * lo normal es cobrarla en el TPV, que la crea sola) y cancelación, siempre con motivo.
 */
export function MembresiasSection({ users }: { users: AdminUser[] }) {
  const [filas, setFilas] = useState<MembresiaAdmin[]>([]);
  const [planes, setPlanes] = useState<PlanAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [alta, setAlta] = useState(false);
  const [cancelando, setCancelando] = useState<MembresiaAdmin | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [m, p] = await Promise.all([fetchMembresiasAdmin(), fetchPlanesAdmin()]);
    setFilas(m.data ?? []);
    setPlanes(p.data ?? []);
    setError(m.error ?? p.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const hoy = isoDate(new Date());
  const { activas, futuras, pasadas } = useMemo(() => {
    const activas = filas.filter((f) => f.estado === 'activa' && f.inicio <= hoy && f.fin >= hoy).sort((a, b) => a.fin.localeCompare(b.fin));
    const futuras = filas.filter((f) => f.estado === 'activa' && f.inicio > hoy).sort((a, b) => a.inicio.localeCompare(b.inicio));
    const pasadas = filas.filter((f) => f.estado === 'cancelada' || f.fin < hoy);
    return { activas, futuras, pasadas };
  }, [filas, hoy]);
  const renovadas = new Set(futuras.map((f) => f.socio_id));

  return (
    <section aria-labelledby="membresias-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="membresias-title" className="font-display text-2xl font-semibold text-vino">Membresías</h2>
          <p className="text-sm text-carbon/65">
            Se crean solas al cobrar la membresía en el TPV con el socio asignado. El alta manual es para excepciones.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} disabled={loading} className={`btn-outline-vino ${focusRing}`}>
            <RefreshCw size={16} aria-hidden="true" /> Actualizar
          </button>
          <button type="button" onClick={() => setAlta(true)} className={`btn-vino ${focusRing}`}>
            <CalendarPlus size={16} aria-hidden="true" /> Alta manual
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-10" role="status">
          <Loader2 size={26} className="animate-spin text-vino" aria-hidden="true" />
          <span className="sr-only">Cargando membresías…</span>
        </div>
      ) : (
        <>
          <Tabla
            titulo={`Vigentes (${activas.length})`}
            filas={activas}
            vacio="Nadie tiene la membresía vigente hoy."
            aviso={(f) =>
              f.dias_restantes != null && f.dias_restantes <= AVISO_DIAS && !renovadas.has(f.socio_id)
                ? f.dias_restantes === 1
                  ? 'Último día'
                  : `Caduca en ${f.dias_restantes} días`
                : null
            }
            onCancelar={setCancelando}
          />
          {futuras.length > 0 && <Tabla titulo={`Renovaciones que aún no han empezado (${futuras.length})`} filas={futuras} onCancelar={setCancelando} />}
          {pasadas.length > 0 && (
            <details className="mt-8">
              <summary className={`cursor-pointer rounded-r-sm font-semibold text-carbon/75 ${focusRing}`}>
                Caducadas y canceladas ({pasadas.length})
              </summary>
              <Tabla filas={pasadas} />
            </details>
          )}
        </>
      )}

      {alta && (
        <AltaModal
          users={users}
          planes={planes.filter((p) => p.activo)}
          onClose={() => setAlta(false)}
          onDone={() => {
            setAlta(false);
            load();
          }}
        />
      )}

      {cancelando && (
        <CancelarModal
          fila={cancelando}
          onClose={() => setCancelando(null)}
          onDone={() => {
            setCancelando(null);
            load();
          }}
        />
      )}
    </section>
  );
}

function Tabla({
  titulo,
  filas,
  vacio,
  aviso,
  onCancelar,
}: {
  titulo?: string;
  filas: MembresiaAdmin[];
  vacio?: string;
  aviso?: (f: MembresiaAdmin) => string | null;
  onCancelar?: (f: MembresiaAdmin) => void;
}) {
  return (
    <div className="mt-6">
      {titulo && <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-carbon/60">{titulo}</h3>}
      {filas.length === 0 ? (
        <p className="rounded-r-md border border-dashed border-piedra/70 bg-white/50 px-4 py-6 text-center text-sm text-carbon/60">{vacio}</p>
      ) : (
        <div className="overflow-x-auto rounded-r-lg border border-piedra/50 bg-white shadow-sm">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-carbon/10 text-xs uppercase tracking-wider text-carbon/55">
              <tr>
                <th className="px-3 py-2 font-semibold">Socio</th>
                <th className="px-3 py-2 font-semibold">Vigencia</th>
                <th className="px-3 py-2 font-semibold">Pago</th>
                <th className="px-3 py-2 text-right font-semibold">Cafés</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-carbon/10">
              {filas.map((f) => {
                const a = aviso?.(f);
                return (
                  <tr key={f.id} className={f.estado === 'cancelada' ? 'opacity-60' : ''}>
                    <td className="px-3 py-2.5">
                      <span className="font-semibold text-carbon">{f.nombre ?? 'Sin nombre'}</span>
                      {f.telefono && <span className="block text-xs text-carbon/55">{f.telefono}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {fechaCorta(f.inicio)} → {fechaCorta(f.fin)}
                      {a && (
                        <span className="ml-2 inline-flex rounded-full border border-[#a86b00]/40 bg-[#a86b00]/10 px-2 py-0.5 text-xs font-semibold text-[#7a4e00]">
                          {a}
                        </span>
                      )}
                      {f.estado === 'cancelada' && (
                        <span className="block text-xs text-vino">Cancelada: {f.motivo_cancelacion}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-carbon/75">
                      {f.ticket_numero != null ? (
                        <>
                          {f.importe_centimos != null ? formatEuros(f.importe_centimos) : ''} · ticket nº {f.ticket_numero}
                          <span className="block text-xs text-carbon/55">{f.pagada_at ? new Date(f.pagada_at).toLocaleDateString('es-ES') : ''}</span>
                        </>
                      ) : (
                        <>
                          Alta manual{f.alta_por ? ` (${f.alta_por})` : ''}
                          {f.motivo && <span className="block text-xs text-carbon/55">{f.motivo}</span>}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{f.tomados}</td>
                    <td className="px-3 py-2.5 text-right">
                      {onCancelar && f.estado === 'activa' && (
                        <button type="button" onClick={() => onCancelar(f)} className={`inline-flex items-center gap-1 rounded-r-sm px-2 py-1 text-xs font-semibold text-carbon/60 hover:text-vino ${focusRing}`}>
                          <XCircle size={14} aria-hidden="true" /> Cancelar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AltaModal({ users, planes, onClose, onDone }: { users: AdminUser[]; planes: PlanAdmin[]; onClose: () => void; onDone: () => void }) {
  const [socio, setSocio] = useState('');
  const [plan, setPlan] = useState(planes[0]?.id ?? '');
  const [inicio, setInicio] = useState(() => isoDate(new Date()));
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const socios = useMemo(
    () => users.filter((u) => !u.es_camarero).sort((a, b) => (a.nombre ?? a.email).localeCompare(b.nombre ?? b.email, 'es')),
    [users]
  );
  const dias = planes.find((p) => p.id === plan)?.dias;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!socio || !plan || !inicio) return setError('Elige el socio, el plan y el día de inicio.');
    if (!motivo.trim()) return setError('Escribe el motivo del alta manual.');
    setSaving(true);
    setError(null);
    const r = await altaMembresia(socio, plan, inicio, motivo.trim());
    setSaving(false);
    if (r.error) return setError(r.error);
    onDone();
  };

  return (
    <Modal open title="Alta manual de membresía" onClose={onClose} busy={saving} maxWidth="480px">
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-sm text-carbon/70">
          Para excepciones (p. ej. se cobró antes de existir el botón). No crea ninguna venta: si se cobró, debe estar en la caja.
        </p>
        <div>
          <label htmlFor="alta-socio" className="mb-1 block text-xs font-semibold text-carbon/80">Socio</label>
          <select id="alta-socio" value={socio} onChange={(e) => setSocio(e.target.value)} className={campo}>
            <option value="">Elige un socio…</option>
            {socios.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre ?? 'Sin nombre'} · {u.email}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="alta-plan" className="mb-1 block text-xs font-semibold text-carbon/80">Plan</label>
          <select id="alta-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className={campo}>
            {planes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre} · {p.dias} días{p.precio_centimos != null ? ` · ${formatEuros(p.precio_centimos)}` : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="alta-inicio" className="mb-1 block text-xs font-semibold text-carbon/80">Primer día (el del pago)</label>
          <input id="alta-inicio" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} className={campo} />
          {dias && inicio && (
            <p className="mt-1 text-xs text-carbon/60">
              Válida hasta el {fechaCorta(addDays(inicio, dias - 1))} ({dias} días).
            </p>
          )}
        </div>
        <div>
          <label htmlFor="alta-motivo" className="mb-1 block text-xs font-semibold text-carbon/80">Motivo</label>
          <input id="alta-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Pagó 10 € en efectivo en barra" className={campo} />
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <SubmitButton loading={saving} loadingText="Guardando…">Dar de alta</SubmitButton>
      </form>
    </Modal>
  );
}

function CancelarModal({ fila, onClose, onDone }: { fila: MembresiaAdmin; onClose: () => void; onDone: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!motivo.trim()) return setError('Escribe el motivo.');
    setSaving(true);
    setError(null);
    const r = await cancelarMembresia(fila.id, motivo.trim());
    setSaving(false);
    if (r.error) return setError(r.error);
    onDone();
  };

  return (
    <Modal open title={`Cancelar la membresía de ${fila.nombre ?? 'este socio'}`} onClose={onClose} busy={saving} maxWidth="460px">
      <form onSubmit={submit} noValidate className="space-y-4">
        <p className="text-sm text-carbon/70">
          {fechaCorta(fila.inicio)} → {fechaCorta(fila.fin)}. Deja de valer desde ya. Si hay que devolver el dinero, haz la devolución en Panel → Ventas.
        </p>
        <div>
          <label htmlFor="cancelar-motivo" className="mb-1 block text-xs font-semibold text-carbon/80">Motivo</label>
          <input id="cancelar-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} className={campo} />
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <SubmitButton loading={saving} loadingText="Cancelando…">Cancelar membresía</SubmitButton>
      </form>
    </Modal>
  );
}
