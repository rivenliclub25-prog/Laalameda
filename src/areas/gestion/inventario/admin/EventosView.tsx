import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarCheck, CheckCircle2, Loader2, Plus, Trash2, Undo2 } from 'lucide-react';
import { Modal } from '@/plataforma/ui/Modal';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { anularApunteEvento, apuntarEvento, fetchEventoParaApuntar, fetchEventosInventario, nuevoId } from '@/areas/gestion/inventario/api';
import { CantidadFormato } from '@/areas/gestion/inventario/components/CantidadFormato';
import { CANTIDAD_VACIA, aBase, aDatetimeLocal, fechaHora, leerNumero, textoCantidad, type CantidadEscrita } from '@/areas/gestion/inventario/logica';
import type { EventoApuntado, EventoParaApuntar, EventoPendiente, RestaEvento, StockIngrediente } from '@/areas/gestion/inventario/types';

const inputClass = `h-10 rounded-r-sm border border-carbon/25 bg-white px-2.5 text-sm outline-none focus:border-vino ${focusRing}`;

const fechaCorta = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit' });

/** Hora de fin por defecto: ahora si el evento es de hoy; si fue antes, las 23:59 de ese día. */
function finPorDefecto(fecha: string): string {
  const hoy = aDatetimeLocal(new Date()).slice(0, 10);
  return fecha === hoy ? aDatetimeLocal(new Date()) : `${fecha}T23:59`;
}

interface LineaIngrediente {
  key: string;
  /** Concepto libre del acuerdo al que corresponde (null = añadido a mano). */
  concepto: string | null;
  acordado: number | null;
  insumoId: number | null;
  cantidad: CantidadEscrita;
}

/** Apuntar lo que se sirvió en un evento ya terminado. */
function Apuntar({ eventoId, stock, onHecho, onClose }: { eventoId: string; stock: StockIngrediente[]; onHecho: () => void; onClose: () => void }) {
  const [datos, setDatos] = useState<EventoParaApuntar | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [servido, setServido] = useState<Map<number, string>>(new Map());
  const [ingredientes, setIngredientes] = useState<LineaIngrediente[]>([]);
  const [fin, setFin] = useState('');
  const [sinConsumo, setSinConsumo] = useState(false);
  const [previa, setPrevia] = useState<RestaEvento | null>(null);
  const [ocupado, setOcupado] = useState<'previa' | 'apuntar' | null>(null);
  const [solicitud] = useState(nuevoId);

  useEffect(() => {
    (async () => {
      const { data, error: err } = await fetchEventoParaApuntar(eventoId);
      if (err || !data) return setError(err ?? 'No se ha podido cargar el evento.');
      setDatos(data);
      setFin(finPorDefecto(data.evento.fecha));
      setServido(new Map(data.acordado.filter((a) => a.product_id !== null).map((a) => [a.product_id!, String(a.cantidad)])));
      setIngredientes(
        data.acordado
          .filter((a) => a.concepto !== null)
          .map((a) => ({ key: a.id, concepto: a.concepto, acordado: a.cantidad, insumoId: null, cantidad: CANTIDAD_VACIA })),
      );
    })();
  }, [eventoId]);

  const porId = useMemo(() => new Map(stock.map((i) => [i.id, i])), [stock]);
  const cambiar = (fn: () => void) => {
    fn();
    setPrevia(null);
  };

  /** Lo que se envía. null + mensaje si algo no está bien escrito. */
  const envio = (): { productos: { product_id: number; cantidad: number }[]; ingredientes: { insumo_id: number; cantidad: number }[] } | string => {
    const productos: { product_id: number; cantidad: number }[] = [];
    for (const [pid, t] of servido) {
      const n = t.trim() === '' ? 0 : leerNumero(t);
      if (n === null || n < 0) return 'Revisa las cantidades servidas (0 si no se sirvió nada).';
      if (n > 0) productos.push({ product_id: pid, cantidad: n });
    }
    const suma = new Map<number, number>();
    for (const l of ingredientes) {
      if (l.insumoId === null) {
        if (l.cantidad.envases.trim() || l.cantidad.sueltos.trim()) return 'Elige el ingrediente de cada línea con cantidad.';
        continue;
      }
      const ing = porId.get(l.insumoId);
      const n = ing ? aBase(l.cantidad, ing.cantidad_formato) : null;
      if (n === null) return `Escribe cuánto se sirvió de «${ing?.nombre ?? 'ingrediente'}».`;
      suma.set(l.insumoId, (suma.get(l.insumoId) ?? 0) + n);
    }
    return { productos, ingredientes: [...suma].map(([insumo_id, cantidad]) => ({ insumo_id, cantidad })) };
  };

  const enviar = async (confirmar: boolean) => {
    if (!datos) return;
    const e = sinConsumo ? { productos: [], ingredientes: [] } : envio();
    if (typeof e === 'string') return setError(e);
    const at = new Date(fin);
    if (Number.isNaN(at.getTime())) return setError('Pon a qué hora terminó el evento.');
    setError(null);
    setOcupado(confirmar ? 'apuntar' : 'previa');
    const { data, error: err } = await apuntarEvento({ id: solicitud, eventoId, finAt: at.toISOString(), ...e, sinConsumo, confirmar });
    setOcupado(null);
    if (err || !data) return setError(err ?? 'No se ha podido apuntar.');
    if (confirmar && data.aplicada) {
      onHecho();
      onClose();
      return;
    }
    setPrevia(data);
  };

  return (
    <Modal open title={datos ? `${datos.evento.nombre} · ${fechaCorta(datos.evento.fecha)}` : 'Evento'} onClose={onClose} busy={ocupado !== null} maxWidth="760px">
      {!datos && !error && (
        <p className="flex items-center gap-2 text-sm text-carbon/60" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando…
        </p>
      )}
      {datos && (
        <div className="space-y-5">
          <p className="text-sm text-carbon/70">
            Pon <strong>lo que se sirvió de verdad</strong>: lo que sobró no resta y se queda en el stock. Viene propuesto lo acordado
            {datos.evento.personas ? ` (${datos.evento.personas} personas)` : ''}.
          </p>

          <label className="block max-w-xs text-xs font-semibold text-carbon/75">
            ¿A qué hora terminó?
            <input
              type="datetime-local"
              value={fin}
              onChange={(e) => cambiar(() => setFin(e.target.value))}
              className={`mt-1 block w-full ${inputClass}`}
            />
            <span className="mt-1 block font-normal text-carbon/55">No puede ser antes del inicio ({fechaHora(datos.evento.inicio_at)}) ni en el futuro.</span>
          </label>

          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={sinConsumo} onChange={(e) => cambiar(() => setSinConsumo(e.target.checked))} className="h-4 w-4 accent-vino" />
            Sin consumo de stock (no se sirvió nada que se controle)
          </label>

          {!sinConsumo && (
            <>
              {servido.size > 0 && (
                <section>
                  <h3 className="text-sm font-semibold text-carbon">Productos de la carta</h3>
                  <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
                    {datos.acordado
                      .filter((a) => a.product_id !== null)
                      .map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                          <span className="min-w-[160px] flex-1 text-sm">
                            <strong>{a.nombre}</strong> <span className="text-xs text-carbon/55">acordado {a.cantidad}</span>
                            {!a.con_receta && <span className="ml-2 text-xs font-semibold text-amber-800">sin receta: no resta</span>}
                          </span>
                          <label className="flex items-center gap-2 text-xs font-semibold text-carbon/75">
                            Servido
                            <input
                              value={servido.get(a.product_id!) ?? ''}
                              onChange={(e) => cambiar(() => setServido((m) => new Map(m).set(a.product_id!, e.target.value)))}
                              inputMode="decimal"
                              aria-label={`Servido de ${a.nombre}`}
                              className={`w-20 text-right tabular-nums ${inputClass}`}
                            />
                          </label>
                        </li>
                      ))}
                  </ul>
                </section>
              )}

              <section>
                <h3 className="text-sm font-semibold text-carbon">Ingredientes</h3>
                <p className="text-xs text-carbon/60">Los conceptos libres del acuerdo («Barril Estrella 30 L») se enlazan aquí a su ingrediente. Déjalo vacío si no resta.</p>
                <ul className="mt-2 space-y-3">
                  {ingredientes.map((l) => {
                    const ing = l.insumoId !== null ? porId.get(l.insumoId) : undefined;
                    return (
                      <li key={l.key} className="rounded-r-md border border-carbon/10 bg-white p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {l.concepto && (
                            <span className="text-sm">
                              <strong>{l.concepto}</strong> <span className="text-xs text-carbon/55">acordado {l.acordado}</span> →
                            </span>
                          )}
                          <select
                            value={l.insumoId ?? ''}
                            onChange={(e) =>
                              cambiar(() =>
                                setIngredientes((ls) => ls.map((x) => (x.key === l.key ? { ...x, insumoId: e.target.value ? Number(e.target.value) : null, cantidad: CANTIDAD_VACIA } : x))),
                              )
                            }
                            aria-label="Ingrediente"
                            className={`min-w-0 flex-1 ${inputClass}`}
                          >
                            <option value="">{l.concepto ? 'No resta stock' : 'Elige el ingrediente'}</option>
                            {stock.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.nombre}
                              </option>
                            ))}
                          </select>
                          {!l.concepto && (
                            <button
                              type="button"
                              onClick={() => cambiar(() => setIngredientes((ls) => ls.filter((x) => x.key !== l.key)))}
                              aria-label="Quitar línea"
                              className={`rounded-r-sm p-2 text-carbon/60 hover:text-vino ${focusRing}`}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {ing && (
                          <div className="mt-2">
                            <CantidadFormato
                              ingrediente={ing}
                              valor={l.cantidad}
                              onChange={(v) => cambiar(() => setIngredientes((ls) => ls.map((x) => (x.key === l.key ? { ...x, cantidad: v } : x))))}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <button
                  type="button"
                  onClick={() => cambiar(() => setIngredientes((ls) => [...ls, { key: nuevoId(), concepto: null, acordado: null, insumoId: null, cantidad: CANTIDAD_VACIA }]))}
                  className={`mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-vino hover:underline ${focusRing}`}
                >
                  <Plus size={16} aria-hidden="true" /> Añadir ingrediente
                </button>
              </section>
            </>
          )}

          {error && <Notice kind="error">{error}</Notice>}

          {previa && (
            <section className="space-y-2 rounded-r-md border border-piedra/60 bg-piedra-suave/40 p-3" aria-live="polite">
              {previa.resta.length === 0 ? (
                <p className="text-sm">No resta nada del stock.</p>
              ) : (
                <>
                  <p className="text-sm font-semibold">Resta del stock:</p>
                  <ul className="space-y-0.5 text-sm">
                    {previa.resta.map((r) => (
                      <li key={r.insumo_id}>
                        {r.nombre}: <strong className="tabular-nums">{textoCantidad(r.cantidad, r)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {previa.sin_receta.length > 0 && (
                <p className="flex items-start gap-1.5 text-sm text-amber-900">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Sin receta (no restan): {previa.sin_receta.join(', ')}
                </p>
              )}
            </section>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => enviar(false)} disabled={ocupado !== null} className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
              {ocupado === 'previa' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Ver qué resta
            </button>
            {previa && (
              <button type="button" onClick={() => enviar(true)} disabled={ocupado !== null} className={`btn-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
                {ocupado === 'apuntar' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />} Apuntar
              </button>
            )}
          </div>
        </div>
      )}
      {!datos && error && <Notice kind="error">{error}</Notice>}
    </Modal>
  );
}

/**
 * Pestaña «Eventos» de Inventario (INV4b, INV-D12): el contenido acordado resta cuando el evento termina, con lo que
 * se sirvió de verdad. Los extras ya restaron al cobrarlos. Eventos de los últimos 30 días. Solo admins.
 */
export function EventosView({ stock, onCambiado }: { stock: StockIngrediente[]; onCambiado: () => void }) {
  const [datos, setDatos] = useState<{ pendientes: EventoPendiente[]; apuntados: EventoApuntado[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [anulando, setAnulando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchEventosInventario();
    setDatos(data);
    setError(err);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const hecho = () => {
    cargar();
    onCambiado();
  };

  const anular = async (apunteId: string) => {
    if (!motivo.trim()) return setError('Escribe por qué se anula.');
    setOcupado(true);
    const { error: err } = await anularApunteEvento(apunteId, motivo.trim());
    setOcupado(false);
    if (err) return setError(err);
    setAnulando(null);
    setMotivo('');
    setError(null);
    hecho();
  };

  return (
    <div className="max-w-[820px] space-y-8">
      <p className="text-sm text-carbon/70">
        Lo acordado en un evento resta <strong>al terminar</strong>, con lo que se sirvió de verdad (lo que sobra se queda). Los extras ya restaron al
        cobrarlos. Si el evento terminó antes del último recuento, apuntarlo no cambia el stock de hoy: corrige la pérdida de ese recuento.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {!datos && !error && (
        <p className="flex items-center gap-2 text-sm text-carbon/60" role="status">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Cargando…
        </p>
      )}

      {datos && (
        <>
          <section aria-labelledby="ev-pend">
            <h3 id="ev-pend" className="font-display text-lg font-semibold text-vino">
              Por apuntar
            </h3>
            {datos.pendientes.length === 0 ? (
              <p className="mt-2 text-sm text-carbon/60">No hay eventos celebrados sin apuntar (últimos 30 días).</p>
            ) : (
              <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
                {datos.pendientes.map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => setAbierto(e.id)} className={`flex w-full flex-wrap items-baseline gap-x-3 px-3 py-2.5 text-left text-sm ${focusRing}`}>
                      <CalendarCheck size={16} className="self-center text-vino" aria-hidden="true" />
                      <span className="w-24 tabular-nums text-carbon/70">{fechaCorta(e.fecha)}</span>
                      <span className="min-w-0 flex-1 font-semibold">{e.nombre}</span>
                      <span className="text-xs text-carbon/55">
                        {e.lineas} {e.lineas === 1 ? 'línea acordada' : 'líneas acordadas'}
                        {e.personas ? ` · ${e.personas} personas` : ''}
                      </span>
                      <span className="text-sm font-semibold text-vino">Apuntar</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="ev-hechos">
            <h3 id="ev-hechos" className="font-display text-lg font-semibold text-vino">
              Apuntados
            </h3>
            {datos.apuntados.length === 0 ? (
              <p className="mt-2 text-sm text-carbon/60">Todavía ninguno.</p>
            ) : (
              <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
                {datos.apuntados.map((a) => (
                  <li key={a.apunte_id} className="px-3 py-2.5 text-sm">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="w-24 tabular-nums text-carbon/70">{fechaCorta(a.fecha)}</span>
                      <span className="min-w-0 flex-1 font-semibold">{a.nombre}</span>
                      <span className="text-xs text-carbon/55">
                        {a.sin_consumo ? 'Sin consumo' : `${a.movimientos} ${a.movimientos === 1 ? 'ingrediente' : 'ingredientes'}`} · terminó {fechaHora(a.fin_at)}
                        {a.apuntado_por_nombre && ` · ${a.apuntado_por_nombre}`}
                      </span>
                      {anulando !== a.apunte_id && (
                        <button
                          type="button"
                          onClick={() => {
                            setAnulando(a.apunte_id);
                            setMotivo('');
                          }}
                          className={`inline-flex items-center gap-1 text-xs font-semibold text-vino hover:underline ${focusRing}`}
                        >
                          <Undo2 size={14} aria-hidden="true" /> Anular
                        </button>
                      )}
                    </div>
                    {anulando === a.apunte_id && (
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <label className="min-w-[220px] flex-1 text-xs font-semibold text-carbon/75">
                          Por qué se anula (luego se puede volver a apuntar)
                          <input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} className={`mt-1 block w-full ${inputClass}`} />
                        </label>
                        <button type="button" disabled={ocupado} onClick={() => anular(a.apunte_id)} className={`btn-vino min-h-10 px-4 text-sm ${focusRing}`}>
                          Anular
                        </button>
                        <button type="button" disabled={ocupado} onClick={() => setAnulando(null)} className={`btn-outline-vino min-h-10 px-4 text-sm ${focusRing}`}>
                          Cancelar
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {abierto && <Apuntar eventoId={abierto} stock={stock} onHecho={hecho} onClose={() => setAbierto(null)} />}
    </div>
  );
}
