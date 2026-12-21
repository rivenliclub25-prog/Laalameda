import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Banknote, Wallet } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { AbrirCajaModal } from '@/areas/operacion/caja/AbrirCaja';
import { fetchEstadoCaja, type EstadoCaja } from '@/areas/operacion/caja/apertura';
import { MovimientoCajaModal } from '@/areas/operacion/caja/MovimientoCaja';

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
  const esperando = useRef<((ok: boolean) => void)[]>([]);
  const vistaAbierta = useRef(0);

  const recargar = useCallback(async () => {
    const { data } = await fetchEstadoCaja();
    if (data) {
      setEstado(data);
      vistaAbierta.current = data.abierta ? Date.now() : 0;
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
    // Sin conexión: que decida la base de datos al vender.
    if (!ahora || ahora.abierta) return true;
    return new Promise<boolean>((resolve) => {
      esperando.current.push(resolve);
      setVentana('venta');
    });
  }, [recargar]);

  const terminar = (ok: boolean) => {
    const pendientes = esperando.current;
    esperando.current = [];
    setVentana(null);
    pendientes.forEach((r) => r(ok));
  };

  const valor = useMemo(() => ({ estado, asegurar, pedir: () => setVentana('manual') }), [estado, asegurar]);

  return (
    <Ctx.Provider value={valor}>
      {children}
      {ventana && (
        <AbrirCajaModal
          porVenta={ventana === 'venta'}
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
