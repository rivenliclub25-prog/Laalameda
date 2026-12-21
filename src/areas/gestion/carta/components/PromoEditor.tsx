import { useEffect, useState, type FormEvent } from 'react';
import {
  Checkbox,
  Notice,
  SubmitButton,
  Switch,
  TextField,
  focusRing,
} from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import {
  centsToInput,
  fetchCarta,
  fetchPromoLinks,
  savePromoLinks,
  updatePromoFull,
  DIAS,
  crossesMidnight,
  diaLargo,
  fromDateTimeLocal,
  hhmm,
  toDateTimeLocal,
  type ProductRow,
  type PromoItem,
  type SegmentRow,
  type PromotionRow,
} from '@/nucleo/catalogo';
import { parseEurosToCents } from '@/plataforma/lib/formato';
import { EtiquetaBadge } from '@/areas/gestion/rentabilidad';
import {
  AJUSTES_POR_DEFECTO,
  calcularPromo,
  fetchAjustes,
  fetchRentabilidad,
  formatEur,
  formatPct,
  type Ajustes,
  type ProductoRentabilidad,
} from '@/areas/gestion/rentabilidad';
import { inputClass } from '@/areas/gestion/carta/components/promosComun';

// Pestaña Promos (ARQUITECTURA.md, A4b; antes dentro de admin/PromosSection.tsx).

interface EditorState {
  // En la web
  publicada: boolean;
  nombre: string;
  tipo: PromotionRow['tipo'];
  precio: string;
  descuento: string;
  descripcion: string;
  contenidos: string; // una línea por elemento
  personas: string;
  textoHorario: string;
  mensajeReserva: string;
  visibleHasta: string;
  exclusiva: boolean;
  segmentIds: string[];
  items: PromoItem[];
  // Tickets
  inicio: string;
  fin: string;
  todosLosDias: boolean;
  dias: number[];
  todoElDia: boolean;
  horaInicio: string;
  horaFin: string;
  sinLimite: boolean;
  maxUsos: string;
  ventana: PromotionRow['ventana_usos'];
}

function toEditorState(p: PromotionRow): EditorState {
  return {
    publicada: p.publicada,
    nombre: p.nombre,
    tipo: p.tipo,
    precio: centsToInput(p.precio_centimos),
    descuento: p.descuento_pct === null ? '' : String(p.descuento_pct),
    descripcion: p.descripcion ?? '',
    contenidos: (p.contenidos ?? []).join('\n'),
    personas: p.personas ? String(p.personas) : '',
    textoHorario: p.texto_horario ?? '',
    mensajeReserva: p.mensaje_reserva ?? '',
    visibleHasta: toDateTimeLocal(p.visible_hasta),
    exclusiva: p.exclusiva,
    segmentIds: [],
    items: [],
    inicio: toDateTimeLocal(p.inicio),
    fin: toDateTimeLocal(p.fin),
    todosLosDias: !p.dias_semana || p.dias_semana.length === 0 || p.dias_semana.length === 7,
    dias: p.dias_semana ?? [],
    todoElDia: !p.hora_inicio,
    horaInicio: hhmm(p.hora_inicio),
    horaFin: hhmm(p.hora_fin),
    sinLimite: p.max_usos === null,
    maxUsos: p.max_usos ? String(p.max_usos) : '1',
    ventana: p.ventana_usos,
  };
}

export function PromoEditor({
  promo,
  segments,
  onClose,
  onSaved,
}: {
  promo: PromotionRow | null;
  segments: SegmentRow[];
  onClose: () => void;
  onSaved: (promo: PromotionRow) => void;
}) {
  const [form, setForm] = useState<EditorState | null>(null);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [newItem, setNewItem] = useState('');
  // Rentabilidad: coste de cada producto, para el margen en directo (si falla, no se muestra).
  const [costes, setCostes] = useState<{ productos: Map<number, ProductoRentabilidad>; ajustes: Ajustes } | null>(null);

  useEffect(() => {
    Promise.all([fetchRentabilidad(), fetchAjustes()]).then(([r, a]) => {
      if (!r.error) setCostes({ productos: new Map(r.productos.map((p) => [p.product_id, p])), ajustes: a.ajustes ?? AJUSTES_POR_DEFECTO });
    });
  }, []);

  useEffect(() => {
    setError(null);
    if (!promo) {
      setForm(null);
      return;
    }
    const base = toEditorState(promo);
    setForm(base);
    setLinksLoading(true);
    Promise.all([fetchPromoLinks(promo.id), fetchCarta()]).then(([links, carta]) => {
      setForm((prev) => (prev ? { ...prev, segmentIds: links.segmentIds, items: links.items } : prev));
      setProducts(carta.products);
      if (links.error || carta.error) setError(links.error ?? carta.error);
      setLinksLoading(false);
    });
  }, [promo]);

  if (!promo || !form) return null;

  const set = <K extends keyof EditorState>(key: K, value: EditorState[K]) => setForm({ ...form, [key]: value });
  const toggleDia = (dia: number) =>
    set('dias', form.dias.includes(dia) ? form.dias.filter((d) => d !== dia) : [...form.dias, dia].sort((a, b) => a - b));
  const toggleSegment = (id: string) =>
    set('segmentIds', form.segmentIds.includes(id) ? form.segmentIds.filter((s) => s !== id) : [...form.segmentIds, id]);
  const productName = (id: number) => products.find((p) => p.id === id)?.nombre ?? `#${id}`;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // En la web
    if (!form.nombre.trim()) return setError('Escribe el nombre de la promo.');
    const precio = parseEurosToCents(form.precio);
    if (precio === undefined) return setError('Escribe el precio como 9 o 7,50, o déjalo vacío («Consulta condiciones»).');
    const descuento = form.descuento.trim() === '' ? null : Number(form.descuento);
    if (descuento !== null && (!Number.isInteger(descuento) || descuento < 0 || descuento > 100))
      return setError('El descuento debe ser un número entero entre 0 y 100, o vacío.');
    const personas = form.personas.trim() === '' ? null : Number(form.personas);
    if (personas !== null && (!Number.isInteger(personas) || personas < 1)) return setError('Personas debe ser un número entero mayor que 0, o vacío.');
    if (form.publicada && form.segmentIds.length === 0) return setError('Elige al menos una franja para que se vea en la web.');
    // Tickets
    if (!form.todosLosDias && form.dias.length === 0) return setError('Elige al menos un día o marca «Todos los días».');
    if (!form.todoElDia && (!form.horaInicio || !form.horaFin)) return setError('Indica la hora de inicio y la de fin de la franja.');
    if (!form.todoElDia && form.horaInicio === form.horaFin) return setError('La hora de inicio y la de fin no pueden ser iguales.');
    if (form.inicio && form.fin && new Date(form.inicio) >= new Date(form.fin)) return setError('El fin del periodo debe ser posterior al inicio.');
    const max = Number(form.maxUsos);
    if (!form.sinLimite && (!Number.isInteger(max) || max < 1)) return setError('El límite de usos debe ser un número entero mayor que 0.');

    const contenidos = form.contenidos.split('\n').map((l) => l.trim()).filter(Boolean);
    const changes: Partial<PromotionRow> = {
      publicada: form.publicada,
      nombre: form.nombre.trim(),
      tipo: form.tipo,
      precio_centimos: precio,
      descuento_pct: descuento,
      descripcion: form.descripcion.trim() || null,
      contenidos,
      // El ticket guarda una copia de esto: se mantiene igual que los contenidos.
      descuento_texto: contenidos.join(' + '),
      personas,
      texto_horario: form.textoHorario.trim() || null,
      mensaje_reserva: form.mensajeReserva.trim() || null,
      visible_hasta: fromDateTimeLocal(form.visibleHasta),
      exclusiva: form.exclusiva,
      inicio: fromDateTimeLocal(form.inicio),
      fin: fromDateTimeLocal(form.fin),
      dias_semana: form.todosLosDias ? null : form.dias,
      hora_inicio: form.todoElDia ? null : form.horaInicio,
      hora_fin: form.todoElDia ? null : form.horaFin,
      max_usos: form.sinLimite ? null : max,
      ventana_usos: form.ventana,
    };

    setSaving(true);
    setError(null);
    const result = await updatePromoFull(promo.id, changes);
    if (!result.row) {
      setSaving(false);
      return setError(result.error);
    }
    const linksError = await savePromoLinks(promo.id, form.segmentIds, form.items);
    setSaving(false);
    if (linksError) return setError(`Datos guardados, pero no las franjas o productos: ${linksError}`);
    onSaved(result.row);
  };

  const cruza = !form.todoElDia && crossesMidnight(form.horaInicio, form.horaFin);
  const sortedSegments = [...segments].sort((a, b) => a.orden - b.orden);
  const availableProducts = [...products].sort((a, b) => a.nombre.localeCompare(b.nombre)).filter((p) => !form.items.some((i) => i.product_id === p.id));

  return (
    <Modal open title={`Editar: ${promo.nombre}`} onClose={onClose} busy={saving} maxWidth="620px">
      <form onSubmit={handleSubmit} noValidate className="space-y-6">
        {/* ---------------- En la web ---------------- */}
        <div className="rounded-r-md border border-piedra/50 bg-piedra-suave/40 p-4">
          <h3 className="font-display text-xl font-semibold text-vino">En la web</h3>
          <div className="mt-3 space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-r-sm bg-white px-3 py-2.5">
              <span className="text-sm font-semibold text-carbon">
                {form.publicada ? 'Publicada: se ve en la web' : 'Sin publicar: no se ve en la web'}
              </span>
              <Switch checked={form.publicada} onChange={(v) => set('publicada', v)} label="Publicada" />
            </div>
            <TextField label="Nombre" value={form.nombre} onChange={(e) => set('nombre', e.target.value)} required />
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="promo-tipo" className="mb-1 block text-xs font-semibold text-carbon/80">Tipo</label>
                <select id="promo-tipo" value={form.tipo} onChange={(e) => set('tipo', e.target.value as EditorState['tipo'])} className={inputClass}>
                  <option value="pack">Pack</option>
                  <option value="obsequio">Obsequio</option>
                  <option value="sorteo">Sorteo</option>
                </select>
              </div>
              <TextField label="Precio (€)" value={form.precio} onChange={(e) => set('precio', e.target.value)} inputMode="decimal" placeholder="9" hint="0 = Gratis" />
              <TextField label="Descuento (%)" value={form.descuento} onChange={(e) => set('descuento', e.target.value)} inputMode="numeric" placeholder="—" hint="Vacío = sin etiqueta" />
            </div>
            <TextField label="Descripción (opcional)" value={form.descripcion} onChange={(e) => set('descripcion', e.target.value)} placeholder="Pack para 4" />
            <div>
              <label htmlFor="promo-contenidos" className="mb-1 block text-xs font-semibold text-carbon/80">Contenidos (uno por línea)</label>
              <textarea
                id="promo-contenidos"
                rows={3}
                value={form.contenidos}
                onChange={(e) => set('contenidos', e.target.value)}
                placeholder={'4 cañones Estrella\nPatatas bravas'}
                className={inputClass}
              />
              <p className="mt-1 text-xs text-carbon/60">También es el texto que guarda cada ticket.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Personas (opcional)" value={form.personas} onChange={(e) => set('personas', e.target.value)} inputMode="numeric" hint="Muestra «Para N» y el precio por persona" />
              <TextField label="Horario que se muestra" value={form.textoHorario} onChange={(e) => set('textoHorario', e.target.value)} placeholder="L-V · 16:00-20:00" />
            </div>
            <TextField
              label="Mensaje de WhatsApp para reservar (opcional)"
              value={form.mensajeReserva}
              onChange={(e) => set('mensajeReserva', e.target.value)}
              hint="Si lo rellenas, aparece el botón «Reservar por WhatsApp»."
            />
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-carbon">Franjas en las que aparece</legend>
              <div className="flex flex-wrap gap-2">
                {sortedSegments.map((seg) => {
                  const on = form.segmentIds.includes(seg.id);
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleSegment(seg.id)}
                      disabled={linksLoading}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${focusRing} ${
                        on ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/70 hover:border-vino'
                      }`}
                    >
                      {seg.nombre}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="visible-hasta" className="mb-1 block text-xs font-semibold text-carbon/80">Visible hasta (opcional)</label>
                <input id="visible-hasta" type="datetime-local" value={form.visibleHasta} onChange={(e) => set('visibleHasta', e.target.value)} className={inputClass} />
              </div>
              <div className="flex items-end pb-1">
                <Checkbox checked={form.exclusiva} onChange={(v) => set('exclusiva', v)}>
                  Exclusiva: mientras se vea, oculta las demás promos
                </Checkbox>
              </div>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-carbon">Productos de la carta que lleva</legend>
              <p className="mb-2 text-xs text-carbon/60">Muestran la etiqueta «En promo» en la carta.</p>
              {linksLoading ? (
                <p className="text-xs text-carbon/60" role="status">Cargando…</p>
              ) : (
                <>
                  <ul className="space-y-2">
                    {form.items.map((item) => (
                      <li key={item.product_id} className="flex items-center gap-2 rounded-r-sm bg-white px-3 py-2 text-sm">
                        <span className="min-w-0 flex-1 truncate">
                          <span className="text-xs text-carbon/50">#{item.product_id}</span> {productName(item.product_id)}
                        </span>
                        <label className="sr-only" htmlFor={`cant-${item.product_id}`}>Cantidad</label>
                        <input
                          id={`cant-${item.product_id}`}
                          type="number"
                          min={1}
                          value={item.cantidad}
                          onChange={(e) =>
                            set('items', form.items.map((i) => (i.product_id === item.product_id ? { ...i, cantidad: Math.max(1, Number(e.target.value) || 1) } : i)))
                          }
                          className="w-16 rounded-r-sm border border-carbon/25 px-2 py-1 text-right"
                        />
                        <button
                          type="button"
                          onClick={() => set('items', form.items.filter((i) => i.product_id !== item.product_id))}
                          className={`rounded-r-sm px-2 py-1 text-xs font-semibold text-vino hover:underline ${focusRing}`}
                        >
                          Quitar
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex gap-2">
                    <label className="sr-only" htmlFor="nuevo-item">Añadir producto</label>
                    <select id="nuevo-item" value={newItem} onChange={(e) => setNewItem(e.target.value)} className={inputClass}>
                      <option value="">Añadir producto…</option>
                      {availableProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.id} · {p.nombre}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!newItem}
                      onClick={() => {
                        set('items', [...form.items, { product_id: Number(newItem), cantidad: 1 }]);
                        setNewItem('');
                      }}
                      className={`btn-outline-vino shrink-0 disabled:opacity-50 ${focusRing}`}
                    >
                      Añadir
                    </button>
                  </div>
                </>
              )}
            </fieldset>
            {costes && !linksLoading && <MargenPromo form={form} costes={costes} />}
          </div>
        </div>

        {/* ---------------- Tickets ---------------- */}
        <div className="rounded-r-md border border-carbon/15 p-4">
          <h3 className="font-display text-xl font-semibold text-vino">Tickets: cuándo se pueden pedir y canjear</h3>
          <div className="mt-3 space-y-6">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-carbon">Días de la semana</legend>
              <Checkbox checked={form.todosLosDias} onChange={(v) => set('todosLosDias', v)}>
                Todos los días
              </Checkbox>
              {!form.todosLosDias && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {DIAS.map((letra, i) => {
                    const dia = i + 1;
                    const on = form.dias.includes(dia);
                    return (
                      <button
                        key={dia}
                        type="button"
                        aria-pressed={on}
                        aria-label={diaLargo(dia)}
                        onClick={() => toggleDia(dia)}
                        className={`h-11 w-11 rounded-full border text-sm font-bold transition-colors ${focusRing} ${
                          on ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/70 hover:border-vino'
                        }`}
                      >
                        {letra}
                      </button>
                    );
                  })}
                </div>
              )}
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-carbon">Franja horaria</legend>
              <Checkbox checked={form.todoElDia} onChange={(v) => set('todoElDia', v)}>
                Todo el día
              </Checkbox>
              {!form.todoElDia && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="hora-inicio" className="mb-1 block text-xs font-semibold text-carbon/80">
                      Desde
                    </label>
                    <input
                      id="hora-inicio"
                      type="time"
                      value={form.horaInicio}
                      onChange={(e) => set('horaInicio', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="hora-fin" className="mb-1 block text-xs font-semibold text-carbon/80">
                      Hasta
                    </label>
                    <input
                      id="hora-fin"
                      type="time"
                      value={form.horaFin}
                      onChange={(e) => set('horaFin', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  {cruza && (
                    <p className="col-span-2 text-xs text-carbon/65">
                      Cruza la medianoche: empieza el día marcado y termina de madrugada del día siguiente.
                    </p>
                  )}
                </div>
              )}
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-carbon">Periodo (opcional)</legend>
              <p className="mb-3 text-xs text-carbon/60">Para eventos o promos de temporada. Vacío = sin límite.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="periodo-inicio" className="mb-1 block text-xs font-semibold text-carbon/80">
                    Empieza
                  </label>
                  <input
                    id="periodo-inicio"
                    type="datetime-local"
                    value={form.inicio}
                    onChange={(e) => set('inicio', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="periodo-fin" className="mb-1 block text-xs font-semibold text-carbon/80">
                    Termina
                  </label>
                  <input
                    id="periodo-fin"
                    type="datetime-local"
                    value={form.fin}
                    onChange={(e) => set('fin', e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-carbon">Límite de usos por socio</legend>
              <Checkbox checked={form.sinLimite} onChange={(v) => set('sinLimite', v)}>
                Sin límite (solo un ticket disponible a la vez)
              </Checkbox>
              {!form.sinLimite && (
                <div className="mt-3 grid grid-cols-[110px_1fr] gap-3">
                  <div>
                    <label htmlFor="max-usos" className="mb-1 block text-xs font-semibold text-carbon/80">
                      Usos
                    </label>
                    <input
                      id="max-usos"
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={form.maxUsos}
                      onChange={(e) => set('maxUsos', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="ventana" className="mb-1 block text-xs font-semibold text-carbon/80">
                      Cada
                    </label>
                    <select
                      id="ventana"
                      value={form.ventana}
                      onChange={(e) => set('ventana', e.target.value as EditorState['ventana'])}
                      className={inputClass}
                    >
                      <option value="dia">Jornada</option>
                      <option value="semana">Semana (lunes a domingo)</option>
                      <option value="mes">Mes</option>
                      <option value="total">En total (para siempre)</option>
                    </select>
                  </div>
                </div>
              )}
            </fieldset>

          </div>
        </div>

        {error && <Notice kind="error">{error}</Notice>}

        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={`btn-outline-vino flex-1 py-3 ${focusRing}`}>
            Cancelar
          </button>
          <div className="flex-1">
            <SubmitButton loading={saving} loadingText="Guardando…" disabled={linksLoading}>
              Guardar cambios
            </SubmitButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** «Precio normal · Descuento real · Coste · Margen · Etiqueta» de la promo, en directo (RENTABILIDAD.md, R3). */
function MargenPromo({
  form,
  costes,
}: {
  form: EditorState;
  costes: { productos: Map<number, ProductoRentabilidad>; ajustes: Ajustes };
}) {
  const precio = parseEurosToCents(form.precio);
  const anunciado = form.descuento.trim() === '' ? null : Number(form.descuento);
  const items = form.items.map((i) => {
    const p = costes.productos.get(i.product_id);
    return { cantidad: i.cantidad, precio_centimos: p?.precio_centimos ?? null, coste: p?.coste ?? null, nombre: p?.nombre ?? `#${i.product_id}` };
  });
  const c = calcularPromo(precio === undefined ? null : precio, Number.isFinite(anunciado) ? anunciado : null, items, costes.ajustes);
  return (
    <div className="rounded-r-sm border border-piedra/60 bg-white px-3 py-2.5 text-xs text-carbon/75" aria-live="polite">
      <p className="mb-1 font-semibold uppercase tracking-wider text-carbon/60">Rentabilidad</p>
      {items.length === 0 ? (
        <p>Añade los productos que lleva para ver su coste y su margen.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {c.precioNormal !== null && <span>Precio normal {formatEur(c.precioNormal / 100)}</span>}
          {c.descuentoReal !== null && <span>· Descuento real {formatPct(c.descuentoReal)}</span>}
          {c.coste !== null && <span>· Coste {formatEur(c.coste)}</span>}
          {c.etiqueta === 'sin_precio' && c.coste !== null ? (
            <span>· Es lo que cuesta regalarla</span>
          ) : (
            <>
              {c.ganancia !== null && <span>· Ganancia {formatEur(c.ganancia)}</span>}
              <EtiquetaBadge etiqueta={c.etiqueta} margen={c.margen} />
            </>
          )}
        </div>
      )}
      {c.sinReceta.length > 0 && <p className="mt-1 text-[#7a4e00]">Sin receta (Rentabilidad → Productos): {c.sinReceta.join(', ')}</p>}
      {c.aviso && (
        <p className="mt-1 font-semibold text-[#7a4e00]">
          El descuento anunciado ({anunciado} %) no coincide con el real ({formatPct(c.descuentoReal!)}).
        </p>
      )}
    </div>
  );
}
