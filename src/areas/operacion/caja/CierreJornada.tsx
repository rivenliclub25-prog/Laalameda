import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, Printer } from 'lucide-react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { METODOS, type Metodo } from '@/areas/operacion/tpv';
import { formatEuros, parseEurosToCents, formatJornada } from '@/plataforma/lib/formato';
import {
  cerrarJornada,
  efectivoEsperado,
  fetchEstadoJornada,
  fetchJornadasSinCerrar,
  fetchPendientesTpv,
  textoDescuadre,
  type Cierre,
  type EstadoJornada,
  type JornadaSinCerrar,
  type PendientesTpv,
  type ResumenCaja,
} from '@/areas/operacion/caja/cierre';
import { dispositivo, useEstadoCola } from '@/plataforma/dispositivo';
import { fetchMovimientos, type MovimientoCaja } from '@/areas/operacion/caja/movimientos';

function hora(iso: string) {
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Hoja del cierre (o del estado de una jornada aún sin cerrar): lo que se imprime y se guarda.
 * Las devoluciones son las hechas ese día; el efectivo esperado es la apertura más el neto en efectivo
 * más los movimientos de caja (C2: entradas − salidas, p. ej. un gasto pagado con la caja).
 */
export function HojaCierre({
  jornada,
  resumen,
  cierre,
  cerradoPor,
  aperturaCentimos,
  movimientosCentimos,
  movimientos,
}: {
  jornada: string;
  resumen: ResumenCaja;
  cierre?: Cierre | null;
  cerradoPor?: string | null;
  /** Sin cierre (vista previa): la apertura de la jornada. Con cierre se usa la guardada. */
  aperturaCentimos?: number | null;
  /** Sin cierre (vista previa): el neto de los movimientos. Con cierre se usa el guardado. */
  movimientosCentimos?: number | null;
  /** La lista de movimientos, si se tiene (vista previa en el TPV). */
  movimientos?: MovimientoCaja[];
}) {
  const apertura = cierre ? (cierre.apertura_centimos ?? null) : (aperturaCentimos ?? null);
  const mov = cierre ? (cierre.movimientos_centimos ?? 0) : (movimientosCentimos ?? 0);
  // Un cierre guardado solo tiene el total: se cargan los movimientos de esa jornada hechos hasta el cierre.
  const [cargados, setCargados] = useState<MovimientoCaja[] | null>(null);
  const jornadaCierre = cierre?.jornada;
  const cerradoAt = cierre?.cerrado_at;
  useEffect(() => {
    if (movimientos || !jornadaCierre || !cerradoAt || mov === 0) return;
    let vivo = true;
    fetchMovimientos(jornadaCierre).then(({ data }) => {
      if (vivo && data) setCargados(data.movimientos.filter((m) => Date.parse(m.at) <= Date.parse(cerradoAt)));
    });
    return () => {
      vivo = false;
    };
  }, [movimientos, jornadaCierre, cerradoAt, mov]);
  const lista = movimientos ?? cargados;
  const descuadre = textoDescuadre(cierre?.descuadre_centimos ?? null);
  const fila = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-3 py-1 ${strong ? 'font-semibold text-carbon' : ''}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  return (
    <div className="text-sm text-carbon/85">
      <p className="text-xs font-semibold uppercase tracking-wider text-carbon/55">La Alameda · Cierre de jornada</p>
      <h3 className="mt-1 font-display text-2xl font-semibold capitalize text-vino">{formatJornada(jornada, true)}</h3>
      {cierre && (
        <p className="mt-1 text-xs text-carbon/60">
          {cierre.version > 1 ? `Versión ${cierre.version} · ` : ''}Cerrado el {new Date(cierre.cerrado_at).toLocaleString('es-ES')}
          {cerradoPor ? ` por ${cerradoPor}` : ''}
        </p>
      )}
      <dl className="mt-3 divide-y divide-carbon/10 border-y border-carbon/15">
        {fila('Ventas', String(resumen.ventas))}
        {(Object.keys(METODOS) as Metodo[]).map((m) => {
          const pm = resumen.por_metodo[m];
          if (!pm.ventas && !pm.devuelto_centimos) return null;
          return (
            <div key={m} className="py-1">
              <div className="flex justify-between gap-3">
                <dt>{METODOS[m]}</dt>
                <dd className="tabular-nums">{formatEuros(pm.neto_centimos)}</dd>
              </div>
              {pm.devuelto_centimos > 0 && (
                <p className="text-xs text-carbon/55">
                  {pm.ventas} ventas · {formatEuros(pm.cobrado_centimos)} cobrado − {formatEuros(pm.devuelto_centimos)} devuelto
                </p>
              )}
            </div>
          );
        })}
        {resumen.eventos && (resumen.eventos.ventas > 0 || resumen.eventos.devuelto_centimos > 0) && (
          <div className="py-1">
            <div className="flex justify-between gap-3">
              <dt>De ello, eventos (incluido arriba)</dt>
              <dd className="tabular-nums">{formatEuros(resumen.eventos.neto_centimos)}</dd>
            </div>
            <p className="text-xs text-carbon/55">
              {(Object.keys(METODOS) as Metodo[])
                .filter((m) => resumen.eventos!.por_metodo[m].ventas || resumen.eventos!.por_metodo[m].devuelto_centimos)
                .map((m) => `${METODOS[m]} ${formatEuros(resumen.eventos!.por_metodo[m].neto_centimos)}`)
                .join(' · ')}
              {' · '}plazos {formatEuros(resumen.eventos.plazos_centimos)}, extras {formatEuros(resumen.eventos.extras_centimos)}
            </p>
          </div>
        )}
        {fila('Cobrado', formatEuros(resumen.cobrado_centimos))}
        {resumen.devuelto_centimos > 0 && fila(`Devoluciones hechas hoy (${resumen.devoluciones})`, `− ${formatEuros(resumen.devuelto_centimos)}`)}
        {fila('Neto', formatEuros(resumen.neto_centimos), true)}
        {resumen.descuentos_centimos > 0 && fila('Ahorro de los clientes en promos', formatEuros(resumen.descuentos_centimos))}
        {resumen.anuladas > 0 && fila(`Líneas anuladas (${resumen.anuladas})`, formatEuros(resumen.anuladas_centimos))}
      </dl>
      <dl className="mt-3 rounded-r-sm bg-piedra-suave/60 px-3 py-2">
        {apertura !== null && fila('Fondo de apertura', formatEuros(apertura))}
        {(apertura !== null || mov !== 0) && fila('+ Efectivo cobrado − devuelto', formatEuros(resumen.por_metodo.efectivo.neto_centimos))}
        {mov !== 0 && fila('± Movimientos de caja', `${mov > 0 ? '+' : '−'} ${formatEuros(Math.abs(mov))}`)}
        {lista && lista.length > 0 && (
          <ul className="pb-1 pl-3 text-xs text-carbon/60">
            {lista.map((m) => (
              <li key={m.id} className="flex justify-between gap-3">
                <span>
                  {hora(m.at)} · {m.motivo}
                  {m.hecho_por_nombre ? ` · ${m.hecho_por_nombre}` : ''}
                </span>
                <span className="tabular-nums">
                  {m.tipo === 'entrada' ? '+' : '−'} {formatEuros(m.importe_centimos)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {fila('Efectivo que debería haber', formatEuros(efectivoEsperado(resumen, apertura, mov)), true)}
        {cierre?.efectivo_contado_centimos !== null && cierre?.efectivo_contado_centimos !== undefined && (
          <>
            {fila('Efectivo contado', formatEuros(cierre.efectivo_contado_centimos))}
            {descuadre && (
              <div className={`flex justify-between gap-3 py-1 font-semibold ${descuadre.className}`}>
                <dt>Descuadre</dt>
                <dd>{descuadre.text}</dd>
              </div>
            )}
          </>
        )}
        {cierre?.fondo_siguiente_centimos !== null && cierre?.fondo_siguiente_centimos !== undefined && (
          <>
            {fila('Se deja de fondo para mañana', formatEuros(cierre.fondo_siguiente_centimos))}
            {cierre.efectivo_contado_centimos !== null &&
              fila('Se retira', formatEuros(cierre.efectivo_contado_centimos - cierre.fondo_siguiente_centimos))}
          </>
        )}
      </dl>
      {cierre?.notas && <p className="mt-2 text-xs italic text-carbon/65">Notas: {cierre.notas}</p>}
    </div>
  );
}

/** Cerrar jornada (TPV y panel): elige la jornada, revisa el resumen, cuenta el efectivo y cierra. */
export function CierreJornadaModal({ onClose, onClosed }: { onClose: () => void; onClosed?: (c: Cierre) => void }) {
  const [jornadas, setJornadas] = useState<JornadaSinCerrar[] | null>(null);
  const [jornada, setJornada] = useState<string | null>(null);
  const [estado, setEstado] = useState<EstadoJornada | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [efectivo, setEfectivo] = useState('');
  const [notas, setNotas] = useState('');
  const [fondo, setFondo] = useState('');
  const [saving, setSaving] = useState(false);
  const [hecho, setHecho] = useState<Cierre | null>(null);
  // F5 (SIN-CONEXION.md): lo pendiente en este ordenador bloquea; lo de otro TPV solo avisa (SC-D6).
  const cola = useEstadoCola();
  const [tpvs, setTpvs] = useState<PendientesTpv[]>([]);

  useEffect(() => {
    fetchPendientesTpv().then(({ data }) => setTpvs(data ?? []));
  }, []);

  useEffect(() => {
    fetchJornadasSinCerrar().then(({ data, error: err }) => {
      if (err || !data) {
        setError(err);
        setLoading(false);
        return;
      }
      setJornadas(data);
      // Por defecto, la jornada más reciente con ventas sin cerrar; si no, la actual.
      const sugerida = data.find((j) => !j.cerrada && j.ventas > 0) ?? data.find((j) => j.actual) ?? data[0];
      setJornada(sugerida?.jornada ?? null);
    });
  }, []);

  const loadEstado = useCallback(async (j: string) => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await fetchEstadoJornada(j);
    setEstado(data);
    // El fondo para mañana propone lo mismo con lo que se abrió.
    if (data?.apertura_centimos !== null && data?.apertura_centimos !== undefined) {
      setFondo(formatEuros(data.apertura_centimos).replace(/\s?€/, ''));
    }
    setError(err);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (jornada) loadEstado(jornada);
  }, [jornada, loadEstado]);

  const contado = parseEurosToCents(efectivo);
  const esperado = estado ? efectivoEsperado(estado.resumen, estado.apertura_centimos, estado.movimientos_centimos) : 0;
  const fondoCents = parseEurosToCents(fondo);
  const preview = typeof contado === 'number' ? textoDescuadre(contado - esperado) : null;
  const mesasAbiertas = (estado?.mesas_abiertas.length ?? 0) > 0;
  const pendientesAqui = cola.pendientes;
  const bloqueada = mesasAbiertas || pendientesAqui > 0;
  // Otro TPV con algo por enviar, o que no habla con el servidor desde hace más de 10 min (en las últimas 24 h).
  const ahora = Date.now();
  const tpvConPendientes = pendientesAqui > 0 ? [] : tpvs.filter((t) => t.pendientes > 0);
  const tpvCallado =
    pendientesAqui > 0 || tpvConPendientes.length > 0
      ? []
      : tpvs.filter((t) => {
          const hace = ahora - Date.parse(t.informado_at);
          return hace > 10 * 60_000 && hace < 24 * 3600_000;
        });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!jornada || !estado || bloqueada) return;
    if (typeof contado !== 'number') {
      setError('Cuenta el efectivo de la caja y escríbelo, por ejemplo 120,50 (0 si está vacía).');
      return;
    }
    if (fondoCents === undefined || (typeof fondoCents === 'number' && fondoCents > contado)) {
      setError('El fondo para mañana tiene que ser un importe que no supere el efectivo contado.');
      return;
    }
    setSaving(true);
    setError(null);
    const { data, error: err } = await cerrarJornada(jornada, contado, notas.trim() || null, fondoCents);
    setSaving(false);
    if (!data) {
      setError(err);
      if (jornada) loadEstado(jornada);
      return;
    }
    setHecho(data);
    onClosed?.(data);
  };

  if (hecho) {
    return (
      <Modal open title="Jornada cerrada" onClose={onClose} maxWidth="560px">
        <div className="mb-4 flex items-center gap-2 font-semibold text-[#1f4a2b]">
          <CheckCircle2 size={20} aria-hidden="true" /> Cierre guardado. Ya no se puede modificar.
        </div>
        <div className="print-area">
          <HojaCierre jornada={hecho.jornada} resumen={hecho.resumen} cierre={hecho} />
        </div>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={() => dispositivo().impresora.area()} className={`btn-outline-vino flex-1 ${focusRing}`}>
            <Printer size={16} aria-hidden="true" /> Imprimir
          </button>
          <button type="button" onClick={onClose} className={`btn-vino flex-1 ${focusRing}`}>
            Hecho
          </button>
        </div>
      </Modal>
    );
  }

  const ultimo = estado?.ultimo_cierre ?? null;
  const cambios =
    !!ultimo &&
    (estado!.ventas_despues_del_cierre !== 0 ||
      estado!.neto_despues_del_cierre_centimos !== 0 ||
      (estado!.movimientos_despues_del_cierre_centimos ?? 0) !== 0);

  return (
    <Modal open title="Cerrar jornada" onClose={onClose} busy={saving} maxWidth="560px">
      {jornadas && jornadas.length > 1 && (
        <div className="mb-4">
          <span id="cierre-jornada" className="mb-2 block text-xs font-semibold text-carbon/70">Jornada</span>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="cierre-jornada">
            {jornadas.map((j) => (
              <button
                key={j.jornada}
                type="button"
                aria-pressed={jornada === j.jornada}
                onClick={() => setJornada(j.jornada)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize ${focusRing} ${
                  jornada === j.jornada ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/75 hover:border-vino'
                }`}
              >
                {formatJornada(j.jornada)}
                {j.actual ? ' (actual)' : ''}
                {!j.cerrada && !j.actual ? ' · sin cerrar' : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-10" role="status">
          <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
          <span className="sr-only">Cargando la jornada…</span>
        </div>
      ) : !estado ? (
        error && <Notice kind="error">{error}</Notice>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="print-area">
            <HojaCierre
              jornada={estado.jornada}
              resumen={estado.resumen}
              aperturaCentimos={estado.apertura_centimos}
              movimientosCentimos={estado.movimientos_centimos}
              movimientos={estado.movimientos}
            />
          </div>

          {mesasAbiertas && (
            <Notice kind="error">Antes de cerrar, cobra o cancela: {estado.mesas_abiertas.join(', ')}.</Notice>
          )}
          {pendientesAqui > 0 && (
            <Notice kind="error">
              Hay {pendientesAqui === 1 ? '1 operación' : `${pendientesAqui} operaciones`} por enviar en este ordenador. Espera a que vuelva
              Internet y se envíen (el indicador de arriba pasa a «En línea») y cierra después.
            </Notice>
          )}
          {tpvConPendientes.map((t) => (
            <Notice key={t.id} kind="info">
              El TPV tenía {t.pendientes === 1 ? '1 operación' : `${t.pendientes} operaciones`} por enviar
              {t.desde_jornada ? ` (desde la jornada ${formatJornada(t.desde_jornada)})` : ''} la última vez que se conectó, a las{' '}
              {hora(t.informado_at)}. Si cierras ahora, lo que envíe llegará después del cierre y tendrás que volver a cerrar.
            </Notice>
          ))}
          {tpvCallado.map((t) => (
            <Notice key={t.id} kind="info">
              El TPV no se conecta desde las {hora(t.informado_at)}. Si está trabajando sin conexión, lo que haga llegará después del cierre.
            </Notice>
          ))}
          {ultimo && !cambios && (
            <Notice kind="info">
              Esta jornada ya se cerró a las {hora(ultimo.cerrado_at)}
              {ultimo.version > 1 ? ` (versión ${ultimo.version})` : ''} y no ha cambiado desde entonces.
            </Notice>
          )}
          {cambios && (
            <Notice kind="info">
              Se cerró a las {hora(ultimo!.cerrado_at)}, pero después ha habido {estado.ventas_despues_del_cierre} venta(s) más (
              {estado.neto_despues_del_cierre_centimos >= 0 ? '+' : '−'}
              {formatEuros(Math.abs(estado.neto_despues_del_cierre_centimos))})
              {(estado.movimientos_despues_del_cierre_centimos ?? 0) !== 0 ? ' o movimientos de caja' : ''}. Vuelve a cerrar para actualizarlo: la versión anterior se conserva.
            </Notice>
          )}

          {!bloqueada && (
            <>
              <div>
                <label htmlFor="cierre-efectivo" className="mb-1 block text-sm font-semibold text-carbon/85">
                  Efectivo contado en la caja
                </label>
                <div className="flex items-center overflow-hidden rounded-r-sm border border-carbon/25 bg-white focus-within:border-vino">
                  <input
                    id="cierre-efectivo"
                    value={efectivo}
                    onChange={(e) => setEfectivo(e.target.value)}
                    inputMode="decimal"
                    placeholder={formatEuros(esperado).replace(/\s?€/, '')}
                    className="min-w-0 flex-1 px-3 py-2.5 text-base outline-none"
                  />
                  <span className="px-3 text-carbon/60" aria-hidden="true">€</span>
                </div>
                {preview && <p className={`mt-1 text-sm font-semibold ${preview.className}`}>{preview.text}</p>}
              </div>
              <div>
                <label htmlFor="cierre-fondo" className="mb-1 block text-sm font-semibold text-carbon/85">
                  Se deja de fondo para mañana
                </label>
                <div className="flex items-center overflow-hidden rounded-r-sm border border-carbon/25 bg-white focus-within:border-vino">
                  <input
                    id="cierre-fondo"
                    value={fondo}
                    onChange={(e) => setFondo(e.target.value)}
                    inputMode="decimal"
                    placeholder="0,00"
                    aria-describedby="cierre-fondo-ayuda"
                    className="min-w-0 flex-1 px-3 py-2.5 text-base outline-none"
                  />
                  <span className="px-3 text-carbon/60" aria-hidden="true">€</span>
                </div>
                <p id="cierre-fondo-ayuda" className="mt-1 text-xs text-carbon/55">
                  {typeof contado === 'number' && typeof fondoCents === 'number' && fondoCents <= contado
                    ? `Se retiran ${formatEuros(contado - fondoCents)}. `
                    : ''}
                  Mañana, al iniciar la caja, se propondrá este importe.
                </p>
              </div>
              <div>
                <label htmlFor="cierre-notas" className="mb-1 block text-sm font-semibold text-carbon/85">Notas (opcional)</label>
                <textarea
                  id="cierre-notas"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  maxLength={500}
                  rows={2}
                  className="w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2 text-base outline-none focus:border-vino sm:text-sm"
                />
              </div>
              {error && <Notice kind="error">{error}</Notice>}
              <SubmitButton loading={saving} loadingText="Cerrando…">
                {ultimo ? 'Volver a cerrar la jornada' : 'Cerrar la jornada'}
              </SubmitButton>
              <p className="text-xs text-carbon/55">El cierre queda guardado y no se puede modificar. El TPV sigue funcionando.</p>
            </>
          )}
        </form>
      )}
    </Modal>
  );
}
