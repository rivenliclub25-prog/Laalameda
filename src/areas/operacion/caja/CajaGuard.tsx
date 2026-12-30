import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Banknote, Wallet } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { AbrirCajaModal } from '@/areas/operacion/caja/AbrirCaja';
import { fetchEstadoCaja, type EstadoCaja } from '@/areas/operacion/caja/apertura';
import { MovimientoCajaModal } from '@/areas/operacion/caja/MovimientoCaja';
import { abrirCajaSinConexion, estadoCajaSinConexion, guardarEstadoCaja } from '@/areas/operacion/caja/cajaSinConexion';
import { fetchAppSettings } from '@/nucleo/catalogo';
import { useAuth } from '@/plataforma/sesion/AuthContext';

// Caja C1 (CAJA.md, C-D1): antes de la primera venta de la jornada se pide iniciar la caja. La base de datos
// lo exige igualmente (CAJA_NO_ABIERTA); esto solo evita que el camarero se encuentre el error.

interface CajaCtx {
  estado: EstadoCaja | null;
  /** true si la caja está abierta (o se acaba de abrir); false si el camarero cerró la ventana sin abrirla. */
  asegurar: () => Promise<boolean>;
  pedir: () => void;
}

const Ctx = createContext<CajaCtx | null>(null);

/** Si la caja ya estaba abierta hace menos de esto, no se vuelve a preguntar antes de vender. */
const VIGENCIA_MS = 2 * 60_000;

export function CajaProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoCaja | null>(null);
  const [ventana, setVentana] = useState<null | 'venta' | 'manual'>(null);
  /** Sin red: la ventana guarda la apertura en la cola (SIN-CONEXION.md, F3). */
  const [sinRed, setSinRed] = useState(false);
  const { user } = useAuth();
  const horaCierreLeida = useRef(false);
  const esperando = useRef<((ok: boolean) => void)[]>([]);
  const vistaAbierta = useRef(0);

  const recargar = useCallback(async () => {
    const { data } = await fetchEstadoCaja();
    if (data) {
      setEstado(data);
      vistaAbierta.current = data.abierta ? Date.now() : 0;
      // Se guarda en el ordenador para saber, sin red, si la caja de la jornada está iniciada.
      let horaCierre: string | undefined;
      if (!horaCierreLeida.current) {
        horaCierre = (await fetchAppSettings()).settings?.hora_cierre;
        horaCierreLeida.current = horaCierre !== undefined;
      }
      guardarEstadoCaja(data, horaCierre);
    } else {
      // Sin respuesta del servidor: lo que sabe el ordenador.
      setEstado(estadoCajaSinConexion());
    }
    return data;
  }, []);

  useEffect(() => {
    recargar();
    const t = window.setInterval(recargar, 5 * 60_000);
    return () => window.clearInterval(t);
  }, [recargar]);

  const asegurar = useCallback(async () => {
    if (Date.now() - vistaAbierta.current < VIGENCIA_MS) return true;
    const ahora = await recargar();
    if (ahora?.abierta) return true;
    // Sin red (F3): si este ordenador ya sabe que la caja de la jornada está iniciada, se vende.
    const sinConexion = !ahora;
    if (sinConexion && estadoCajaSinConexion().abierta) return true;
    return new Promise<boolean>((resolve) => {
      esperando.current.push(resolve);
      setSinRed(sinConexion);
      setVentana('venta');
    });
  }, [recargar]);

  const terminar = (ok: boolean) => {
    const pendientes = esperando.current;
    esperando.current = [];
    setVentana(null);
    pendientes.forEach((r) => r(ok));
  };

  const pedir = useCallback(async () => {
    const ahora = await recargar();
    if (ahora?.abierta) return;
    setSinRed(!ahora);
    setVentana('manual');
  }, [recargar]);

  const valor = useMemo(() => ({ estado, asegurar, pedir }), [estado, asegurar, pedir]);

  return (
    <Ctx.Provider value={valor}>
      {children}
      {ventana && (
        <AbrirCajaModal
          porVenta={ventana === 'venta'}
          estadoInicial={sinRed ? estadoCajaSinConexion() : undefined}
          sinConexion={
            sinRed && user
              ? (efectivo, desglose, notas) => abrirCajaSinConexion({ efectivo, desglose, notas, hechaPor: user.id })
              : undefined
          }
          onClose={() => terminar(false)}
          onHecho={(e) => {
            setEstado(e);
            vistaAbierta.current = Date.now();
            terminar(true);
          }}
        />
      )}
    </Ctx.Provider>
  );
}

/** Antes de vender: `if (!(await asegurarCaja())) return;`. Fuera del TPV no pide nada. */
export function useAsegurarCaja() {
  const ctx = useContext(Ctx);
  return ctx?.asegurar ?? (async () => true);
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** Cabecera del TPV: «Caja abierta · 150 € · 9:02 · Ana», o el botón «Iniciar caja». */
export function EstadoCajaTpv({ className = '' }: { className?: string }) {
  const ctx = useContext(Ctx);
  if (!ctx?.estado) return null;
  const { estado, pedir } = ctx;
  if (estado.abierta && estado.apertura) {
    const a = estado.apertura;
    return (
      <p className={`inline-flex items-center gap-1.5 rounded-full bg-piedra-suave/70 px-3 py-1.5 text-xs font-semibold text-carbon/75 ${className}`}>
        <Wallet size={14} className="text-vino" aria-hidden="true" />
        Caja abierta · {formatEuros(a.efectivo_centimos)} · {hora(a.abierta_at)}
        {a.abierta_por_nombre ? ` · ${a.abierta_por_nombre}` : ''}
      </p>
    );
  }
  return (
    <button
      type="button"
      onClick={pedir}
      className={`inline-flex items-center gap-1.5 rounded-full border border-vino bg-vino/5 px-3 py-1.5 text-xs font-semibold text-vino hover:bg-vino/10 ${focusRing} ${className}`}
    >
      <Wallet size={14} aria-hidden="true" /> Caja sin iniciar · Iniciar caja
    </button>
  );
}

/** Botón «Efectivo» del TPV (C2): meter o sacar efectivo y pagar un gasto. Pide iniciar la caja si no lo está. */
export function BotonEfectivoCaja({ className = '' }: { className?: string }) {
  const asegurar = useAsegurarCaja();
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          if (await asegurar()) setAbierto(true);
        }}
        className={className}
      >
        <Banknote size={18} aria-hidden="true" />
        <span className="hidden sm:inline">Efectivo</span>
        <span className="sr-only sm:hidden">Efectivo: meter, sacar o pagar un gasto</span>
      </button>
      {abierto && <MovimientoCajaModal onClose={() => setAbierto(false)} />}
    </>
  );
}
