import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Calculator, Loader2 } from 'lucide-react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { formatEuros, formatJornada, parseEurosToCents } from '@/plataforma/lib/formato';
import {
  BILLETES_Y_MONEDAS,
  abrirCaja,
  corregirApertura,
  fetchEstadoCaja,
  type EstadoCaja,
} from '@/areas/operacion/caja/apertura';

const textoPieza = (c: number) => (c >= 100 ? `${c / 100} €` : `${c} cént.`);
const sinEuro = (c: number) => formatEuros(c).replace(/\s?€/, '');

/**
 * Ventana «Iniciar caja» (C1): cuánto efectivo hay al empezar la jornada. Propone el fondo que se dejó en
 * el último cierre y pide una nota si no coincide. Con `corregir`, un admin corrige una apertura hecha.
 */
export function AbrirCajaModal({
  estadoInicial,
  corregir = false,
  porVenta = false,
  sinConexion,
  onClose,
  onHecho,
}: {
  estadoInicial?: EstadoCaja | null;
  /** Admin: corregir la apertura de la jornada de `estadoInicial`. */
  corregir?: boolean;
  /** Sale porque alguien intenta vender: se explica arriba. */
  porVenta?: boolean;
  /**
   * Sin red (SIN-CONEXION.md, F3): en vez de llamar al servidor, guarda la apertura en la cola del
   * ordenador. Devuelve el estado nuevo o el error.
   */
  sinConexion?: (
    efectivo: number,
    desglose: Record<string, number> | null,
    notas: string | null
  ) => Promise<{ estado: EstadoCaja | null; error: string | null }>;
  onClose: () => void;
  onHecho: (estado: EstadoCaja) => void;
}) {
  const [estado, setEstado] = useState<EstadoCaja | null>(estadoInicial ?? null);
  const [loading, setLoading] = useState(!estadoInicial);
  const [importe, setImporte] = useState('');
  const [contando, setContando] = useState(false);
  const [piezas, setPiezas] = useState<Record<number, string>>({});
  const [notas, setNotas] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (estadoInicial) return;
    fetchEstadoCaja().then(({ data, error: err }) => {
      setEstado(data);
      setError(err);
      setLoading(false);
    });
  }, [estadoInicial]);

  // El importe propuesto: al abrir, el fondo del último cierre; al corregir, lo que se abrió.
  useEffect(() => {
    if (!estado) return;
    const propuesto = corregir ? estado.apertura?.efectivo_centimos : estado.fondo_propuesto_centimos;
    if (propuesto !== null && propuesto !== undefined) setImporte(sinEuro(propuesto));
  }, [estado, corregir]);

  const totalPiezas = useMemo(
    () => BILLETES_Y_MONEDAS.reduce((s, c) => s + c * (Number.parseInt(piezas[c] ?? '', 10) || 0), 0),
    [piezas]
  );

  const usarRecuento = (nuevas: Record<number, string>) => {
    setPiezas(nuevas);
    const total = BILLETES_Y_MONEDAS.reduce((s, c) => s + c * (Number.parseInt(nuevas[c] ?? '', 10) || 0), 0);
    setImporte(sinEuro(total));
  };

  const efectivo = parseEurosToCents(importe);
  const fondo = estado?.fondo_propuesto_centimos ?? null;
  const difiere = !corregir && fondo !== null && typeof efectivo === 'number' && efectivo !== fondo;
  const notaObligatoria = corregir || difiere;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!estado) return;
    if (typeof efectivo !== 'number') {
      setError('Escribe el efectivo que hay en la caja, por ejemplo 150 o 150,50 (0 si está vacía).');
      return;
    }
    if (notaObligatoria && !notas.trim()) {
      setError(corregir ? 'Indica el motivo de la corrección.' : 'Explica en la nota por qué no coincide con el fondo que se dejó.');
      return;
    }
    const desglose = contando && totalPiezas === efectivo
      ? Object.fromEntries(BILLETES_Y_MONEDAS.filter((c) => Number.parseInt(piezas[c] ?? '', 10) > 0).map((c) => [String(c), Number.parseInt(piezas[c], 10)]))
      : null;
    setSaving(true);
    setError(null);
    if (sinConexion && !corregir) {
      const r = await sinConexion(efectivo, desglose, notas.trim() || null);
      setSaving(false);
      if (r.estado) onHecho(r.estado);
      else setError(r.error);
      return;
    }
    const { data, error: err } = corregir
      ? await corregirApertura(estado.jornada, efectivo, notas.trim())
      : await abrirCaja(efectivo, desglose, notas.trim() || null);
    setSaving(false);
    if (!data) {
      setError(err);
      // Otro camarero la abrió a la vez: se recoge su apertura y se sigue.
      if (!corregir) {
        const { data: ahora } = await fetchEstadoCaja();
        if (ahora?.abierta) onHecho(ahora);
      }
      return;
    }
    onHecho(data);
  };

  return (
    <Modal open title={corregir ? 'Corregir la apertura de caja' : 'Iniciar caja'} onClose={onClose} busy={saving} maxWidth="520px">
      {loading ? (
        <div className="flex justify-center py-10" role="status">
          <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
          <span className="sr-only">Cargando la caja…</span>
        </div>
      ) : !estado ? (
        error && <Notice kind="error">{error}</Notice>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <p className="text-sm text-carbon/75">
            {porVenta && <strong className="block text-vino">Antes de la primera venta del día hay que iniciar la caja.</strong>}
            {sinConexion && (
              <strong className="block text-[#9b2c2c]">Sin conexión: se guarda en este ordenador y se envía sola cuando vuelva Internet.</strong>
            )}
            Jornada del <span className="capitalize">{formatJornada(estado.jornada)}</span>.{' '}
            {corregir
              ? `Se abrió con ${formatEuros(estado.apertura?.efectivo_centimos ?? 0)}. La versión anterior se conserva.`
              : 'Cuenta el efectivo que hay en la caja antes de empezar.'}
          </p>

          {!corregir && fondo !== null && (
            <p className="rounded-r-sm bg-piedra-suave/60 px-3 py-2 text-sm text-carbon/80">
              En el último cierre se dejaron <strong>{formatEuros(fondo)}</strong> de fondo
              {estado.fondo_jornada ? <> ({formatJornada(estado.fondo_jornada)})</> : null}.
            </p>
          )}

          <div>
            <label htmlFor="caja-efectivo" className="mb-1 block text-sm font-semibold text-carbon/85">
              Efectivo en la caja
            </label>
            <div className="flex items-center overflow-hidden rounded-r-sm border border-carbon/25 bg-white focus-within:border-vino">
              <input
                id="caja-efectivo"
                value={importe}
                onChange={(e) => {
                  setImporte(e.target.value);
                  setContando(false);
                }}
                inputMode="decimal"
                placeholder="0,00"
                className="min-w-0 flex-1 px-3 py-3 text-lg font-semibold tabular-nums outline-none"
              />
              <span className="px-3 text-carbon/60" aria-hidden="true">€</span>
            </div>
            {difiere && (
              <p className="mt-1 text-sm font-semibold text-[#7a4e00]" role="status">
                {efectivo! > fondo! ? `Hay ${formatEuros(efectivo! - fondo!)} más` : `Faltan ${formatEuros(fondo! - efectivo!)}`} que en el último cierre.
              </p>
            )}
          </div>

          <div>
            <button
              type="button"
              onClick={() => setContando((v) => !v)}
              aria-expanded={contando}
              className={`inline-flex items-center gap-1.5 rounded-r-sm text-sm font-semibold text-vino hover:underline ${focusRing}`}
            >
              <Calculator size={16} aria-hidden="true" /> {contando ? 'Ocultar el recuento' : 'Contar por billetes y monedas'}
            </button>
            {contando && (
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-r-sm border border-piedra/50 bg-white p-3 sm:grid-cols-3">
                {BILLETES_Y_MONEDAS.map((c) => (
                  <label key={c} className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-carbon/75">{textoPieza(c)} ×</span>
                    <input
                      value={piezas[c] ?? ''}
                      onChange={(e) => usarRecuento({ ...piezas, [c]: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                      inputMode="numeric"
                      aria-label={`Cantidad de ${textoPieza(c)}`}
                      className="w-14 rounded-r-sm border border-carbon/25 px-2 py-1 text-right tabular-nums outline-none focus:border-vino"
                    />
                  </label>
                ))}
                <p className="col-span-full mt-1 flex justify-between border-t border-carbon/10 pt-2 text-sm font-semibold">
                  <span>Total contado</span>
                  <span className="tabular-nums">{formatEuros(totalPiezas)}</span>
                </p>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="caja-notas" className="mb-1 block text-sm font-semibold text-carbon/85">
              {corregir ? 'Motivo de la corrección' : notaObligatoria ? 'Nota (obligatoria: ¿por qué no coincide?)' : 'Nota (opcional)'}
            </label>
            <textarea
              id="caja-notas"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              maxLength={500}
              rows={2}
              className="w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2 text-base outline-none focus:border-vino sm:text-sm"
            />
          </div>

          {error && <Notice kind="error">{error}</Notice>}
          <SubmitButton loading={saving} loadingText={corregir ? 'Corrigiendo…' : 'Iniciando…'}>
            {corregir ? 'Guardar la corrección' : typeof efectivo === 'number' ? `Iniciar caja con ${formatEuros(efectivo)}` : 'Iniciar caja'}
          </SubmitButton>
        </form>
      )}
    </Modal>
  );
}
