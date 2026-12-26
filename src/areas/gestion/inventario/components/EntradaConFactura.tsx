import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Loader2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { routeHref } from '@/plataforma/app/router';
import { fetchFacturaMercancia, fetchFacturasMercancia, nuevoId, registrarEntradaConFactura } from '@/areas/gestion/inventario/api';
import { aDatetimeLocal, etiquetaFactura, lineaEntradaVacia, prepararLineasEntrada, type LineaEntradaEscrita } from '@/areas/gestion/inventario/logica';
import { LineasEntrada, ResumenEntrada } from '@/areas/gestion/inventario/components/LineasEntrada';
import type { FacturaMercancia, LineaEntradaFactura, LineaEntradaResultado, StockIngrediente } from '@/areas/gestion/inventario/types';

const inputClass = `h-11 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-base outline-none focus:border-vino ${focusRing}`;

/**
 * Entrada con factura (INVENTARIO.md §5, INV-D15): la mercancía de una factura de Gastos entra cuando se recibe.
 * Camareros y admins. Cada línea: ingrediente, cantidad y, si se quiere, su importe en la factura; con importe, el precio
 * de compra del ingrediente pasa a ser el de la factura (sin IVA) y Rentabilidad recalcula. Registrar la factura en Gastos
 * no suma nada: suma esto.
 */
export function EntradaConFactura({
  stock,
  facturaInicial = null,
  onHecha,
}: {
  stock: StockIngrediente[];
  facturaInicial?: string | null;
  onHecha: () => void;
}) {
  const [facturas, setFacturas] = useState<FacturaMercancia[] | null>(null);
  const [gastoId, setGastoId] = useState<string>(facturaInicial ?? '');
  const [recepcion, setRecepcion] = useState(() => aDatetimeLocal(new Date()));
  const [lineas, setLineas] = useState<LineaEntradaEscrita[]>(() => [lineaEntradaVacia()]);
  const [notas, setNotas] = useState('');
  const [solicitud, setSolicitud] = useState(nuevoId);
  const [ocupado, setOcupado] = useState<'vista' | 'guardar' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<LineaEntradaResultado[] | null>(null);
  const [pedirOtra, setPedirOtra] = useState(false);
  const [hecha, setHecha] = useState<LineaEntradaResultado[] | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data, error: err } = await fetchFacturasMercancia();
      let lista = data ?? [];
      if (facturaInicial && !lista.some((f) => f.id === facturaInicial)) {
        const una = await fetchFacturaMercancia(facturaInicial);
        if (una.data) lista = [una.data, ...lista];
        else if (una.error && vivo) setError(una.error);
      }
      if (!vivo) return;
      setFacturas(lista);
      if (err) setError(err);
    })();
    return () => {
      vivo = false;
    };
  }, [facturaInicial]);

  const factura = facturas?.find((f) => f.id === gastoId) ?? null;

  /** Lo escrito, listo para mandar; o el texto del error. */
  const preparar = (): { envio: LineaEntradaFactura[]; at: string } | string => {
    if (!gastoId) return 'Elige la factura.';
    const fecha = new Date(recepcion);
    if (Number.isNaN(fecha.getTime())) return 'Revisa la hora de llegada.';
    if (fecha.getTime() > Date.now() + 5 * 60_000) return 'La hora de llegada no puede ser futura.';
    const envio = prepararLineasEntrada(lineas, stock);
    if (typeof envio === 'string') return envio;
    if (envio.length === 0) return 'Añade al menos un ingrediente.';
    return { envio, at: fecha.toISOString() };
  };

  const verQueCambia = async () => {
    setError(null);
    const p = preparar();
    if (typeof p === 'string') return setError(p);
    setOcupado('vista');
    const { data, error: err } = await registrarEntradaConFactura({ id: solicitud, gastoId, recepcionAt: p.at, lineas: p.envio, notas: null, vista: true });
    setOcupado(null);
    if (err) return setError(err);
    setVista(data?.lineas ?? []);
  };

  const enviar = async (e: FormEvent | null, otraEntrega = false) => {
    e?.preventDefault();
    setError(null);
    const p = preparar();
    if (typeof p === 'string') return setError(p);
    setOcupado('guardar');
    const { data, error: err, codigo } = await registrarEntradaConFactura({
      id: solicitud,
      gastoId,
      recepcionAt: p.at,
      lineas: p.envio,
      notas: notas.trim() || null,
      otraEntrega,
    });
    setOcupado(null);
    if (codigo === 'INVENTARIO_OTRA_ENTREGA') return setPedirOtra(true);
    if (err) return setError(err);
    setHecha(data?.lineas ?? []);
    setPedirOtra(false);
    setVista(null);
    setLineas([lineaEntradaVacia()]);
    setNotas('');
    setRecepcion(aDatetimeLocal(new Date()));
    setSolicitud(nuevoId());
    setFacturas((fs) => fs?.map((f) => (f.id === gastoId ? { ...f, entradas: f.entradas + 1 } : f)) ?? fs);
    onHecha();
  };

  if (stock.length === 0) {
    return <Notice kind="info">Primero hay que encender «Controlar stock» en los ingredientes (Panel → Inventario → Ajustes).</Notice>;
  }

  return (
    <form onSubmit={(e) => enviar(e)} className="max-w-[680px] space-y-4" noValidate>
      {hecha && (
        <div className="rounded-r-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          <p className="flex items-start gap-2 font-semibold">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> Entrada registrada: ya suma al stock.
          </p>
          <ResumenEntrada lineas={hecha} />
        </div>
      )}

      <label className="block text-xs font-semibold text-carbon/75">
        Factura
        {!facturas ? (
          <span className="mt-1 flex h-11 items-center gap-2 text-sm text-carbon/60">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando facturas…
          </span>
        ) : (
          <select
            value={gastoId}
            onChange={(e) => {
              setGastoId(e.target.value);
              setVista(null);
              setPedirOtra(false);
              setHecha(null);
            }}
            className={`${inputClass} mt-1 block`}
          >
            <option value="">— Elegir la factura —</option>
            {facturas.map((f) => (
              <option key={f.id} value={f.id}>
                {etiquetaFactura(f)}
              </option>
            ))}
          </select>
        )}
      </label>
      <p className="-mt-2 text-xs text-carbon/60">
        Salen las facturas de mercancía de los últimos 14 días y las que aún no tienen entrada. ¿No está?{' '}
        <a href={routeHref('/gasto')} className={`font-semibold text-vino hover:underline ${focusRing}`}>
          Regístrala primero en Gastos
        </a>
        .
      </p>
      {factura && factura.entradas > 0 && (
        <Notice kind="info">
          Esta factura ya tiene {factura.entradas === 1 ? 'una entrada' : `${factura.entradas} entradas`}. Si es otra entrega de la misma factura, sigue; si ya se
          apuntó, no la repitas.
        </Notice>
      )}

      <label className="block max-w-xs text-xs font-semibold text-carbon/75">
        Cuándo llegó
        <input type="datetime-local" value={recepcion} max={aDatetimeLocal(new Date())} onChange={(e) => setRecepcion(e.target.value)} className={`${inputClass} mt-1 block`} />
      </label>

      <LineasEntrada
        stock={stock}
        lineas={lineas}
        disabled={ocupado !== null}
        onChange={(ls) => {
          setVista(null);
          setPedirOtra(false);
          setLineas(ls);
        }}
      />

      <label className="block text-xs font-semibold text-carbon/75">
        Notas (opcional)
        <input value={notas} maxLength={300} onChange={(e) => setNotas(e.target.value)} placeholder="Faltó una caja, llegó rota…" className={`${inputClass} mt-1 block`} />
      </label>

      {vista && (
        <div className="rounded-r-md border border-carbon/15 bg-carbon/5 px-3 py-2 text-sm" role="status">
          <p className="font-semibold text-carbon">Esto es lo que pasará:</p>
          <ResumenEntrada lineas={vista} />
        </div>
      )}

      {pedirOtra && (
        <div className="rounded-r-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert">
          <p className="flex items-start gap-2">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            Esta factura ya tiene una entrada. ¿Es otra entrega de la misma factura (por ejemplo, lo que faltó el otro día)?
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={ocupado !== null} onClick={() => enviar(null, true)} className={`btn-vino inline-flex min-h-10 items-center gap-2 px-4 text-sm ${focusRing}`}>
              {ocupado === 'guardar' && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Sí, es otra entrega
            </button>
            <button type="button" onClick={() => setPedirOtra(false)} className={`btn-outline-vino min-h-10 px-4 text-sm ${focusRing}`}>
              No, revisar
            </button>
          </div>
        </div>
      )}

      {error && <Notice kind="error">{error}</Notice>}

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={ocupado !== null} onClick={verQueCambia} className={`btn-outline-vino inline-flex min-h-11 items-center gap-2 px-4 ${focusRing}`}>
          {ocupado === 'vista' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />} Ver qué cambia
        </button>
        <button type="submit" disabled={ocupado !== null || pedirOtra} className={`btn-vino inline-flex min-h-11 items-center gap-2 px-5 ${focusRing}`}>
          {ocupado === 'guardar' && !pedirOtra && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Registrar la entrada
        </button>
      </div>
    </form>
  );
}
