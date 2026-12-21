import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Coffee, Loader2, QrCode } from 'lucide-react';
import { ClubCard, Notice, focusRing } from '@/plataforma/ui/FormControls';
import { navigate, routeHref } from '@/plataforma/app/router';
import { formatEuros } from '@/plataforma/lib/formato';
import { createTicket, formatTime } from '@/areas/club/tickets';
import { fechaCorta, fetchMiMembresia, horarioPlan, textoMotivo, type ResumenMembresia } from '@/areas/club/membresias/membresias';

/**
 * «Mi membresía» en el perfil del socio: hasta cuándo vale, el pago, y la botonera del café de hoy.
 * Pulsar un café genera el ticket (dura 30 minutos) y lleva a Mis tickets, donde está el QR.
 * Si el socio no tiene membresía (ni la tuvo en los últimos 30 días), no se muestra nada.
 */
export function MiMembresiaCard() {
  const [m, setM] = useState<ResumenMembresia | null>(null);
  const [loading, setLoading] = useState(true);
  const [pidiendo, setPidiendo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetchMiMembresia();
    setM(r.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const pedir = async (promoId: string) => {
    if (pidiendo) return;
    setPidiendo(promoId);
    setError(null);
    const r = await createTicket(promoId);
    setPidiendo(null);
    if (r.ticket) {
      navigate('/mis-tickets', { params: { t: r.ticket.id } });
      return;
    }
    setError(r.error);
    load();
  };

  if (loading) {
    return (
      <div className="mt-6 flex justify-center py-4" role="status">
        <Loader2 size={22} className="animate-spin text-vino" aria-hidden="true" />
        <span className="sr-only">Cargando tu membresía…</span>
      </div>
    );
  }
  if (!m) return null;

  const vigente = m.membresia;
  const hoy = m.hoy;
  const puede = vigente && hoy && hoy.motivo === null && !hoy.ticket;

  return (
    <ClubCard className="mt-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="eyebrow text-vino">Membresía</div>
          <h2 className="mt-1 font-display text-2xl font-semibold text-vino">{m.plan?.nombre ?? 'Membresía'}</h2>
        </div>
        <CalendarCheck size={26} className="shrink-0 text-vino" aria-hidden="true" />
      </div>

      {vigente ? (
        <>
          <p className="mt-3 text-sm text-carbon">
            Válida del <strong>{fechaCorta(vigente.inicio)}</strong> al <strong>{fechaCorta(vigente.fin)}</strong>
            {' · '}
            {vigente.dias_restantes === 1 ? 'último día' : `quedan ${vigente.dias_restantes} días`}
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-piedra-suave" aria-hidden="true">
            <div
              className="h-full rounded-full bg-vino"
              style={{ width: `${Math.max(3, Math.min(100, (vigente.dias_restantes / vigente.dias_total) * 100))}%` }}
            />
          </div>
          {m.siguiente && (
            <p className="mt-2 text-xs text-carbon/65">
              Renovada: la siguiente va del {fechaCorta(m.siguiente.inicio)} al {fechaCorta(m.siguiente.fin)}.
            </p>
          )}
          {m.plan && <p className="mt-2 text-xs text-carbon/65">Un café al día, {horarioPlan(m.plan)}. No se acumulan.</p>}
        </>
      ) : (
        <div className="mt-3">
          <Notice kind="info">
            {m.siguiente
              ? `Tu membresía empieza el ${fechaCorta(m.siguiente.inicio)}.`
              : `Tu membresía terminó el ${fechaCorta(m.caducada_el)}. Renuévala en la barra.`}
          </Notice>
        </div>
      )}

      {vigente && hoy && (
        <section aria-labelledby="cafe-hoy" className="mt-5 border-t border-carbon/10 pt-4">
          <h3 id="cafe-hoy" className="flex items-center gap-2 font-semibold text-carbon">
            <Coffee size={17} className="text-vino" aria-hidden="true" /> Tu café de hoy
          </h3>
          {hoy.ticket ? (
            <div className="mt-2 space-y-2">
              <p className="text-sm text-carbon/75">
                Tienes el ticket de <strong>{hoy.ticket.nombre}</strong> listo hasta las {formatTime(hoy.ticket.expires_at)}.
                {' '}Si quieres otro café, elígelo abajo y este se cambia.
              </p>
              <a href={routeHref('/mis-tickets', { t: hoy.ticket.id })} className={`btn-vino w-full ${focusRing}`}>
                <QrCode size={16} aria-hidden="true" /> Ver el QR
              </a>
            </div>
          ) : hoy.tomado ? (
            <p className="mt-2 text-sm text-carbon/75">
              Hoy ya tomaste {hoy.tomado.nombre.replace(/^Café socio · /, '')} a las {formatTime(hoy.tomado.at)}. ¡Hasta mañana!
            </p>
          ) : hoy.motivo ? (
            <p className="mt-2 text-sm text-carbon/75">{textoMotivo(hoy.motivo, m.plan)}</p>
          ) : (
            <p className="mt-2 text-sm text-carbon/75">
              Pídelo cuando estés en el bar o de camino: el ticket dura {m.plan?.minutos_ticket ?? 30} minutos y se lo enseñas al camarero.
            </p>
          )}
          {(puede || (hoy.ticket && !hoy.ticket.en_pedido)) && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              {m.cafes
                .filter((c) => c.promo_id !== hoy.ticket?.promo_id)
                .map((c) => (
                  <button
                    key={c.promo_id}
                    type="button"
                    disabled={!!pidiendo}
                    onClick={() => pedir(c.promo_id)}
                    className={`btn-outline-vino min-h-12 ${focusRing}`}
                  >
                    {pidiendo === c.promo_id ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Coffee size={16} aria-hidden="true" />}
                    {c.producto ?? c.nombre.replace(/^Café socio · /, '')}
                  </button>
                ))}
            </div>
          )}
          {error && (
            <div className="mt-3">
              <Notice kind="error">{error}</Notice>
            </div>
          )}
        </section>
      )}

      {vigente && m.pago && (
        <details className="mt-5 border-t border-carbon/10 pt-4 text-sm">
          <summary className={`cursor-pointer rounded-r-sm font-semibold text-carbon ${focusRing}`}>
            Pago e historial · {m.tomados ?? 0} {m.tomados === 1 ? 'café' : 'cafés'} · {m.visitas ?? 0} {m.visitas === 1 ? 'visita' : 'visitas'}
          </summary>
          <p className="mt-2 text-carbon/75">
            {m.pago.manual
              ? `Alta hecha por el bar el ${fechaCorta(m.pago.at)}.`
              : `Pagada el ${fechaCorta(m.pago.at)}${m.pago.importe_centimos != null ? ` · ${formatEuros(m.pago.importe_centimos)}` : ''}${m.pago.ticket_numero ? ` · ticket nº ${m.pago.ticket_numero}` : ''}.`}
          </p>
          {m.historial && m.historial.length > 0 && (
            <ul className="mt-2 space-y-1 text-carbon/75">
              {m.historial.map((h) => (
                <li key={h.at} className="flex justify-between gap-3">
                  <span>{h.nombre.replace(/^Café socio · /, '')}</span>
                  <span className="tabular-nums text-carbon/55">
                    {new Date(h.at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </ClubCard>
  );
}
