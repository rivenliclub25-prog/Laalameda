import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Loader2, Receipt } from 'lucide-react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { formatEuros, parseEurosToCents } from '@/plataforma/lib/formato';
import { routeHref } from '@/plataforma/app/router';
import {
  MOTIVOS_MOVIMIENTO,
  fetchMovimientos,
  nuevoIdMovimiento,
  registrarMovimiento,
  type MotivoMovimiento,
  type MovimientosJornada,
  type TipoMovimiento,
} from '@/areas/operacion/caja/movimientos';

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** Para qué se mete o se saca (C-D5). «Pagar un gasto» no está aquí: abre el formulario de gasto con foto. */
const MOTIVOS: Record<TipoMovimiento, Exclude<MotivoMovimiento, 'gasto'>[]> = {
  entrada: ['cambio', 'otro'],
  salida: ['caja_fuerte', 'otro'],
};

/**
 * «Efectivo» en el TPV (CAJA.md, C2): meter o sacar efectivo con motivo, y los movimientos del día.
 * «Sacar → Pagar un gasto» navega a #/gasto?origen=caja: el formulario de Gastos crea el gasto con su
 * foto y la salida de caja a la vez (GASTOS.md, G-D2). Este módulo no importa nada de Gastos.
 */
export function MovimientoCajaModal({ onClose }: { onClose: () => void }) {
  const [tipo, setTipo] = useState<TipoMovimiento | null>(null);
  const [motivoTipo, setMotivoTipo] = useState<Exclude<MotivoMovimiento, 'gasto'> | null>(null);
  const [importe, setImporte] = useState('');
  const [motivo, setMotivo] = useState('');
  const [requestId, setRequestId] = useState(nuevoIdMovimiento);
  const [lista, setLista] = useState<MovimientosJornada | null>(null);
  const [cargando, setCargando] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  useEffect(() => {
    fetchMovimientos().then(({ data, error: err }) => {
      setLista(data);
      if (err) setError(err);
      setCargando(false);
    });
  }, []);

  const cents = parseEurosToCents(importe);

  const elegirTipo = (t: TipoMovimiento) => {
    setTipo(t);
    setMotivoTipo(null);
    setError(null);
    setHecho(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!tipo || !motivoTipo) return;
    if (typeof cents !== 'number' || cents <= 0) {
      setError('Escribe el importe, por ejemplo 20 o 20,50.');
      return;
    }
    const texto = motivo.trim() || (motivoTipo === 'otro' ? '' : MOTIVOS_MOVIMIENTO[motivoTipo]);
    if (!texto) {
      setError('Explica el motivo.');
      return;
    }
    setSaving(true);
    setError(null);
    const { data, error: err } = await registrarMovimiento(tipo, motivoTipo, cents, texto, requestId);
    setSaving(false);
    if (!data) {
      setError(err);
      return;
    }
    setLista(data);
    setHecho(`${tipo === 'entrada' ? 'Entrada' : 'Salida'} de ${formatEuros(cents)} apuntada.`);
    setTipo(null);
    setMotivoTipo(null);
    setImporte('');
    setMotivo('');
    setRequestId(nuevoIdMovimiento());
  };

  const boton = (activo: boolean) =>
    `flex flex-1 items-center justify-center gap-2 rounded-r-sm border px-3 py-3 text-sm font-semibold ${focusRing} ${
      activo ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/80 hover:border-vino hover:text-vino'
    }`;

  return (
    <Modal open title="Efectivo de la caja" onClose={onClose} busy={saving} maxWidth="520px">
      <div className="space-y-4">
        <div className="flex gap-2">
          <button type="button" aria-pressed={tipo === 'entrada'} onClick={() => elegirTipo('entrada')} className={boton(tipo === 'entrada')}>
            <ArrowDownToLine size={18} aria-hidden="true" /> Meter efectivo
          </button>
          <button type="button" aria-pressed={tipo === 'salida'} onClick={() => elegirTipo('salida')} className={boton(tipo === 'salida')}>
            <ArrowUpFromLine size={18} aria-hidden="true" /> Sacar efectivo
          </button>
        </div>

        {tipo && (
          <form onSubmit={handleSubmit} noValidate className="space-y-3">
            <div>
              <span id="mov-para" className="mb-1.5 block text-sm font-semibold text-carbon/85">
                {tipo === 'entrada' ? '¿Para qué?' : '¿Para qué lo sacas?'}
              </span>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="mov-para">
                {tipo === 'salida' && (
                  <a
                    href={routeHref('/gasto', { origen: 'caja' })}
                    className={`inline-flex items-center gap-1.5 rounded-full border border-vino bg-vino/5 px-3.5 py-2 text-sm font-semibold text-vino hover:bg-vino/10 ${focusRing}`}
                  >
                    <Receipt size={16} aria-hidden="true" /> Pagar un gasto (con foto)
                  </a>
                )}
                {MOTIVOS[tipo].map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={motivoTipo === m}
                    onClick={() => setMotivoTipo(m)}
                    className={`rounded-full border px-3.5 py-2 text-sm font-semibold ${focusRing} ${
                      motivoTipo === m ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/80 hover:border-vino'
                    }`}
                  >
                    {m === 'caja_fuerte' ? 'Retirar a la caja fuerte' : MOTIVOS_MOVIMIENTO[m]}
                  </button>
                ))}
              </div>
              {tipo === 'salida' && (
                <p className="mt-1 text-xs text-carbon/60">Si pagas a un proveedor, usa «Pagar un gasto»: guarda la factura y la salida a la vez.</p>
              )}
            </div>

            {motivoTipo && (
              <>
                <div>
                  <label htmlFor="mov-importe" className="mb-1 block text-sm font-semibold text-carbon/85">Importe</label>
                  <div className="flex items-center overflow-hidden rounded-r-sm border border-carbon/25 bg-white focus-within:border-vino">
                    <input
                      id="mov-importe"
                      value={importe}
                      onChange={(e) => setImporte(e.target.value)}
                      inputMode="decimal"
                      placeholder="0,00"
                      autoFocus
                      className="min-w-0 flex-1 px-3 py-3 text-lg font-semibold tabular-nums outline-none"
                    />
                    <span className="px-3 text-carbon/60" aria-hidden="true">€</span>
                  </div>
                </div>
                <div>
                  <label htmlFor="mov-motivo" className="mb-1 block text-sm font-semibold text-carbon/85">
                    Motivo {motivoTipo === 'otro' ? '(obligatorio)' : '(opcional)'}
                  </label>
                  <input
                    id="mov-motivo"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    maxLength={300}
                    className="w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino sm:text-sm"
                  />
                </div>
                <SubmitButton loading={saving} loadingText="Apuntando…">
                  {tipo === 'entrada' ? 'Meter' : 'Sacar'}
                  {typeof cents === 'number' && cents > 0 ? ` ${formatEuros(cents)}` : ''}
                </SubmitButton>
              </>
            )}
          </form>
        )}

        {error && <Notice kind="error">{error}</Notice>}
        {hecho && <Notice kind="success">{hecho}</Notice>}

        <section aria-labelledby="mov-hoy" className="border-t border-carbon/10 pt-3">
          <h3 id="mov-hoy" className="mb-2 text-sm font-semibold text-carbon/85">Movimientos de hoy</h3>
          {cargando ? (
            <Loader2 size={20} className="animate-spin text-vino" aria-label="Cargando" />
          ) : !lista || lista.movimientos.length === 0 ? (
            <p className="text-sm text-carbon/60">Ninguno todavía.</p>
          ) : (
            <>
              <ul className="divide-y divide-carbon/10 text-sm">
                {lista.movimientos.map((m) => (
                  <li key={m.id} className="flex justify-between gap-3 py-1.5">
                    <span className="min-w-0">
                      <span className="text-carbon/60">{hora(m.at)}</span> · {m.motivo}
                      {m.hecho_por_nombre ? <span className="text-carbon/55"> · {m.hecho_por_nombre}</span> : null}
                    </span>
                    <span className={`shrink-0 font-semibold tabular-nums ${m.tipo === 'entrada' ? 'text-[#1f4a2b]' : 'text-vino'}`}>
                      {m.tipo === 'entrada' ? '+' : '−'} {formatEuros(m.importe_centimos)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 flex justify-between border-t border-carbon/10 pt-2 text-sm font-semibold">
                <span>Total movimientos</span>
                <span className="tabular-nums">
                  {lista.neto_centimos >= 0 ? '+' : '−'} {formatEuros(Math.abs(lista.neto_centimos))}
                </span>
              </p>
            </>
          )}
        </section>
      </div>
    </Modal>
  );
}
