import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, FileText, Loader2, Plus, Trash2 } from 'lucide-react';
import { Modal } from '@/plataforma/ui/Modal';
import { routeHref } from '@/plataforma/app/router';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, formatJornada, isoDate, parseEurosToCents } from '@/plataforma/lib/formato';
import {
  anularGasto,
  corregirGasto,
  enlacesTemporales,
  fetchGasto,
  marcarPagado,
  pagarPendienteConCaja,
  repartirGasto,
} from '@/areas/gestion/gastos/api';
import { faltaPorRepartir } from '@/areas/gestion/gastos/logica';
import {
  DOCUMENTOS,
  DOCUMENTOS_FORMULARIO,
  ESTADOS,
  METODOS_PAGO,
  ORIGENES,
  ZONAS,
  type Documento,
  type Gasto,
  type MetodoPago,
  type OpcionesGasto,
  type Zona,
} from '@/areas/gestion/gastos/types';

type Accion = null | 'repartir' | 'corregir' | 'pagar' | 'anular';

const inputClass = 'w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 py-2 text-sm outline-none focus:border-vino';
const sinEuro = (c: number) => formatEuros(c).replace(/\s?€/, '');
const EVENTOS: Record<string, string> = { creado: 'Registrado', repartido: 'Repartido', corregido: 'Corregido', pagado: 'Marcado como pagado', anulado: 'Anulado' };

interface LineaEditable {
  clave: string;
  categoria_id: string;
  zona: Zona | '';
  descripcion: string;
  importe: string;
}

/** Detalle de un gasto (GASTOS.md §6): la foto grande junto a los datos para repartir, corregir, pagar o anular. */
export function DetalleGasto({
  gastoId,
  opciones,
  onClose,
  onCambiado,
}: {
  gastoId: string;
  opciones: OpcionesGasto;
  onClose: () => void;
  onCambiado: (g: Gasto) => void;
}) {
  const [gasto, setGasto] = useState<Gasto | null>(null);
  const [enlaces, setEnlaces] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [accion, setAccion] = useState<Accion>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchGasto(gastoId).then(async ({ data, error: err }) => {
      setGasto(data);
      setError(err);
      if (data) setEnlaces(await enlacesTemporales(data.archivos.map((a) => a.ruta)));
    });
  }, [gastoId]);

  const aplicar = (g: Gasto | null, err: string | null) => {
    setSaving(false);
    if (!g) {
      setError(err);
      return;
    }
    setGasto(g);
    setError(null);
    setAccion(null);
    onCambiado(g);
  };

  return (
    <Modal open title="Gasto" onClose={onClose} busy={saving} maxWidth="960px">
      {!gasto ? (
        error ? (
          <Notice kind="error">{error}</Notice>
        ) : (
          <div className="flex justify-center py-10" role="status">
            <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
            <span className="sr-only">Cargando el gasto…</span>
          </div>
        )
      ) : (
        <div className="grid gap-5 md:grid-cols-[1fr_1fr]">
          {/* La foto, grande */}
          <div className="space-y-2">
            {gasto.archivos.map((a, i) =>
              a.tipo === 'application/pdf' ? (
                <a
                  key={a.ruta}
                  href={enlaces[a.ruta]}
                  target="_blank"
                  rel="noreferrer"
                  className={`flex items-center gap-2 rounded-r-sm border border-carbon/20 bg-white p-3 text-sm font-semibold text-vino ${focusRing}`}
                >
                  <FileText size={20} aria-hidden="true" /> Abrir el PDF {gasto.archivos.length > 1 ? i + 1 : ''} <ExternalLink size={14} aria-hidden="true" />
                </a>
              ) : gasto.documento === 'nomina' ? (
                <a
                  key={a.ruta}
                  href={enlaces[a.ruta]}
                  target="_blank"
                  rel="noreferrer"
                  className={`flex items-center gap-2 rounded-r-sm border border-carbon/20 bg-white p-3 text-sm font-semibold text-vino ${focusRing}`}
                >
                  <FileText size={20} aria-hidden="true" /> Ver el recibo {gasto.archivos.length > 1 ? i + 1 : ''} (datos personales) <ExternalLink size={14} aria-hidden="true" />
                </a>
              ) : enlaces[a.ruta] ? (
                <a key={a.ruta} href={enlaces[a.ruta]} target="_blank" rel="noreferrer" className={`block ${focusRing}`}>
                  <img src={enlaces[a.ruta]} alt={`Justificante ${i + 1} de ${gasto.proveedor}`} className="w-full rounded-r-sm border border-carbon/15 bg-white" />
                </a>
              ) : (
                <div key={a.ruta} className="flex h-48 items-center justify-center rounded-r-sm border border-carbon/15 bg-piedra-suave/50 text-sm text-carbon/60">
                  Cargando la foto…
                </div>
              )
            )}
            <p className="text-xs text-carbon/55">Toca la foto para verla a tamaño completo. Los enlaces valen una hora.</p>
          </div>

          {/* Los datos */}
          <div className="space-y-4 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-carbon/55">
                {DOCUMENTOS[gasto.documento]} {gasto.numero ? `· nº ${gasto.numero}` : ''}
                {gasto.nomina_mes ? `· ${new Date(`${gasto.nomina_mes}T12:00:00`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}` : ''}
              </p>
              <h3 className="font-display text-2xl font-semibold text-vino">{gasto.proveedor}</h3>
              <p className="text-carbon/70">
                <span className="capitalize">{formatJornada(gasto.fecha, true)}</span> · <strong className="text-carbon">{formatEuros(gasto.total_centimos)}</strong>
                {gasto.iva_centimos !== null ? ` (IVA ${formatEuros(gasto.iva_centimos)})` : ''}
              </p>
              <p className="mt-1 flex flex-wrap gap-1.5">
                <Etiqueta tono={gasto.estado === 'anulado' ? 'mal' : gasto.estado === 'por_repartir' ? 'aviso' : 'bien'}>{ESTADOS[gasto.estado]}</Etiqueta>
                <Etiqueta tono={gasto.metodo_pago === 'pendiente' ? 'aviso' : 'neutro'}>{METODOS_PAGO[gasto.metodo_pago]}</Etiqueta>
                {gasto.origen === 'respaldo' && <Etiqueta tono="neutro">{ORIGENES.respaldo}</Etiqueta>}
                {gasto.caja_jornada && <Etiqueta tono="neutro">Salida de caja del {formatJornada(gasto.caja_jornada)}</Etiqueta>}
                {gasto.es_mercancia && gasto.estado !== 'anulado' && (
                  <Etiqueta tono={gasto.entradas ? 'bien' : 'aviso'}>
                    {gasto.entradas ? (gasto.entradas === 1 ? 'Con entrada en inventario' : `Con ${gasto.entradas} entradas en inventario`) : 'Sin entrada en inventario'}
                  </Etiqueta>
                )}
              </p>
              {gasto.concepto && <p className="mt-1 text-carbon/75">{gasto.concepto}</p>}
              {gasto.notas && <p className="mt-1 italic text-carbon/65">Notas: {gasto.notas}</p>}
              {gasto.motivo_anulacion && <p className="mt-1 font-semibold text-vino">Anulado: {gasto.motivo_anulacion}</p>}
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold text-carbon/70">Líneas</p>
              <ul className="divide-y divide-carbon/10 rounded-r-sm border border-carbon/15 bg-white">
                {gasto.lineas.map((l) => (
                  <li key={l.id} className="flex justify-between gap-3 px-3 py-1.5">
                    <span>
                      {l.categoria} · <span className="text-carbon/60">{ZONAS[l.zona]}</span>
                      {l.descripcion ? <span className="text-carbon/60"> · {l.descripcion}</span> : null}
                      {l.horas && !l.descripcion ? <span className="text-carbon/60"> · {String(l.horas).replace('.', ',')} h</span> : null}
                    </span>
                    <span className="tabular-nums">{l.importe_centimos === null ? '—' : formatEuros(l.importe_centimos)}</span>
                  </li>
                ))}
              </ul>
              {gasto.estado === 'por_repartir' && (
                <p className="mt-1 text-xs font-semibold text-[#7a4e00]">Faltan {formatEuros(faltaPorRepartir(gasto))} por repartir.</p>
              )}
            </div>

            {gasto.estado !== 'anulado' && accion === null && (
              <div className="flex flex-wrap gap-2">
                {gasto.documento !== 'nomina' && (
                  <button type="button" onClick={() => setAccion('repartir')} className={`btn-vino px-4 py-2 text-sm ${focusRing}`}>
                    {gasto.estado === 'por_repartir' ? 'Repartir' : 'Cambiar el reparto'}
                  </button>
                )}
                {gasto.metodo_pago === 'pendiente' && (
                  <button type="button" onClick={() => setAccion('pagar')} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
                    Marcar como pagado
                  </button>
                )}
                {gasto.es_mercancia && (
                  <a href={routeHref('/inventario', { factura: gasto.id })} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
                    {gasto.entradas ? 'Sumar otra entrega al inventario' : 'Sumar al inventario'}
                  </a>
                )}
                <button type="button" onClick={() => setAccion('corregir')} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
                  Corregir datos
                </button>
                <button type="button" onClick={() => setAccion('anular')} className={`rounded-full px-4 py-2 text-sm font-semibold text-vino hover:underline ${focusRing}`}>
                  Anular
                </button>
              </div>
            )}

            {accion === 'repartir' && (
              <Repartir gasto={gasto} opciones={opciones} saving={saving} onCancel={() => setAccion(null)}
                onGuardar={async (lineas) => {
                  setSaving(true);
                  const r = await repartirGasto(gasto.id, lineas);
                  aplicar(r.data, r.error);
                }}
              />
            )}
            {accion === 'pagar' && (
              <Pagar saving={saving} respaldo={gasto.origen === 'respaldo'} total={gasto.total_centimos} onCancel={() => setAccion(null)}
                onGuardar={async (metodo, fecha) => {
                  setSaving(true);
                  // Con el efectivo de la caja: salida de caja en la jornada de hoy (GASTOS.md, G-D2).
                  const r = metodo === 'efectivo_caja' ? await pagarPendienteConCaja(gasto.id) : await marcarPagado(gasto.id, metodo, fecha);
                  aplicar(r.data, r.error);
                }}
              />
            )}
            {accion === 'corregir' && (
              <Corregir gasto={gasto} opciones={opciones} saving={saving} onCancel={() => setAccion(null)}
                onGuardar={async (datos) => {
                  setSaving(true);
                  const r = await corregirGasto(gasto.id, datos);
                  aplicar(r.data, r.error);
                }}
              />
            )}
            {accion === 'anular' && (
              <Anular saving={saving} pagadoConCaja={gasto.metodo_pago === 'efectivo_caja'} conEntrada={Boolean(gasto.entradas)} onCancel={() => setAccion(null)}
                onGuardar={async (motivo) => {
                  setSaving(true);
                  const r = await anularGasto(gasto.id, motivo);
                  aplicar(r.data, r.error);
                }}
              />
            )}

            {error && <Notice kind="error">{error}</Notice>}

            {gasto.eventos && gasto.eventos.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold text-carbon/70">Historial</p>
                <ul className="space-y-0.5 text-xs text-carbon/65">
                  {gasto.eventos.map((e, i) => (
                    <li key={i}>
                      {new Date(e.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })} · {EVENTOS[e.tipo] ?? e.tipo}
                      {e.actor_nombre ? ` · ${e.actor_nombre}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Etiqueta({ tono, children }: { tono: 'bien' | 'aviso' | 'mal' | 'neutro'; children: ReactNode }) {
  const cls = {
    bien: 'bg-[#e6f0e8] text-[#1f4a2b]',
    aviso: 'bg-[#fbefd5] text-[#7a4e00]',
    mal: 'bg-vino/10 text-vino',
    neutro: 'bg-piedra-suave text-carbon/75',
  }[tono];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}

function Botones({ saving, onCancel, texto }: { saving: boolean; onCancel: () => void; texto: string }) {
  return (
    <div className="flex gap-2">
      <button type="submit" disabled={saving} className={`btn-vino flex-1 py-2 text-sm disabled:opacity-70 ${focusRing}`}>
        {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null} {texto}
      </button>
      <button type="button" onClick={onCancel} disabled={saving} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
        Cancelar
      </button>
    </div>
  );
}

function Repartir({
  gasto,
  opciones,
  saving,
  onCancel,
  onGuardar,
}: {
  gasto: Gasto;
  opciones: OpcionesGasto;
  saving: boolean;
  onCancel: () => void;
  onGuardar: (lineas: { categoria_id: string; zona: Zona; descripcion: string | null; importe_centimos: number }[]) => void;
}) {
  const [lineas, setLineas] = useState<LineaEditable[]>(() =>
    gasto.lineas.map((l, i) => ({
      clave: String(i),
      categoria_id: l.categoria_id,
      zona: l.zona,
      descripcion: l.descripcion ?? '',
      importe: l.importe_centimos === null ? (gasto.lineas.length === 1 ? sinEuro(gasto.total_centimos) : '') : sinEuro(l.importe_centimos),
    }))
  );
  const [aviso, setAviso] = useState<string | null>(null);
  const porId = useMemo(() => new Map(opciones.categorias.map((c) => [c.id, c])), [opciones]);
  const suma = lineas.reduce((s, l) => s + (parseEurosToCents(l.importe) ?? 0), 0);
  const falta = gasto.total_centimos - suma;

  const cambiar = (clave: string, cambios: Partial<LineaEditable>) => setLineas((prev) => prev.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)));

  return (
    <form
      className="space-y-2 rounded-r-sm border border-piedra/60 bg-piedra-suave/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (lineas.some((l) => !l.categoria_id || !l.zona || typeof parseEurosToCents(l.importe) !== 'number')) {
          setAviso('Cada línea necesita categoría, zona e importe.');
          return;
        }
        if (falta !== 0) {
          setAviso(falta > 0 ? `Faltan ${formatEuros(falta)} por repartir.` : `Te pasas en ${formatEuros(-falta)}.`);
          return;
        }
        onGuardar(
          lineas.map((l) => ({
            categoria_id: l.categoria_id,
            zona: l.zona as Zona,
            descripcion: l.descripcion.trim() || null,
            importe_centimos: parseEurosToCents(l.importe) as number,
          }))
        );
      }}
    >
      <p className="text-xs font-semibold text-carbon/70">Reparte el total ({formatEuros(gasto.total_centimos)}) entre las líneas</p>
      {lineas.map((l) => (
        <div key={l.clave} className="grid grid-cols-[1fr_auto] gap-1.5 border-b border-carbon/10 pb-2 sm:grid-cols-[1.3fr_0.8fr_1fr_0.7fr_auto]">
          <select
            aria-label="Categoría"
            value={l.categoria_id}
            onChange={(e) => cambiar(l.clave, { categoria_id: e.target.value, zona: porId.get(e.target.value)?.zona_defecto ?? l.zona })}
            className={inputClass}
          >
            <option value="">Categoría…</option>
            {opciones.tipos.map((t) => (
              <optgroup key={t.id} label={t.nombre}>
                {opciones.categorias
                  .filter((c) => c.tipo_id === t.id && (c.activa || c.id === l.categoria_id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          <select aria-label="Zona" value={l.zona} onChange={(e) => cambiar(l.clave, { zona: e.target.value as Zona })} className={inputClass}>
            <option value="">Zona…</option>
            {(Object.keys(ZONAS) as Zona[]).map((z) => (
              <option key={z} value={z}>
                {ZONAS[z]}
              </option>
            ))}
          </select>
          <input aria-label="Descripción" placeholder="Descripción (opcional)" value={l.descripcion} maxLength={200} onChange={(e) => cambiar(l.clave, { descripcion: e.target.value })} className={inputClass} />
          <input aria-label="Importe" placeholder="0,00" inputMode="decimal" value={l.importe} onChange={(e) => cambiar(l.clave, { importe: e.target.value })} className={`${inputClass} text-right tabular-nums`} />
          <button
            type="button"
            onClick={() => setLineas((prev) => prev.filter((x) => x.clave !== l.clave))}
            disabled={lineas.length === 1}
            aria-label="Quitar la línea"
            className={`rounded-r-sm p-2 text-carbon/60 hover:text-vino disabled:opacity-30 ${focusRing}`}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setLineas((prev) => [...prev, { clave: String(Date.now()), categoria_id: '', zona: '', descripcion: '', importe: falta > 0 ? sinEuro(falta) : '' }])}
          className={`inline-flex items-center gap-1 text-sm font-semibold text-vino hover:underline ${focusRing}`}
        >
          <Plus size={14} aria-hidden="true" /> Añadir línea
        </button>
        <span className={`text-sm font-semibold ${falta === 0 ? 'text-[#1f4a2b]' : 'text-[#7a4e00]'}`} role="status">
          {falta === 0 ? 'Cuadra ✔' : falta > 0 ? `Faltan ${formatEuros(falta)} por repartir` : `Te pasas en ${formatEuros(-falta)}`}
        </span>
      </div>
      {aviso && <Notice kind="error">{aviso}</Notice>}
      <Botones saving={saving} onCancel={onCancel} texto="Guardar el reparto" />
    </form>
  );
}

function Pagar({
  saving,
  respaldo,
  total,
  onCancel,
  onGuardar,
}: {
  saving: boolean;
  /** El Respaldo no sale de la caja del bar (G-D13). */
  respaldo: boolean;
  total: number;
  onCancel: () => void;
  onGuardar: (metodo: MetodoPago, fecha: string | null) => void;
}) {
  const [metodo, setMetodo] = useState<MetodoPago>('transferencia');
  const [fecha, setFecha] = useState(isoDate(new Date()));
  const conCaja = metodo === 'efectivo_caja';
  const metodos: MetodoPago[] = respaldo
    ? ['tarjeta', 'transferencia', 'domiciliacion', 'efectivo_fuera']
    : ['efectivo_caja', 'tarjeta', 'transferencia', 'domiciliacion', 'efectivo_fuera'];
  return (
    <form
      className="space-y-2 rounded-r-sm border border-piedra/60 bg-piedra-suave/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onGuardar(metodo, fecha || null);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold text-carbon/70">
          Cómo se pagó
          <select value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoPago)} className={`${inputClass} mt-1`}>
            {metodos.map((m) => (
              <option key={m} value={m}>
                {METODOS_PAGO[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-carbon/70">
          Fecha de pago
          <input
            type="date"
            value={conCaja ? isoDate(new Date()) : fecha}
            max={isoDate(new Date())}
            disabled={conCaja}
            onChange={(e) => setFecha(e.target.value)}
            className={`${inputClass} mt-1 disabled:bg-carbon/5`}
          />
        </label>
      </div>
      {conCaja && (
        <p className="text-xs text-carbon/70">
          Sale hoy de la caja: se apunta una salida de {formatEuros(total)} en la jornada abierta y el cierre la descontará. La caja tiene que estar iniciada.
        </p>
      )}
      <Botones saving={saving} onCancel={onCancel} texto={conCaja ? 'Pagar con la caja' : 'Marcar como pagado'} />
    </form>
  );
}

function Corregir({
  gasto,
  opciones,
  saving,
  onCancel,
  onGuardar,
}: {
  gasto: Gasto;
  opciones: OpcionesGasto;
  saving: boolean;
  onCancel: () => void;
  onGuardar: (datos: Record<string, unknown>) => void;
}) {
  const [documento, setDocumento] = useState<Documento>(gasto.documento);
  const [fecha, setFecha] = useState(gasto.fecha);
  const [proveedor, setProveedor] = useState(gasto.proveedor);
  const [proveedorDoc, setProveedorDoc] = useState(gasto.proveedor_documento ?? '');
  const [numero, setNumero] = useState(gasto.numero ?? '');
  const [concepto, setConcepto] = useState(gasto.concepto ?? '');
  const [total, setTotal] = useState(sinEuro(gasto.total_centimos));
  const [iva, setIva] = useState(gasto.iva_centimos === null ? '' : sinEuro(gasto.iva_centimos));
  const [respaldo, setRespaldo] = useState(gasto.origen === 'respaldo');
  const [notas, setNotas] = useState(gasto.notas ?? '');
  const [aviso, setAviso] = useState<string | null>(null);
  const caja = gasto.metodo_pago === 'efectivo_caja';
  const nomina = gasto.documento === 'nomina';

  return (
    <form
      className="space-y-2 rounded-r-sm border border-piedra/60 bg-piedra-suave/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const t = parseEurosToCents(total);
        const i = parseEurosToCents(iva);
        if (typeof t !== 'number' || t <= 0) return setAviso('El total no es válido.');
        if (i === undefined) return setAviso('El IVA no es válido.');
        if (!nomina && !proveedor.trim()) return setAviso('Escribe el proveedor.');
        onGuardar({
          documento,
          fecha,
          ...(nomina ? {} : { proveedor: proveedor.trim(), proveedor_documento: proveedorDoc.trim() || null }),
          numero: nomina ? null : numero.trim() || null,
          concepto: concepto.trim() || null,
          total_centimos: t,
          iva_centimos: i,
          origen: respaldo && !nomina ? 'respaldo' : 'bar',
          notas: notas.trim() || null,
        });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {!nomina && (
        <label className="text-xs font-semibold text-carbon/70">
          Documento
          <select value={documento} onChange={(e) => setDocumento(e.target.value as Documento)} className={`${inputClass} mt-1`}>
            {DOCUMENTOS_FORMULARIO.map((d) => (
              <option key={d} value={d}>
                {DOCUMENTOS[d]}
              </option>
            ))}
          </select>
        </label>
        )}
        <label className="text-xs font-semibold text-carbon/70">
          {nomina ? 'Fecha del pago' : 'Fecha'}
          <input type="date" value={fecha} max={isoDate(new Date())} onChange={(e) => setFecha(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
        {!nomina && (
        <>
        <label className="col-span-2 text-xs font-semibold text-carbon/70">
          Proveedor / quién cobra
          <input list="corregir-proveedores" value={proveedor} onChange={(e) => setProveedor(e.target.value)} maxLength={120} className={`${inputClass} mt-1`} />
          <datalist id="corregir-proveedores">
            {opciones.proveedores.map((p) => (
              <option key={p.id} value={p.nombre} />
            ))}
          </datalist>
        </label>
        <label className="text-xs font-semibold text-carbon/70">
          CIF / NIF / DNI
          <input value={proveedorDoc} onChange={(e) => setProveedorDoc(e.target.value)} maxLength={30} className={`${inputClass} mt-1`} />
        </label>
        <label className="text-xs font-semibold text-carbon/70">
          Nº de factura
          <input value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={60} className={`${inputClass} mt-1`} />
        </label>
        </>
        )}
        <label className="text-xs font-semibold text-carbon/70">
          Total
          <input value={total} onChange={(e) => setTotal(e.target.value)} inputMode="decimal" disabled={caja} className={`${inputClass} mt-1 disabled:bg-carbon/5`} />
        </label>
        <label className="text-xs font-semibold text-carbon/70">
          IVA
          <input value={iva} onChange={(e) => setIva(e.target.value)} inputMode="decimal" className={`${inputClass} mt-1`} />
        </label>
        <label className="col-span-2 text-xs font-semibold text-carbon/70">
          Concepto
          <input value={concepto} onChange={(e) => setConcepto(e.target.value)} maxLength={300} className={`${inputClass} mt-1`} />
        </label>
        <label className="col-span-2 text-xs font-semibold text-carbon/70">
          Notas
          <input value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500} className={`${inputClass} mt-1`} />
        </label>
      </div>
      {!caja && !nomina && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={respaldo} onChange={(e) => setRespaldo(e.target.checked)} className="h-4 w-4 accent-vino" /> Respaldo (dinero de fuera del bar)
        </label>
      )}
      {caja && <p className="text-xs text-carbon/60">Pagado con la caja: el total no se cambia (si fue un error, anúlalo y ajusta la caja desde el TPV).</p>}
      <p className="text-xs text-carbon/60">Si cambias el total de un gasto repartido en varias líneas, vuelve a «Por repartir».</p>
      {aviso && <Notice kind="error">{aviso}</Notice>}
      <Botones saving={saving} onCancel={onCancel} texto="Guardar la corrección" />
    </form>
  );
}

function Anular({
  saving,
  pagadoConCaja,
  conEntrada,
  onCancel,
  onGuardar,
}: {
  saving: boolean;
  pagadoConCaja: boolean;
  conEntrada: boolean;
  onCancel: () => void;
  onGuardar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  return (
    <form
      className="space-y-2 rounded-r-sm border border-vino/30 bg-vino/5 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (motivo.trim()) onGuardar(motivo.trim());
      }}
    >
      <label htmlFor="anular-motivo" className="block text-xs font-semibold text-carbon/70">
        Motivo de la anulación (obligatorio)
      </label>
      <input id="anular-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className={inputClass} autoFocus />
      <p className="text-xs text-carbon/60">
        No se borra: queda anulado con su motivo.
        {pagadoConCaja ? ' La salida de caja se queda (el dinero salió); si fue un error de importe, mete la diferencia desde el TPV.' : ''}
        {conEntrada ? ' Ojo: la mercancía que entró con esta factura sigue en el stock. Si no llegó, anula también su entrada en Panel → Inventario → Entradas.' : ''}
      </p>
      <Botones saving={saving || !motivo.trim()} onCancel={onCancel} texto="Anular el gasto" />
    </form>
  );
}
