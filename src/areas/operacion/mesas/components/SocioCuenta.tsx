import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarPlus, CheckCircle2, Coffee, Loader2, RotateCcw, Search, UserRound, X } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { playFeedback } from '@/plataforma/lib/feedback';
import { formatEuros } from '@/plataforma/lib/formato';
import { translateTicketCode } from '@/plataforma/lib/ticketErrors';
import { ManualCodeForm, QrScannerBox, formatTime, lookupTicket, parseScannedCode, type TicketLookup } from '@/areas/club/tickets';
import {
  asignarSocio,
  buscarSocios,
  fechaCorta,
  fetchMembresiaSocio,
  fetchMembresiasHoy,
  fetchPlanesVenta,
  textoMotivo,
  type PlanVenta,
  type ResumenMembresia,
  type SocioEncontrado,
} from '@/areas/club/membresias';
import type { ItemPedido } from '@/areas/operacion/tpv';

// Membresías en la cuenta del TPV (docs/club/MEMBRESIAS.md): socio de la cuenta, café socio y venta de la membresía.

/**
 * Barra «Socio» de la cuenta: quién es el socio, su membresía y los botones «Café socio» y
 * «Vender membresía». `abrir` abre la cuenta si la mesa aún está libre (y pide iniciar la caja).
 */
export function SocioCuenta({
  orderId,
  socioId,
  busy,
  soundOn,
  abrir,
  anadir,
  onChanged,
}: {
  orderId: string | null;
  socioId: string | null;
  busy: boolean;
  soundOn: boolean;
  /** Abre la cuenta de la mesa si no la hay. Devuelve su id, o null si no se pudo. */
  abrir: () => Promise<string | null>;
  /** Añade líneas a la cuenta (abriéndola si hace falta) y refresca. Devuelve el error, o null. */
  anadir: (items: ItemPedido[]) => Promise<string | null>;
  onChanged: () => Promise<void> | void;
}) {
  const [resumen, setResumen] = useState<ResumenMembresia | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const [escaneando, setEscaneando] = useState(false);
  const [planes, setPlanes] = useState<PlanVenta[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!socioId) {
      setResumen(null);
      return;
    }
    fetchMembresiaSocio(socioId).then((r) => {
      if (active) setResumen(r.data);
    });
    return () => {
      active = false;
    };
  }, [socioId]);

  const vender = async () => {
    setError(null);
    if (!socioId) {
      setError('Primero elige el socio (botón «Socio»): la membresía queda a su nombre al cobrar.');
      setEligiendo(true);
      return;
    }
    let lista = planes;
    if (!lista) {
      const r = await fetchPlanesVenta();
      if (r.error) return setError(r.error);
      lista = r.data ?? [];
      setPlanes(lista);
    }
    const plan = lista[0];
    if (!plan) return setError('No hay ningún plan de membresía a la venta.');
    const err = await anadir([{ product_id: plan.product_id, cantidad: 1 }]);
    if (!err) playFeedback('ok', soundOn);
  };

  const vigente = resumen?.membresia;
  const nombre = resumen?.nombre ?? 'Socio';

  return (
    <div className="border-b border-carbon/10 bg-piedra-suave/40 px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex min-w-0 flex-1 items-center gap-2 text-sm">
          <UserRound size={17} className="shrink-0 text-vino" aria-hidden="true" />
          {socioId ? (
            <span className="min-w-0">
              <strong className="text-carbon">{nombre}</strong>
              <span className="block text-xs text-carbon/65">
                {vigente
                  ? `Membresía hasta el ${fechaCorta(vigente.fin)} · ${textoMotivo(resumen?.hoy?.motivo, resumen?.plan ?? null)}`
                  : resumen?.siguiente
                    ? `Membresía desde el ${fechaCorta(resumen.siguiente.inicio)}`
                    : resumen?.caducada_el
                      ? `Membresía caducada el ${fechaCorta(resumen.caducada_el)}`
                      : 'Sin membresía'}
              </span>
            </span>
          ) : (
            <span className="text-carbon/60">Sin socio en la cuenta</span>
          )}
        </span>
        <button type="button" disabled={busy} onClick={() => setEligiendo(true)} className={`btn-outline-vino min-h-10 px-3 text-sm ${focusRing}`}>
          <UserRound size={16} aria-hidden="true" /> {socioId ? 'Cambiar' : 'Socio'}
        </button>
        <button type="button" disabled={busy} onClick={() => setEscaneando(true)} className={`btn-outline-vino min-h-10 px-3 text-sm ${focusRing}`}>
          <Coffee size={16} aria-hidden="true" /> Café socio
        </button>
        <button type="button" disabled={busy} onClick={vender} className={`btn-outline-vino min-h-10 px-3 text-sm ${focusRing}`}>
          <CalendarPlus size={16} aria-hidden="true" /> {vigente ? 'Renovar membresía' : 'Vender membresía'}
        </button>
      </div>
      {error && (
        <div className="mt-2">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {eligiendo && (
        <ElegirSocioModal
          asignado={socioId}
          onClose={() => setEligiendo(false)}
          onPick={async (id) => {
            const order = orderId ?? (await abrir());
            if (!order) return 'No se ha podido abrir la cuenta.';
            const r = await asignarSocio(order, id);
            await onChanged();
            if (r.error) return r.error;
            setResumen(r.data);
            setEligiendo(false);
            setError(null);
            playFeedback('ok', soundOn);
            return null;
          }}
        />
      )}

      {escaneando && (
        <CafeSocioModal
          soundOn={soundOn}
          onClose={() => setEscaneando(false)}
          onConfirm={async (t) => {
            const err = await anadir([{ promo_id: t.promo_id!, cantidad: 1, ticket_codigo: t.codigo }]);
            if (!err) {
              playFeedback('ok', soundOn);
              setEscaneando(false);
            }
            return err;
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Elegir el socio: los que tienen membresía hoy y búsqueda por nombre o teléfono
// ---------------------------------------------------------------------

function ElegirSocioModal({
  asignado,
  onClose,
  onPick,
}: {
  asignado: string | null;
  onClose: () => void;
  onPick: (socioId: string | null) => Promise<string | null>;
}) {
  const [q, setQ] = useState('');
  const [hoy, setHoy] = useState<ResumenMembresia[] | null>(null);
  const [encontrados, setEncontrados] = useState<SocioEncontrado[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    fetchMembresiasHoy().then((r) => setHoy(r.data ?? []));
  }, []);

  useEffect(() => {
    const texto = q.trim();
    if (texto.length < 2) {
      setEncontrados(null);
      return;
    }
    const n = ++seq.current;
    setBuscando(true);
    const t = window.setTimeout(async () => {
      const r = await buscarSocios(texto);
      if (n !== seq.current) return;
      setBuscando(false);
      setEncontrados(r.data ?? []);
      if (r.error) setError(r.error);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const pick = async (id: string | null) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const err = await onPick(id);
    setSaving(false);
    if (err) setError(err);
  };

  const fila = (id: string, nombre: string, detalle: string) => (
    <li key={id}>
      <button
        type="button"
        disabled={saving}
        onClick={() => pick(id)}
        className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-r-md border bg-white px-3 py-2 text-left hover:border-vino ${focusRing} ${id === asignado ? 'border-vino' : 'border-piedra/50'}`}
      >
        <span className="min-w-0">
          <span className="block font-semibold text-carbon">{nombre}</span>
          <span className="block text-xs text-carbon/60">{detalle}</span>
        </span>
        {id === asignado && <CheckCircle2 size={18} className="shrink-0 text-vino" aria-label="Asignado" />}
      </button>
    </li>
  );

  return createPortal(
    <Modal open title="Socio de la cuenta" onClose={onClose} busy={saving} maxWidth="520px">
      <label htmlFor="buscar-socio" className="mb-1 block text-xs font-semibold text-carbon/80">Buscar por nombre o teléfono</label>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-carbon/45" aria-hidden="true" />
        <input
          id="buscar-socio"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoComplete="off"
          placeholder="Ana, 612…"
          className="w-full rounded-r-sm border border-carbon/25 bg-white py-2.5 pl-9 pr-3 text-base outline-none focus:border-vino sm:text-sm"
        />
      </div>

      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {encontrados ? (
        <div className="mt-4">
          {buscando ? (
            <p className="flex items-center gap-2 text-sm text-carbon/60" role="status">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Buscando…
            </p>
          ) : encontrados.length === 0 ? (
            <p className="text-sm text-carbon/60">Nadie con ese nombre o teléfono. ¿Se ha registrado en el club?</p>
          ) : (
            <ul className="space-y-2">
              {encontrados.map((s) =>
                fila(
                  s.id,
                  s.nombre,
                  [s.telefono_fin ? `Tel. …${s.telefono_fin}` : null, s.membresia_fin ? `Membresía hasta el ${fechaCorta(s.membresia_fin)}` : 'Sin membresía']
                    .filter(Boolean)
                    .join(' · ')
                )
              )}
            </ul>
          )}
        </div>
      ) : (
        <div className="mt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-carbon/60">Con membresía hoy</h3>
          {hoy === null ? (
            <Loader2 size={18} className="animate-spin text-vino" aria-label="Cargando" />
          ) : hoy.length === 0 ? (
            <p className="text-sm text-carbon/60">Nadie tiene la membresía vigente hoy.</p>
          ) : (
            <ul className="space-y-2">
              {hoy.map((m) =>
                fila(m.socio_id, m.nombre ?? 'Sin nombre', `Hasta el ${fechaCorta(m.membresia?.fin)} · ${textoMotivo(m.hoy?.motivo, m.plan)}`)
              )}
            </ul>
          )}
        </div>
      )}

      {asignado && (
        <button type="button" disabled={saving} onClick={() => pick(null)} className={`mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-carbon/60 hover:text-vino ${focusRing}`}>
          <X size={15} aria-hidden="true" /> Quitar el socio de la cuenta
        </button>
      )}
    </Modal>,
    document.body
  );
}

// ---------------------------------------------------------------------
// Café socio: escanear el ticket del día
// ---------------------------------------------------------------------

type Fase = { kind: 'idle' } | { kind: 'checking'; codigo: string } | { kind: 'ok'; lookup: TicketLookup } | { kind: 'error'; text: string };

function CafeSocioModal({
  soundOn,
  onClose,
  onConfirm,
}: {
  soundOn: boolean;
  onClose: () => void;
  onConfirm: (t: TicketLookup) => Promise<string | null>;
}) {
  const [fase, setFase] = useState<Fase>({ kind: 'idle' });
  const [saving, setSaving] = useState(false);

  const check = useCallback(
    async (codigo: string) => {
      setFase({ kind: 'checking', codigo });
      const { result, error } = await lookupTicket(codigo);
      const text = !result ? error ?? translateTicketCode(null) : !result.valido ? translateTicketCode(result.motivo) : !result.promo_id ? translateTicketCode(null) : null;
      if (text || !result) {
        setFase({ kind: 'error', text: text ?? translateTicketCode(null) });
        playFeedback('error', soundOn);
        return;
      }
      setFase({ kind: 'ok', lookup: result });
      playFeedback('ok', soundOn);
    },
    [soundOn]
  );

  const onScan = useCallback(
    (text: string) => {
      if (fase.kind !== 'idle') return;
      const codigo = parseScannedCode(text);
      if (codigo) check(codigo);
      else {
        setFase({ kind: 'error', text: 'Este QR no es un ticket de La Alameda.' });
        playFeedback('error', soundOn);
      }
    },
    [check, fase.kind, soundOn]
  );

  return createPortal(
    <Modal open title="Café socio" onClose={onClose} busy={saving} maxWidth="460px">
      <p className="mb-3 text-sm text-carbon/70">Escanea el QR del ticket del socio o escribe su código. Entra en la cuenta a {formatEuros(0)}.</p>
      <QrScannerBox paused={fase.kind !== 'idle'} onScan={onScan} />
      {fase.kind === 'idle' && <ManualCodeForm disabled={false} onSubmit={check} idPrefix="cafe-socio-codigo" />}
      {fase.kind === 'checking' && (
        <p className="mt-4 flex items-center justify-center gap-2 text-sm text-carbon/70" role="status">
          <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Comprobando {fase.codigo}…
        </p>
      )}
      {fase.kind === 'error' && (
        <div className="mt-4 space-y-3">
          <Notice kind="error">{fase.text}</Notice>
          <button type="button" onClick={() => setFase({ kind: 'idle' })} className={`btn-outline-vino w-full ${focusRing}`}>
            <RotateCcw size={16} aria-hidden="true" /> Probar otro
          </button>
        </div>
      )}
      {fase.kind === 'ok' && (
        <div className="mt-4 space-y-3">
          <div className="rounded-r-md border border-[#2f6b3f]/40 bg-[#2f6b3f]/10 p-3 text-[#1f4a2b]">
            <p className="flex items-center gap-2 font-semibold">
              <CheckCircle2 size={18} aria-hidden="true" /> {fase.lookup.promo_nombre}
            </p>
            <p className="mt-1 text-sm">
              {fase.lookup.socio_nombre ?? '—'} · <span className="tracking-[0.12em]">{fase.lookup.codigo}</span>
              {fase.lookup.expires_at ? ` · caduca a las ${formatTime(fase.lookup.expires_at)}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              const err = await onConfirm(fase.lookup);
              setSaving(false);
              if (err) setFase({ kind: 'error', text: err });
            }}
            className={`btn-vino min-h-14 w-full text-base ${focusRing}`}
          >
            {saving ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Coffee size={18} aria-hidden="true" />} Añadir a la cuenta
          </button>
        </div>
      )}
    </Modal>,
    document.body
  );
}
