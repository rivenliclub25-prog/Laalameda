import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { playFeedback } from '@/plataforma/lib/feedback';
import { subscribeChanges } from '@/plataforma/lib/realtime';
import { type MenuTab } from '@/nucleo/catalogo';
import {
  rondasPendientes,
  totalCuenta,
  type CuentaMesa,
  type Mesa,
  type TipoMesa,
  type PromoVenta,
} from '@/areas/operacion/tpv';
import { formatEuros } from '@/plataforma/lib/formato';
import { horaCorta, minutosDesde } from '@/areas/operacion/mesas/components/comun';
import { CuentaView } from '@/areas/operacion/mesas/components/CuentaView';
import { cargarMesasYCuentas } from '@/areas/operacion/mesas/sinConexion/cargar';
import { useEnLinea, useEstadoCola } from '@/plataforma/dispositivo';

const POLL_MS = 10_000;

/** Mesas del TPV: cuadrícula de mesas y la cuenta de la mesa elegida. */
export function MesasPanel({
  tipo,
  tabs,
  promos,
  catalogLoading,
  soundOn,
}: {
  /** «mesa» (pestaña Mesas) o «barra» (pestaña Barra: puestos Barra 1, Barra 2…). */
  tipo: TipoMesa;
  tabs: MenuTab[];
  promos: PromoVenta[];
  catalogLoading: boolean;
  soundOn: boolean;
}) {
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [cuentas, setCuentas] = useState<CuentaMesa[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Si se enseña la copia del ordenador (sin red): la hora en que se guardó.
  const [copiaDe, setCopiaDe] = useState<number | null>(null);
  const enLinea = useEnLinea();
  const cola = useEstadoCola();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  // Rondas pendientes ya conocidas: si aparece una nueva, suena el aviso (no en la primera carga).
  const knownRondas = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const r = await cargarMesasYCuentas();
    setMesas(r.mesas);
    setCuentas(r.cuentas);
    setError(r.error);
    setCopiaDe(r.copiaDe);
    setLoading(false);
    setNow(Date.now());

    const pendientes = new Set(r.cuentas.flatMap((cu) => rondasPendientes(cu).map((r) => r.ronda)));
    const nuevas = knownRondas.current ? [...pendientes].filter((r) => !knownRondas.current!.has(r)) : [];
    if (nuevas.length > 0) {
      playFeedback('ok', soundRef.current);
      navigator.vibrate?.([120, 60, 120, 60, 120]);
    }
    knownRondas.current = pendientes;
  }, []);

  // Tiempo real (rondas de los socios, cambios de otros camareros). Una ronda llega como varias
  // líneas: se agrupan en una sola recarga. Respaldo: cada 10 s y al volver a la pestaña.
  useEffect(() => {
    let timer: number | undefined;
    const scheduleLoad = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 300);
    };
    load();
    const unsubscribe = subscribeChanges('pos-mesas', [{ table: 'orders' }, { table: 'order_items' }], scheduleLoad);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  // Al cambiar la red o la cola (algo se guardó, se envió o se confirmó), se vuelve a leer.
  useEffect(() => {
    load();
  }, [load, enLinea, cola.pendientes, cola.sincronizando]);

  const cuentaPorMesa = useMemo(() => new Map(cuentas.map((c) => [c.mesa_id, c])), [cuentas]);
  const visibles = mesas.filter((m) => m.tipo === tipo && (m.activa || cuentaPorMesa.has(m.id)));
  const selected = mesas.find((m) => m.id === selectedId) ?? null;

  if (selected) {
    return (
      <CuentaView
        mesa={selected}
        cuenta={cuentaPorMesa.get(selected.id) ?? null}
        mesasLibres={mesas.filter((m) => m.activa && !cuentaPorMesa.has(m.id))}
        tabs={tabs}
        promos={promos}
        catalogLoading={catalogLoading}
        soundOn={soundOn}
        now={now}
        onBack={() => setSelectedId(null)}
        onChanged={load}
        onMoved={(mesaId) => {
          setSelectedId(mesaId);
          load();
        }}
      />
    );
  }

  return (
    <section aria-label={tipo === 'barra' ? 'Puestos de barra' : 'Mesas'}>
      <div className="flex items-center justify-between">
        <p className="text-sm text-carbon/65">
          {tipo === 'barra' ? 'Toca un puesto de barra para ver o abrir su cuenta.' : 'Toca una mesa para ver o abrir su cuenta.'}
        </p>
        <button type="button" onClick={load} aria-label="Actualizar mesas" className={`flex h-10 w-10 items-center justify-center rounded-full text-carbon/60 hover:bg-carbon/10 ${focusRing}`}>
          <RefreshCw size={17} />
        </button>
      </div>
      {copiaDe !== null && (
        <div className="mt-3">
          <Notice kind="info">
            Sin conexión · datos de las {new Date(copiaDe).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}. Lo que hagas se guarda en este
            ordenador y se envía al volver Internet.
          </Notice>
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      {loading ? (
        <div className="flex justify-center py-16" role="status">
          <Loader2 size={30} className="animate-spin text-vino" aria-hidden="true" />
          <span className="sr-only">Cargando mesas…</span>
        </div>
      ) : visibles.length === 0 ? (
        <div className="mt-4 rounded-r-lg border border-dashed border-piedra/70 bg-white/50 px-6 py-12 text-center">
          <p className="font-display text-2xl font-semibold text-vino">{tipo === 'barra' ? 'No hay puestos de barra' : 'No hay mesas'}</p>
          <p className="mt-1 text-sm text-carbon/70">
            {tipo === 'barra'
              ? 'Un admin puede crearlos en Panel → Mesas (tipo «Barra»: Barra 1, Barra 2…).'
              : 'Un admin puede crearlas en Panel → Mesas.'}
          </p>
        </div>
      ) : (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {visibles.map((m) => {
            const c = cuentaPorMesa.get(m.id);
            const porServir = c?.order_items.filter((l) => l.estado === 'aceptada').length ?? 0;
            const nuevas = c ? rondasPendientes(c).length : 0;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(m.id)}
                  className={`relative flex min-h-[112px] w-full flex-col justify-between rounded-r-md border p-3 text-left shadow-sm transition-all active:scale-[0.98] ${focusRing} ${
                    c ? 'border-vino bg-vino text-white' : 'border-piedra/50 bg-white text-carbon hover:border-vino'
                  } ${nuevas > 0 ? 'ring-4 ring-piedra ring-offset-2 ring-offset-marfil' : ''}`}
                  aria-label={nuevas > 0 ? `${m.nombre}: ${nuevas === 1 ? 'una ronda nueva' : `${nuevas} rondas nuevas`}` : undefined}
                >
                  {nuevas > 0 && (
                    <span className="absolute -right-2 -top-2 animate-pulse rounded-full bg-piedra px-2.5 py-1 text-xs font-bold text-carbon shadow">
                      {nuevas === 1 ? 'Nueva ronda' : `${nuevas} rondas`}
                    </span>
                  )}
                  <span className="font-display text-xl font-semibold leading-tight">{m.nombre}</span>
                  {c ? (
                    <span className="mt-2 text-sm">
                      <span className="block text-lg font-bold tabular-nums">{formatEuros(totalCuenta(c))}</span>
                      <span className="opacity-85">
                        {minutosDesde(c.created_at, now)}
                        {porServir > 0 ? ` · ${porServir} por servir` : ''}
                      </span>
                      {c.cuenta_impresa_at && <span className="block font-semibold">Cuenta entregada {horaCorta(c.cuenta_impresa_at)}</span>}
                    </span>
                  ) : (
                    <span className="mt-2 text-sm text-carbon/55">{m.activa ? 'Libre' : 'Desactivada'}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
