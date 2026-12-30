import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, isoDate, parseEurosToCents } from '@/plataforma/lib/formato';
import { nuevoIdGasto, registrarFacturaRapida, subirArchivos } from '@/areas/gestion/gastos/api';
import { repartirIva, totalFactura } from '@/areas/gestion/gastos/factura';
import { SelectorArchivos, type Adjunto } from '@/areas/gestion/gastos/components/SelectorArchivos';
import type { GastoGuardado } from '@/areas/gestion/gastos/components/FormularioGasto';
import {
  CANTIDAD_VACIA,
  CantidadFormato,
  aBase,
  fetchStock,
  nuevoIdInventario,
  textoEscrito,
  type CantidadEscrita,
  type StockIngrediente,
} from '@/areas/gestion/inventario';
import {
  METODOS_FORMULARIO,
  METODOS_PAGO,
  ZONAS,
  type BorradorFactura,
  type DatosFacturaRapida,
  type LineaFacturaRapida,
  type MetodoPago,
  type OpcionesGasto,
  type Zona,
} from '@/areas/gestion/gastos/types';

const inputClass =
  'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino sm:text-sm';
const selectClass = `${inputClass} ${focusRing}`;
const chip = (activo: boolean) =>
  `rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${focusRing} ${
    activo ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/80 hover:border-vino hover:text-vino'
  }`;

interface LineaEscrita {
  key: number;
  descripcion: string;
  categoria_id: string;
  zona: Zona | null;
  valor: string;
  sumar: boolean;
  insumoId: number | null;
  cantidad: CantidadEscrita;
}

let siguienteKey = 1;
const lineaVacia = (): LineaEscrita => ({
  key: siguienteKey++,
  descripcion: '',
  categoria_id: '',
  zona: null,
  valor: '',
  sumar: false,
  insumoId: null,
  cantidad: CANTIDAD_VACIA,
});

/**
 * Factura rápida (G2a, GASTOS.md G-D19 a G-D24): la factura que llega con la mercancía, ya repartida por líneas y con
 * lo que toque sumado al inventario, en una sola pantalla y con un solo botón. Cada línea se escribe una vez.
 * Orden: foto → proveedor, nº y fecha → líneas → IVA → cómo se pagó → total (calculado) y Guardar.
 * Lo guarda registrar_factura_rapida en una transacción: si algo falla, no queda nada a medias.
 * `borrador`: la deja ya rellena (para cuando se lea la foto automáticamente).
 */
export function FacturaRapida({
  opciones,
  desdeCaja,
  borrador,
  onGuardado,
}: {
  opciones: OpcionesGasto;
  desdeCaja: boolean;
  borrador?: BorradorFactura;
  onGuardado: (info: GastoGuardado) => void;
}) {
  const hoy = isoDate(new Date());
  const [gastoId, setGastoId] = useState(nuevoIdGasto);
  const [entradaId] = useState(nuevoIdInventario);
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [proveedor, setProveedor] = useState(borrador?.proveedor ?? '');
  const [proveedorDoc, setProveedorDoc] = useState(borrador?.proveedor_documento ?? '');
  const [numero, setNumero] = useState(borrador?.numero ?? '');
  const [fecha, setFecha] = useState(desdeCaja ? hoy : borrador?.fecha ?? hoy);
  const [lineas, setLineas] = useState<LineaEscrita[]>(() => {
    const desde = borrador?.lineas ?? [];
    if (desde.length === 0) return [lineaVacia()];
    return desde.map((l) => {
      const c = opciones.categorias.find((x) => x.id === l.categoria_id);
      return { ...lineaVacia(), descripcion: l.descripcion ?? '', categoria_id: c?.id ?? '', zona: l.zona ?? c?.zona_defecto ?? null, valor: l.valor ?? '' };
    });
  });
  const [ivaIncluido, setIvaIncluido] = useState<boolean | null>(borrador?.iva_incluido ?? null);
  const [iva, setIva] = useState(borrador?.iva ?? '');
  const [metodo, setMetodo] = useState<MetodoPago | null>(desdeCaja ? 'efectivo_caja' : null);
  const conCaja = metodo === 'efectivo_caja';
  const [stock, setStock] = useState<StockIngrediente[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [paso, setPaso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repetido, setRepetido] = useState(false);
  /** Rutas ya subidas con este id (si falla el guardado, el reintento no vuelve a subir). */
  const subidas = useRef<string[] | null>(null);

  const porId = useMemo(() => new Map(opciones.categorias.map((c) => [c.id, c])), [opciones]);
  const grupos = useMemo(
    () =>
      opciones.tipos
        .map((t) => ({ tipo: t, categorias: opciones.categorias.filter((c) => c.activa && c.tipo_id === t.id) }))
        .filter((g) => g.categorias.length > 0),
    [opciones]
  );
  const zonas = (Object.keys(ZONAS) as Zona[]).filter((z) => z !== 'personal' || opciones.es_admin);
  const esMercancia = (l: LineaEscrita) => porId.get(l.categoria_id)?.tipo_id === 'mercancia';
  const hayMercancia = lineas.some(esMercancia);
  const proveedorConocido = opciones.proveedores.some((p) => p.nombre.trim().toLowerCase() === proveedor.trim().toLowerCase());

  useEffect(() => {
    if (!hayMercancia || stock) return;
    void fetchStock().then(({ data }) => setStock(data ?? []));
  }, [hayMercancia, stock]);
  const ingPorId = useMemo(() => new Map((stock ?? []).map((i) => [i.id, i])), [stock]);
  const ingPorCategoria = useMemo(() => {
    const m = new Map<string, StockIngrediente[]>();
    for (const i of stock ?? []) m.set(i.categoria ?? 'Sin categoría', [...(m.get(i.categoria ?? 'Sin categoría') ?? []), i]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
  }, [stock]);

  const cambiar = (key: number, cambios: Partial<LineaEscrita>) => setLineas((prev) => prev.map((l) => (l.key === key ? { ...l, ...cambios } : l)));

  const cambiarAdjuntos = (nuevos: Adjunto[]) => {
    setAdjuntos(nuevos);
    subidas.current = null;
    setGastoId(nuevoIdGasto());
  };

  // Lo que se va a guardar (también para enseñar el total mientras se escribe).
  const importes = lineas.map((l) => parseEurosToCents(l.valor));
  const importesValidos = importes.every((x) => typeof x === 'number' && x > 0);
  const ivaCents = ivaIncluido === false ? parseEurosToCents(iva) : null;
  const ivaAparte = ivaIncluido === false && typeof ivaCents === 'number' && ivaCents >= 0 ? ivaCents : null;
  const sumaLineas = importes.reduce<number>((a, x) => a + (typeof x === 'number' && x > 0 ? x : 0), 0);
  const total = totalFactura([sumaLineas], ivaAparte);

  const validar = (): string | LineaFacturaRapida[] => {
    if (adjuntos.length === 0) return 'Haz la foto de la factura (es obligatoria).';
    if (!proveedor.trim()) return 'Elige o escribe el proveedor.';
    if (!numero.trim()) return 'Escribe el número de la factura (en un ticket del súper, el número del ticket).';
    if (!fecha) return 'Elige la fecha.';
    if (conCaja && fecha !== hoy) return 'Con el efectivo de la caja, la fecha tiene que ser la de hoy (sale de la caja abierta).';
    const vistos = new Set<number>();
    const envio: LineaFacturaRapida[] = [];
    for (const [n, l] of lineas.entries()) {
      const donde = `Línea ${n + 1}`;
      const c = porId.get(l.categoria_id);
      if (!c) return `${donde}: elige la categoría.`;
      if (!l.zona) return `${donde}: elige la zona.`;
      const imp = importes[n];
      if (typeof imp !== 'number' || imp <= 0) return `${donde}: escribe el valor, por ejemplo 39,60.`;
      let inventario: LineaFacturaRapida['inventario'] = null;
      const ing = l.insumoId !== null ? ingPorId.get(l.insumoId) : undefined;
      if (l.sumar && c.tipo_id === 'mercancia') {
        if (!ing) return `${donde}: elige el ingrediente que se suma al inventario (o desmarca «Sumar al inventario»).`;
        if (vistos.has(ing.id)) return `«${ing.nombre}» está en dos líneas: júntalas en una.`;
        vistos.add(ing.id);
        const base = aBase(l.cantidad, ing.cantidad_formato);
        if (base === null || base <= 0) return `${donde}: escribe la cantidad de «${ing.nombre}» que ha llegado.`;
        inventario = { insumo_id: ing.id, cantidad: base, unidad: 'base', cantidad_texto: textoEscrito(l.cantidad, ing) };
      }
      const descripcion = l.descripcion.trim() || (inventario && ing ? ing.nombre : '');
      if (!descripcion) return `${donde}: escribe qué es (el producto).`;
      envio.push({ descripcion, categoria_id: c.id, zona: l.zona, importe_centimos: imp, inventario });
    }
    if (ivaIncluido === null) return 'Indica si los valores llevan IVA.';
    if (ivaIncluido === false && (typeof ivaCents !== 'number' || ivaCents < 0)) return 'Escribe el IVA total de la factura (0 si no lleva).';
    if (!metodo) return 'Elige cómo se pagó.';
    return envio;
  };

  const guardar = async (confirmarRepetido: boolean) => {
    const envio = validar();
    if (typeof envio === 'string') {
      setError(envio);
      return;
    }
    setSaving(true);
    setError(null);
    setRepetido(false);
    let rutas = subidas.current;
    if (!rutas) {
      setPaso('Subiendo la foto…');
      const r = await subirArchivos(gastoId, adjuntos, new Date());
      if (!r.rutas) {
        setSaving(false);
        setPaso(null);
        setError(r.error);
        return;
      }
      rutas = r.rutas;
      subidas.current = rutas;
    }
    setPaso('Guardando…');
    const datos: DatosFacturaRapida = {
      fecha,
      proveedor: proveedor.trim(),
      proveedor_documento: proveedorDoc.trim() || null,
      numero: numero.trim(),
      metodo_pago: metodo as MetodoPago,
      iva_incluido: ivaIncluido as boolean,
      iva_centimos: ivaIncluido === false ? (ivaCents as number) : null,
      notas: null,
      confirmar_repetido: confirmarRepetido,
      lineas: envio,
    };
    const { data, error: err, codigo } = await registrarFacturaRapida(gastoId, datos, rutas, entradaId);
    setSaving(false);
    setPaso(null);
    if (!data) {
      if (codigo === 'GASTO_REPETIDO') setRepetido(true);
      setError(err);
      return;
    }
    const entrada = data.entrada ?? null;
    onGuardado({
      gastoId,
      total: data.total_centimos ?? total,
      proveedor: proveedor.trim(),
      porRepartir: data.estado === 'por_repartir',
      conCaja,
      mercanciaPendiente: false,
      entrada: entrada
        ? entrada.map((l) => ({
            insumo_id: l.insumo_id,
            nombre: l.nombre,
            unidad: l.unidad,
            formato: l.formato,
            cantidad_formato: l.cantidad_formato,
            cantidad_base: l.cantidad_base,
            precio_anterior: l.precio_anterior ?? 0,
            precio_nuevo: l.precio_anterior !== undefined ? (l.precio_nuevo ?? null) : null,
          }))
        : null,
      repartoFallo: null,
      preciosCambiados: (entrada ?? []).filter((l) => l.precio_cambiado || (l.precio_nuevo ?? null) !== null).map((l) => l.nombre),
      sinPrecio: data.sin_precio ?? [],
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void guardar(false);
  };

  // IVA de cada línea (para enseñar «+ IVA» al lado) cuando se escribe aparte.
  const ivaPorLinea = ivaAparte !== null && importesValidos ? repartirIva(importes as number[], ivaAparte) : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {/* 1. Foto */}
      <section aria-labelledby="fr-foto">
        <h2 id="fr-foto" className="mb-2 text-sm font-semibold text-carbon/85">
          1. Foto de la factura <span className="font-normal text-carbon/55">(obligatoria)</span>
        </h2>
        <SelectorArchivos adjuntos={adjuntos} onChange={cambiarAdjuntos} onError={setError} onPreparando={setPreparando} disabled={saving} />
      </section>

      {/* 2. Proveedor, número y fecha */}
      <section aria-labelledby="fr-prov" className="space-y-3">
        <h2 id="fr-prov" className="text-sm font-semibold text-carbon/85">2. Proveedor, nº de factura y fecha</h2>
        <div>
          <label htmlFor="fr-proveedor" className="mb-1 block text-xs font-semibold text-carbon/80">Proveedor</label>
          <input
            id="fr-proveedor"
            list="fr-proveedores"
            value={proveedor}
            onChange={(e) => setProveedor(e.target.value)}
            maxLength={120}
            autoComplete="off"
            placeholder="Elige de la lista o escribe uno nuevo"
            className={inputClass}
          />
          <datalist id="fr-proveedores">
            {opciones.proveedores.map((p) => (
              <option key={p.id} value={p.nombre} />
            ))}
          </datalist>
        </div>
        {proveedor.trim() && !proveedorConocido && (
          <div>
            <label htmlFor="fr-cif" className="mb-1 block text-xs font-semibold text-carbon/80">
              Proveedor nuevo · CIF / NIF <span className="font-normal text-carbon/55">(opcional)</span>
            </label>
            <input id="fr-cif" value={proveedorDoc} onChange={(e) => setProveedorDoc(e.target.value)} maxLength={30} className={inputClass} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="fr-numero" className="mb-1 block text-xs font-semibold text-carbon/80">Nº de factura</label>
            <input id="fr-numero" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={60} className={inputClass} />
          </div>
          <div>
            <label htmlFor="fr-fecha" className="mb-1 block text-xs font-semibold text-carbon/80">Fecha</label>
            <input
              id="fr-fecha"
              type="date"
              value={fecha}
              max={hoy}
              disabled={conCaja}
              onChange={(e) => setFecha(e.target.value)}
              className={`${inputClass} disabled:bg-carbon/5`}
            />
          </div>
        </div>
      </section>

      {/* 3. Líneas */}
      <section aria-labelledby="fr-lineas">
        <h2 id="fr-lineas" className="mb-1 text-sm font-semibold text-carbon/85">3. Lo que trae la factura</h2>
        <p className="mb-2 text-xs text-carbon/60">Una línea por producto, con el valor total de la línea (no por unidad).</p>
        <ol className="space-y-3">
          {lineas.map((l, n) => {
            const c = porId.get(l.categoria_id);
            const merc = c?.tipo_id === 'mercancia';
            const ing = l.insumoId !== null ? ingPorId.get(l.insumoId) : undefined;
            return (
              <li key={l.key} className="rounded-r-md border border-carbon/15 bg-white p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-carbon/55">Línea {n + 1}</span>
                  {lineas.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLineas((prev) => prev.filter((x) => x.key !== l.key))}
                      aria-label={`Quitar la línea ${n + 1}`}
                      className={`inline-flex items-center gap-1 text-xs font-semibold text-carbon/60 hover:text-vino ${focusRing}`}
                    >
                      <Trash2 size={14} aria-hidden="true" /> Quitar
                    </button>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-carbon/75 sm:col-span-2">
                    Producto
                    <input
                      value={l.descripcion}
                      onChange={(e) => cambiar(l.key, { descripcion: e.target.value })}
                      maxLength={200}
                      placeholder={ing ? ing.nombre : 'Coca-Cola lata, Fairy…'}
                      className={`${inputClass} mt-1`}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-carbon/75">
                    Categoría
                    <select
                      value={l.categoria_id}
                      onChange={(e) => {
                        const nueva = porId.get(e.target.value);
                        cambiar(l.key, {
                          categoria_id: e.target.value,
                          zona: nueva?.zona_defecto && (nueva.zona_defecto !== 'personal' || opciones.es_admin) ? nueva.zona_defecto : null,
                          sumar: nueva?.tipo_id === 'mercancia' ? l.sumar : false,
                        });
                      }}
                      className={`${selectClass} mt-1`}
                    >
                      <option value="">— Elegir —</option>
                      {grupos.map(({ tipo, categorias }) => (
                        <optgroup key={tipo.id} label={tipo.nombre}>
                          {categorias.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.nombre}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-carbon/75">
                    Zona
                    <select value={l.zona ?? ''} onChange={(e) => cambiar(l.key, { zona: (e.target.value || null) as Zona | null })} className={`${selectClass} mt-1`}>
                      <option value="">— Elegir —</option>
                      {zonas.map((z) => (
                        <option key={z} value={z}>
                          {ZONAS[z]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-carbon/75">
                    Valor (€)
                    <input
                      value={l.valor}
                      onChange={(e) => cambiar(l.key, { valor: e.target.value })}
                      inputMode="decimal"
                      placeholder="0,00"
                      className={`${inputClass} mt-1 text-right tabular-nums`}
                    />
                    {ivaPorLinea && ivaPorLinea[n] > 0 && <span className="mt-0.5 block text-right font-normal text-carbon/55">+ IVA {formatEuros(ivaPorLinea[n])}</span>}
                  </label>
                  {merc && (
                    <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold text-carbon/85">
                      <input type="checkbox" checked={l.sumar} onChange={(e) => cambiar(l.key, { sumar: e.target.checked })} className="h-4 w-4 accent-vino" />
                      Sumar al inventario
                    </label>
                  )}
                </div>
                {merc && l.sumar && (
                  <div className="mt-3 space-y-2 rounded-r-sm bg-piedra-suave/40 p-2.5">
                    {!stock ? (
                      <p className="text-sm text-carbon/60">Cargando los ingredientes…</p>
                    ) : stock.length === 0 ? (
                      <p className="text-sm text-carbon/60">Todavía no hay ingredientes con «Controlar stock»: esta línea queda solo como gasto.</p>
                    ) : (
                      <>
                        <label className="block text-xs font-semibold text-carbon/75">
                          Ingrediente
                          <select
                            value={l.insumoId ?? ''}
                            onChange={(e) => cambiar(l.key, { insumoId: e.target.value ? Number(e.target.value) : null, cantidad: CANTIDAD_VACIA })}
                            className={`${selectClass} mt-1`}
                          >
                            <option value="">— Elegir —</option>
                            {ingPorCategoria.map(([cat, lista]) => (
                              <optgroup key={cat} label={cat}>
                                {lista.map((i) => (
                                  <option key={i.id} value={i.id}>
                                    {i.nombre}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </label>
                        {ing && <CantidadFormato ingrediente={ing} valor={l.cantidad} onChange={(v) => cambiar(l.key, { cantidad: v })} disabled={saving} />}
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          onClick={() => setLineas((prev) => (prev.length >= 30 ? prev : [...prev, lineaVacia()]))}
          disabled={lineas.length >= 30}
          className={`btn-outline-vino mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-sm ${focusRing}`}
        >
          <Plus size={16} aria-hidden="true" /> Añadir línea
        </button>
      </section>

      {/* 4. IVA */}
      <section aria-labelledby="fr-iva">
        <h2 id="fr-iva" className="mb-2 text-sm font-semibold text-carbon/85">4. ¿Los valores llevan IVA?</h2>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="¿Los valores llevan IVA?">
          <button type="button" aria-pressed={ivaIncluido === true} onClick={() => setIvaIncluido(true)} className={chip(ivaIncluido === true)}>
            Sí, llevan IVA
          </button>
          <button type="button" aria-pressed={ivaIncluido === false} onClick={() => setIvaIncluido(false)} className={chip(ivaIncluido === false)}>
            No, el IVA va aparte
          </button>
        </div>
        {ivaIncluido === false && (
          <div className="mt-2 max-w-xs">
            <label htmlFor="fr-ivatotal" className="mb-1 block text-xs font-semibold text-carbon/80">IVA total de la factura (€)</label>
            <input id="fr-ivatotal" value={iva} onChange={(e) => setIva(e.target.value)} inputMode="decimal" placeholder="0,00" className={`${inputClass} text-right tabular-nums`} />
          </div>
        )}
      </section>

      {/* 5. Cómo se pagó */}
      <section aria-labelledby="fr-pago">
        <h2 id="fr-pago" className="mb-2 text-sm font-semibold text-carbon/85">5. ¿Cómo se pagó?</h2>
        {!desdeCaja && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Cómo se pagó">
            {(['efectivo_caja', ...METODOS_FORMULARIO] as MetodoPago[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={metodo === m}
                onClick={() => {
                  setMetodo(m);
                  if (m === 'efectivo_caja') setFecha(hoy);
                }}
                className={chip(metodo === m)}
              >
                {METODOS_PAGO[m]}
              </button>
            ))}
          </div>
        )}
        {conCaja && (
          <p className={`rounded-r-sm bg-piedra-suave/60 px-3 py-2 text-sm text-carbon/80 ${desdeCaja ? '' : 'mt-2'}`}>
            <strong>Efectivo de la caja.</strong> Al guardar se apunta también la salida de caja en la jornada de hoy: el cierre la descontará. La caja tiene que
            estar iniciada.
          </p>
        )}
      </section>

      {/* 6. Total y Guardar */}
      <section aria-labelledby="fr-total" className="rounded-r-md border border-carbon/15 bg-white p-3">
        <h2 id="fr-total" className="sr-only">Total</h2>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-carbon/80">Total</span>
          <span className="font-display text-2xl font-semibold tabular-nums text-vino" aria-live="polite">
            {formatEuros(total)}
          </span>
        </div>
        {ivaAparte !== null && (
          <p className="text-right text-xs text-carbon/60">
            {formatEuros(sumaLineas)} + IVA {formatEuros(ivaAparte)}
          </p>
        )}
        <p className="mt-1 text-xs text-carbon/60">Comprueba que coincide con el total de la factura.</p>
      </section>

      {error && <Notice kind="error">{error}</Notice>}
      {repetido && (
        <button type="button" onClick={() => void guardar(true)} disabled={saving} className={`btn-outline-vino w-full ${focusRing}`}>
          <CheckCircle2 size={16} aria-hidden="true" /> No es la misma: guardar igualmente
        </button>
      )}
      <SubmitButton loading={saving} loadingText={paso ?? 'Guardando…'} disabled={preparando}>
        {conCaja ? 'Pagar con la caja y guardar' : 'Guardar factura'}
        {total > 0 ? ` · ${formatEuros(total)}` : ''}
      </SubmitButton>
    </form>
  );
}
