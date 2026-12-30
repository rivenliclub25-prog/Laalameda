import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  Check,
  CheckCheck,
  Loader2,
  Plus,
  Printer,
  Split,
  XCircle,
} from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { VentaHecha } from '@/areas/operacion/tpv';
import { useAsegurarCaja } from '@/areas/operacion/caja';
import { PrecuentaModal } from '@/areas/operacion/mesas/Precuenta';
import { precuentaDeCuenta, type DatosPrecuenta } from '@/areas/operacion/mesas/precuentaDatos';
import { playFeedback } from '@/plataforma/lib/feedback';
// Solo el tipo: Mesas no carga código de Eventos (ARQUITECTURA.md, A4c).
import type { EventoTPV } from '@/areas/operacion/eventos';
import { type MenuTab } from '@/nucleo/catalogo';
import {
  CambioEfectivo,
  METODOS,
  efectivoInsuficiente,
  abrirMesa,
  anadirLineas,
  cambiarMesa,
  cancelarCuenta,
  lineaPorCobrar,
  newRequestId,
  aceptarRonda,
  rechazarRonda,
  rondasPendientes,
  totalCuenta,
  type CuentaMesa,
  type LineaCuenta,
  type Mesa,
  type ItemPedido,
  type Metodo,
  type PromoVenta,
  type VentaResultado,
} from '@/areas/operacion/tpv';
import { formatEuros } from '@/plataforma/lib/formato';
import { horaCorta, minutosDesde, ESTADO_LINEA } from '@/areas/operacion/mesas/components/comun';
import { DetallePromo } from '@/areas/operacion/mesas/components/DetallePromo';
import { PagoSeparadoModal } from '@/areas/operacion/mesas/components/PagoSeparadoModal';
import { AddLinesModal } from '@/areas/operacion/mesas/components/AddLinesModal';
import { MotivoModal } from '@/areas/operacion/mesas/components/MotivoModal';
import { SocioCuenta } from '@/areas/operacion/mesas/components/SocioCuenta';
import { useAccionesCuenta } from '@/areas/operacion/mesas/sinConexion/acciones';

// TPV, Mesas (ARQUITECTURA.md, A4c; antes dentro de MesasPanel.tsx).

// ---------------------------------------------------------------------
// Cuenta de una mesa (y de un evento, EV3: `evento` añade sus datos y los botones por plazo, y quita
// lo que no vale para un evento: cambiar de mesa, cancelar la cuenta y anular plazos, EV-D15)
// ---------------------------------------------------------------------

export function CuentaView({
  mesa,
  cuenta,
  mesasLibres,
  tabs,
  promos,
  catalogLoading,
  soundOn,
  now,
  onBack,
  onChanged,
  onMoved,
  evento,
  cabecera,
}: {
  mesa: Mesa;
  cuenta: CuentaMesa | null;
  mesasLibres: Mesa[];
  tabs: MenuTab[];
  promos: PromoVenta[];
  catalogLoading: boolean;
  soundOn: boolean;
  now: number;
  onBack: () => void;
  onChanged: () => Promise<void> | void;
  onMoved: (mesaId: string) => void;
  evento?: EventoTPV;
  /** Lo que se muestra encima de la cuenta (la pestaña Eventos pasa los datos del evento). */
  cabecera?: ReactNode;
}) {
  const [cobrandoPlazo, setCobrandoPlazo] = useState<LineaCuenta | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metodo, setMetodo] = useState<Metodo | null>(null);
  /** Efectivo: lo que entrega el cliente (céntimos), para el cambio. */
  const [entregado, setEntregado] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [anulando, setAnulando] = useState<LineaCuenta | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [moviendo, setMoviendo] = useState(false);
  const [done, setDone] = useState<{ venta: VentaResultado; clientTotal: number; entregado: number | null } | null>(null);
  const [rechazando, setRechazando] = useState<string | null>(null);
  const busyRef = useRef(false);
  // Caja C1: la primera venta del día pide iniciar la caja.
  const asegurarCaja = useAsegurarCaja();
  // Sin red o con operaciones por enviar, las acciones van a la cola (SIN-CONEXION.md, F4). Un evento, no.
  const acc = useAccionesCuenta({ conRed: !!evento });
  const sinRed = acc.sinRed;

  // Las líneas pendientes (rondas de socios sin aceptar) van aparte, arriba.
  const rondas = cuenta ? rondasPendientes(cuenta) : [];
  const lineas = (cuenta?.order_items ?? []).filter((l) => l.estado !== 'pendiente');
  const total = cuenta ? totalCuenta(cuenta) : 0;
  const porServir = lineas.filter((l) => l.estado === 'aceptada');
  // Pago por separado: lo ya pagado se queda en la cuenta (marcado) hasta que se cobra todo.
  const porCobrar = lineas.filter(lineaPorCobrar);
  const pagadas = lineas.filter((l) => l.sale_id);
  const yaPagado = pagadas.reduce((sum, l) => sum + l.precio_unitario_centimos * l.cantidad, 0);
  const pagos = new Set(pagadas.map((l) => l.sale_id)).size;
  const haySevidas = porCobrar.some((l) => l.estado === 'servida');
  const [separando, setSeparando] = useState(false);
  // Evento (EV3): plazos pendientes, cada uno con su botón «Cobrar Señal · 100 €».
  const plazosPorCobrar = evento ? porCobrar.filter((l) => l.tipo_linea === 'evento') : [];
  const nombrePlazo = (l: LineaCuenta) => evento?.plazos.find((p) => p.order_item_id === l.id)?.nombre ?? l.nombre;
  // Cuenta provisional (entrega C): vista previa y hora de la última impresión desde esta pantalla.
  const [precuenta, setPrecuenta] = useState<DatosPrecuenta | null>(null);
  const [impresaAt, setImpresaAt] = useState<string | null>(null);
  const puedeImprimir = !!cuenta && porCobrar.length > 0 && rondas.length === 0;
  const botonImprimir = (
    <button
      type="button"
      onClick={() => cuenta && setPrecuenta(precuentaDeCuenta(cuenta, mesa.nombre))}
      disabled={busy || !puedeImprimir}
      className={`btn-outline-vino mt-2 min-h-12 w-full disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
    >
      <Printer size={18} aria-hidden="true" /> {porCobrar.length === 0 ? 'Imprimir cuenta · no hay nada pendiente' : 'Imprimir cuenta'}
    </button>
  );

  /** Ejecuta una acción, muestra su error y refresca la mesa. */
  const run = async (action: () => Promise<{ error: string | null }>) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const { error: err } = await action();
    await onChanged();
    busyRef.current = false;
    setBusy(false);
    if (err) {
      setError(err);
      playFeedback('error', soundOn);
      return false;
    }
    return true;
  };

  // Membresías: abrir la cuenta desde la barra «Socio» (si la mesa está libre) y añadir sus líneas.
  const abrirCuenta = async (): Promise<string | null> => {
    if (cuenta?.id) return cuenta.id;
    if (!(await asegurarCaja())) return null;
    const opened = await abrirMesa(mesa.id);
    if (!opened.data) setError(opened.error);
    return opened.data;
  };
  const anadirSocio = async (items: ItemPedido[]): Promise<string | null> => {
    if (!cuenta?.id && !(await asegurarCaja())) return 'Inicia la caja para poder vender.';
    let fallo: string | null = null;
    await run(async () => {
      let orderId = cuenta?.id;
      if (!orderId) {
        const opened = await abrirMesa(mesa.id);
        if (!opened.data) return { error: (fallo = opened.error) };
        orderId = opened.data;
      }
      const r = await anadirLineas(orderId, items, newRequestId());
      fallo = r.error;
      return r;
    });
    return fallo;
  };

  const cobrar = async () => {
    if (!cuenta || !metodo || busyRef.current) return;
    if (metodo === 'efectivo' && efectivoInsuficiente(total, entregado)) return;
    if (!(await asegurarCaja())) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const clientTotal = total;
    const { data, error: err } = await acc.cobrarEntera(cuenta, metodo);
    busyRef.current = false;
    setBusy(false);
    if (!data) {
      setError(err);
      playFeedback('error', soundOn);
      await onChanged();
      return;
    }
    playFeedback('ok', soundOn);
    setDone({ venta: data, clientTotal, entregado: metodo === 'efectivo' ? entregado : null });
    setEntregado(null);
  };

  // Tras un pago por separado la cuenta sigue abierta: se vuelve a ella, no a la lista de mesas.
  const sigueAbierta = done?.venta.cuenta_cerrada === false;
  const closeDone = useCallback(() => {
    setDone(null);
    onChanged();
    if (!sigueAbierta) onBack();
  }, [onBack, onChanged, sigueAbierta]);

  return (
    <section aria-labelledby="cuenta-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className={`inline-flex items-center gap-2 rounded-r-sm text-sm font-semibold text-carbon/70 hover:text-vino ${focusRing}`}>
          <ArrowLeft size={18} aria-hidden="true" /> {evento ? 'Eventos' : 'Mesas'}
        </button>
        {cuenta && (
          <span className="text-xs text-carbon/55">
            {!evento && <>Abierta hace {minutosDesde(cuenta.created_at, now)}</>}
            {(impresaAt ?? cuenta.cuenta_impresa_at) && (
              <strong className="ml-1 text-carbon/75">{evento ? '' : '· '}Cuenta entregada {horaCorta((impresaAt ?? cuenta.cuenta_impresa_at)!)}</strong>
            )}
          </span>
        )}
      </div>

      {cabecera}

      <div className="mt-3 rounded-r-lg border border-piedra/50 bg-white shadow-md">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-carbon/10 px-4 py-3">
          <h2 id="cuenta-title" className="font-display text-2xl font-semibold text-vino">{mesa.nombre}</h2>
          <span className="text-right">
            {pagadas.length > 0 && <span className="block text-xs font-semibold uppercase tracking-wider text-carbon/55">Queda por cobrar</span>}
            <span className="font-display text-3xl font-bold text-vino tabular-nums">{formatEuros(total)}</span>
          </span>
        </header>
        {sinRed && (
          <p className="border-b border-carbon/10 bg-[#fdecec] px-4 py-2 text-sm text-[#9b2c2c]">
            Sin conexión: se guarda en este ordenador y se envía sola. El socio de la cuenta, las rondas del móvil, cambiar de mesa y
            cancelar necesitan Internet.
          </p>
        )}
        {!evento && !sinRed && (cuenta || mesa.activa) && (
          <SocioCuenta
            orderId={cuenta?.id ?? null}
            socioId={cuenta?.socio_id ?? null}
            busy={busy}
            soundOn={soundOn}
            abrir={abrirCuenta}
            anadir={anadirSocio}
            onChanged={onChanged}
          />
        )}
        {pagadas.length > 0 && (
          <p className="border-b border-carbon/10 bg-[#2f6b3f]/5 px-4 py-2 text-sm text-[#1f4a2b]">
            Ya pagado: <strong className="tabular-nums">{formatEuros(yaPagado)}</strong> en {pagos === 1 ? '1 pago' : `${pagos} pagos`}
          </p>
        )}

        {/* Rondas pedidas por socios desde la mesa, pendientes de aceptar */}
        {rondas.length > 0 && cuenta && (
          <div className="space-y-3 border-b border-piedra/60 bg-piedra-suave/50 px-4 py-3">
            {rondas.map((r) => (
              <div key={r.ronda} className="rounded-r-md border-2 border-piedra bg-white p-3">
                <p className="text-sm font-semibold text-carbon">
                  Ronda de {r.nombre ?? 'un socio'} · hace {minutosDesde(r.at, now)}
                </p>
                {r.aMano && (
                  <p className="mt-1 inline-flex rounded-full border border-[#a86b00]/40 bg-[#a86b00]/10 px-2.5 py-0.5 text-xs font-semibold text-[#7a4e00]">
                    Mesa elegida a mano (sin QR): comprueba que {r.nombre ?? 'el socio'} está en {mesa.nombre}
                  </p>
                )}
                <ul className="mt-1.5 space-y-0.5 text-sm">
                  {r.lineas.map((l) => (
                    <li key={l.id} className="flex justify-between gap-3">
                      <span>
                        {l.cantidad} × {l.nombre}
                        {l.notas && <span className="ml-1 italic text-carbon/60">«{l.notas}»</span>}
                        <DetallePromo l={l} />
                      </span>
                      <span className="tabular-nums text-carbon/70">{formatEuros(l.precio_unitario_centimos * l.cantidad)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={busy || sinRed}
                    onClick={async () => {
                      if (!(await asegurarCaja())) return;
                      const ok = await run(() => aceptarRonda(cuenta.id, r.ronda));
                      if (ok) playFeedback('ok', soundOn);
                    }}
                    className={`btn min-h-12 flex-1 bg-[#2f6b3f] text-white hover:bg-[#25573a] ${focusRing}`}
                  >
                    <Check size={18} aria-hidden="true" /> Aceptar
                  </button>
                  <button type="button" disabled={busy || sinRed} onClick={() => setRechazando(r.ronda)} className={`btn-outline-vino min-h-12 flex-1 ${focusRing}`}>
                    <XCircle size={18} aria-hidden="true" /> Rechazar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {lineas.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-carbon/55">
            {cuenta ? (rondas.length > 0 ? 'Acepta la ronda para pasarla a la cuenta.' : 'La cuenta está vacía.') : evento ? 'Todo cobrado: la cuenta del evento está cerrada.' : 'Mesa libre. Añade consumiciones para abrir su cuenta.'}
          </p>
        ) : (
          <ul className="divide-y divide-carbon/10">
            {lineas.map((l) => (
              <li key={l.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 ${l.estado === 'anulada' ? 'opacity-55' : l.sale_id ? 'bg-[#2f6b3f]/5' : ''}`}>
                <div className="min-w-[160px] flex-1">
                  <p className={`text-sm font-semibold ${l.estado === 'anulada' ? 'line-through' : 'text-carbon'}`}>
                    {l.cantidad} × {l.nombre}
                  </p>
                  {l.notas && <p className="text-xs italic text-carbon/60">«{l.notas}»</p>}
                  <DetallePromo l={l} />
                  {l.pedido_por_nombre && <p className="text-xs text-carbon/50">Pedido por {l.pedido_por_nombre} desde la mesa</p>}
                </div>
                {l.tipo_linea === 'evento' && l.estado !== 'anulada' ? (
                  <span className="inline-flex rounded-full border border-vino/40 bg-vino/10 px-2 py-0.5 text-[0.68rem] font-semibold text-vino">Plazo</span>
                ) : (
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[0.68rem] font-semibold ${ESTADO_LINEA[l.estado].className}`}>
                    {ESTADO_LINEA[l.estado].label}
                  </span>
                )}
                {l.sale_id && (
                  <span className="inline-flex rounded-full border border-[#2f6b3f] bg-[#2f6b3f] px-2 py-0.5 text-[0.68rem] font-semibold text-white">Pagada</span>
                )}
                <span className="w-16 text-right text-sm font-semibold tabular-nums">{formatEuros(l.precio_unitario_centimos * l.cantidad)}</span>
                {l.estado !== 'anulada' && (
                  <div className="flex gap-1.5">
                    {l.estado === 'aceptada' && (
                      <button type="button" disabled={busy} onClick={() => run(() => acc.servir([l.id]))} aria-label={`Servir ${l.nombre}`} className={`flex h-10 w-10 items-center justify-center rounded-full border border-[#2f6b3f]/40 text-[#1f4a2b] hover:bg-[#2f6b3f]/10 ${focusRing}`}>
                        <Check size={18} />
                      </button>
                    )}
                    {!l.sale_id && l.tipo_linea !== 'evento' && (
                      <button type="button" disabled={busy} onClick={() => setAnulando(l)} aria-label={`Anular ${l.nombre}`} className={`flex h-10 w-10 items-center justify-center rounded-full border border-carbon/20 text-carbon/60 hover:border-vino hover:text-vino ${focusRing}`}>
                        <Ban size={17} />
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap gap-2 border-t border-carbon/10 px-4 py-3">
          <button type="button" onClick={() => setAdding(true)} disabled={busy || (!cuenta && (!!evento || !mesa.activa))} className={`btn-vino min-h-12 flex-1 ${focusRing}`}>
            <Plus size={18} aria-hidden="true" /> {evento ? 'Añadir extra' : 'Añadir'}
          </button>
          {porServir.length > 0 && (
            <button type="button" disabled={busy} onClick={() => run(() => acc.servir(porServir.map((l) => l.id)))} className={`btn-outline-vino min-h-12 flex-1 ${focusRing}`}>
              <CheckCheck size={18} aria-hidden="true" /> Servir todo ({porServir.length})
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {evento && cuenta && plazosPorCobrar.length > 0 && (
        <div className="mt-4 rounded-r-lg border border-vino/30 bg-vino/5 p-4 shadow-sm">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-carbon/60">Cobrar un plazo</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {plazosPorCobrar.map((l) => (
              <button key={l.id} type="button" onClick={() => setCobrandoPlazo(l)} disabled={busy || rondas.length > 0} className={`btn-vino min-h-14 text-base ${focusRing}`}>
                Cobrar {nombrePlazo(l)} · {formatEuros(l.precio_unitario_centimos * l.cantidad)}
              </button>
            ))}
          </div>
        </div>
      )}

      {cuenta && porCobrar.length > 0 && (
        <div className="mt-4 rounded-r-lg border border-piedra/50 bg-white p-4 shadow-sm">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-carbon/60">{evento ? 'Cobrar todo lo pendiente · cómo paga' : 'Cobrar · cómo paga'}</h3>
          {rondas.length > 0 && (
            <div className="mb-3">
              <Notice kind="info">Hay rondas sin aceptar: acéptalas o recházalas antes de imprimir la cuenta o cobrar.</Notice>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(METODOS) as Metodo[]).map((m) => (
              <button key={m} type="button" aria-pressed={metodo === m} onClick={() => { setMetodo(m); if (m !== 'efectivo') setEntregado(null); }} disabled={busy} className={`min-h-12 rounded-r-sm border text-sm font-semibold transition-colors ${focusRing} ${metodo === m ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/75 hover:border-vino'}`}>
                {METODOS[m]}
              </button>
            ))}
          </div>
          {metodo === 'efectivo' && <CambioEfectivo total={total} entregado={entregado} onEntregado={setEntregado} disabled={busy} />}
          <button type="button" onClick={cobrar} disabled={busy || !metodo || (metodo === 'efectivo' && efectivoInsuficiente(total, entregado))} aria-busy={busy} className={`btn-vino mt-3 min-h-14 w-full text-lg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:bg-vino ${focusRing}`}>
            {busy ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : null}
            {!metodo
              ? 'Elige cómo paga'
              : metodo === 'efectivo' && efectivoInsuficiente(total, entregado)
                ? `Faltan ${formatEuros(total - (entregado ?? 0))}`
                : pagadas.length > 0
                  ? `Cobrar lo que queda: ${formatEuros(total)}`
                  : `Cobrar ${formatEuros(total)}`}
          </button>
          <button type="button" onClick={() => setSeparando(true)} disabled={busy} className={`btn-outline-vino mt-2 min-h-12 w-full ${focusRing}`}>
            <Split size={18} aria-hidden="true" /> Cobrar por separado
          </button>
          {botonImprimir}
        </div>
      )}
      {cuenta && porCobrar.length === 0 && <div className="mt-4">{botonImprimir}</div>}

      {cuenta && evento && (
        <p className="mt-4 text-xs text-carbon/60">Los plazos solo se cambian o se anulan desde Panel → Eventos (un admin).</p>
      )}

      {cuenta && !evento && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setMoviendo(true)} disabled={busy || sinRed || mesasLibres.length === 0} className={`btn-outline-vino flex-1 disabled:opacity-50 ${focusRing}`}>
            <ArrowRightLeft size={16} aria-hidden="true" /> Cambiar de mesa
          </button>
          <button type="button" onClick={() => setCancelando(true)} disabled={busy || sinRed} className={`btn flex-1 border border-carbon/20 bg-white text-carbon/70 hover:border-vino hover:text-vino ${focusRing}`}>
            <XCircle size={16} aria-hidden="true" /> Cancelar cuenta
          </button>
        </div>
      )}

      {adding && (
        <AddLinesModal
          tabs={tabs}
          promos={promos}
          soundOn={soundOn}
          catalogLoading={catalogLoading}
          mesaNombre={mesa.nombre}
          onClose={() => setAdding(false)}
          onConfirm={async (items, requestId, mostradas) => {
            if (!cuenta?.id && !(await asegurarCaja())) return false;
            const ok = await run(async () => {
              let orderId = cuenta?.id;
              if (!orderId) {
                const opened = await acc.abrir(mesa.id);
                if (!opened.data) return { error: opened.error };
                orderId = opened.data;
              }
              return acc.anadir(orderId, items, requestId, mostradas);
            });
            if (ok) {
              playFeedback('ok', soundOn);
              setAdding(false);
            }
            return ok;
          }}
        />
      )}

      {anulando && (
        <MotivoModal
          title={`Anular: ${anulando.cantidad} × ${anulando.nombre}`}
          texto={`${anulando.estado === 'servida' ? 'Ya está servida: quedará registrado el motivo (p. ej. invitación).' : 'Deja de contar en la cuenta.'}${anulando.ticket_codigo ? ' El ticket del socio vuelve a quedar disponible (si no ha caducado).' : ''}`}
          sugerencias={['Invitación', 'Error al pedir', 'Derramado', 'Devuelto por el cliente']}
          confirmLabel="Anular línea"
          onClose={() => setAnulando(null)}
          onConfirm={async (motivo) => {
            const ok = await run(() => acc.anular(anulando.id, motivo));
            if (ok) setAnulando(null);
          }}
        />
      )}

      {rechazando && cuenta && (
        <MotivoModal
          title="Rechazar la ronda"
          texto="El socio verá su pedido como rechazado. No se cobra."
          sugerencias={['Fuera de horario', 'Producto no disponible', 'Mesa equivocada', 'Pedido de prueba']}
          confirmLabel="Rechazar ronda"
          onClose={() => setRechazando(null)}
          onConfirm={async (motivo) => {
            const ok = await run(() => rechazarRonda(cuenta.id, rechazando, motivo));
            if (ok) setRechazando(null);
          }}
        />
      )}

      {cancelando && (
        <MotivoModal
          title={`Cancelar la cuenta de ${mesa.nombre}`}
          texto={
            haySevidas
              ? 'Hay consumiciones servidas sin cobrar: anúlalas antes (con su motivo) o cobra la cuenta.'
              : pagadas.length > 0
                ? 'Lo que falta se anula, lo ya pagado se queda cobrado y la mesa queda libre.'
                : 'La cuenta se cierra sin cobrar y la mesa queda libre.'
          }
          sugerencias={['Se fueron sin pedir', 'Mesa abierta por error']}
          confirmLabel="Cancelar cuenta"
          disabled={haySevidas}
          onClose={() => setCancelando(false)}
          onConfirm={async (motivo) => {
            const ok = await run(() => cancelarCuenta(cuenta!.id, motivo));
            if (ok) {
              setCancelando(false);
              onBack();
            }
          }}
        />
      )}

      {moviendo && cuenta && (
        <Modal open title={`Mover ${mesa.nombre} a…`} onClose={() => setMoviendo(false)} busy={busy} maxWidth="460px">
          <ul className="grid grid-cols-2 gap-2">
            {mesasLibres.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await run(() => cambiarMesa(cuenta.id, m.id));
                    if (ok) {
                      setMoviendo(false);
                      onMoved(m.id);
                    }
                  }}
                  className={`min-h-14 w-full rounded-r-md border border-piedra/50 bg-white px-3 text-left font-semibold hover:border-vino ${focusRing}`}
                >
                  {m.nombre}
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {separando && cuenta && (
        <PagoSeparadoModal
          lineas={porCobrar}
          mesaNombre={mesa.nombre}
          onClose={() => setSeparando(false)}
          onPaid={(venta, clientTotal, entregadoParte) => {
            setSeparando(false);
            playFeedback('ok', soundOn);
            setDone({ venta, clientTotal, entregado: entregadoParte });
          }}
          onError={() => {
            playFeedback('error', soundOn);
            return onChanged();
          }}
          cobrar={async (items, metodoParte, requestId) =>
            (await asegurarCaja()) ? acc.cobrarParte(cuenta, items, metodoParte, requestId) : { data: null, error: 'Inicia la caja para poder cobrar.' }
          }
        />
      )}

      {cobrandoPlazo && cuenta && (
        <PagoSeparadoModal
          lineas={[cobrandoPlazo]}
          mesaNombre={mesa.nombre}
          titulo={`Cobrar ${nombrePlazo(cobrandoPlazo)} · ${mesa.nombre}`}
          preseleccionar
          onClose={() => setCobrandoPlazo(null)}
          onPaid={(venta, clientTotal, entregadoParte) => {
            setCobrandoPlazo(null);
            playFeedback('ok', soundOn);
            setDone({ venta, clientTotal, entregado: entregadoParte });
          }}
          onError={() => {
            playFeedback('error', soundOn);
            return onChanged();
          }}
          cobrar={async (items, metodoParte, requestId) =>
            (await asegurarCaja()) ? acc.cobrarParte(cuenta, items, metodoParte, requestId) : { data: null, error: 'Inicia la caja para poder cobrar.' }
          }
        />
      )}

      {precuenta && cuenta && (
        <PrecuentaModal
          datos={precuenta}
          onImprimir={() => {
            // Se apunta «cuenta entregada»; la impresión no espera ni depende de esto.
            setImpresaAt(new Date().toISOString());
            acc.cuentaImpresa(cuenta.id).then(() => onChanged());
          }}
          onClose={() => setPrecuenta(null)}
        />
      )}

      {done && <VentaHecha venta={done.venta} clientTotal={done.clientTotal} entregado={done.entregado} titulo={mesa.nombre} onClose={closeDone} />}
    </section>
  );
}
