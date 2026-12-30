import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, isoDate, parseEurosToCents } from '@/plataforma/lib/formato';
import { nuevoIdGasto, pagarGastoConCaja, registrarGasto, repartirGastoPersonal, subirArchivos, type LineaReparto } from '@/areas/gestion/gastos/api';
import {
  LineasEntrada,
  fetchStock,
  lineaEntradaVacia,
  nuevoIdInventario,
  prepararLineasEntrada,
  registrarEntradaConFactura,
  type LineaEntradaEscrita,
  type LineaEntradaFactura,
  type LineaEntradaResultado,
  type StockIngrediente,
} from '@/areas/gestion/inventario';
import { SelectorArchivos, type Adjunto } from '@/areas/gestion/gastos/components/SelectorArchivos';
import {
  DOCUMENTOS,
  DOCUMENTOS_FORMULARIO,
  METODOS_FORMULARIO,
  METODOS_PAGO,
  ZONAS,
  type CategoriaGasto,
  type DatosGasto,
  type Documento,
  type MetodoPago,
  type OpcionesGasto,
  type Zona,
} from '@/areas/gestion/gastos/types';

const inputClass =
  'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino sm:text-sm';
const chip = (activo: boolean) =>
  `rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${focusRing} ${
    activo ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/80 hover:border-vino hover:text-vino'
  }`;

/**
 * Registrar un gasto con la foto de su justificante (GASTOS.md §6). Con «Efectivo de la caja» (elegido aquí o
 * fijado con `desdeCaja`, desde el TPV) al guardar se crea también la salida de caja (G-D2); solo con la fecha de
 * hoy, porque la salida se apunta en la jornada abierta.
 * INV5b: con varias categorías se puede poner el importe de cada una (queda repartido); con Mercancía, «¿Ha llegado ya
 * la mercancía?» apunta su entrada en Inventario al guardar (primero la factura, después la entrada: si la entrada falla,
 * la factura queda guardada y se puede reintentar).
 */
export interface GastoGuardado {
  gastoId: string;
  total: number;
  proveedor: string;
  porRepartir: boolean;
  conCaja: boolean;
  /** Tiene Mercancía y no se apuntó su entrada (queda «Sin entrada»). */
  mercanciaPendiente: boolean;
  /** Lo que sumó la entrada y los precios que cambió. */
  entrada: LineaEntradaResultado[] | null;
  /** Si el reparto escrito no se pudo guardar (la factura queda «Por repartir»). */
  repartoFallo: string | null;
  /** Factura rápida: ingredientes cuyo precio se actualizó. */
  preciosCambiados?: string[];
  /** Factura rápida: ingredientes que sumaron stock sin cambiar el precio (valores con IVA y sin IVA por defecto). */
  sinPrecio?: string[];
}

export function FormularioGasto({
  opciones,
  desdeCaja,
  onGuardado,
}: {
  opciones: OpcionesGasto;
  desdeCaja: boolean;
  onGuardado: (info: GastoGuardado) => void;
}) {
  const [gastoId, setGastoId] = useState(nuevoIdGasto);
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [documento, setDocumento] = useState<Documento>('factura');
  const [elegidas, setElegidas] = useState<{ categoria_id: string; zona: Zona | null; importe: string }[]>([]);
  const [proveedor, setProveedor] = useState('');
  const [proveedorDoc, setProveedorDoc] = useState('');
  const [fecha, setFecha] = useState(() => isoDate(new Date()));
  const [total, setTotal] = useState('');
  const [numero, setNumero] = useState('');
  const [iva, setIva] = useState('');
  const [concepto, setConcepto] = useState('');
  const [metodo, setMetodo] = useState<MetodoPago | null>(desdeCaja ? 'efectivo_caja' : null);
  const [respaldo, setRespaldo] = useState(false);
  const conCaja = metodo === 'efectivo_caja';
  const hoy = isoDate(new Date());
  const [notas, setNotas] = useState('');
  const [verMas, setVerMas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [paso, setPaso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repetido, setRepetido] = useState(false);
  /** Rutas ya subidas con este id (si falla el guardado, el reintento no vuelve a subir). */
  const subidas = useRef<string[] | null>(null);
  // Mercancía que llega con la factura (INV5b)
  const [stock, setStock] = useState<StockIngrediente[] | null>(null);
  const [llegaAhora, setLlegaAhora] = useState(true);
  const [lineasEntrada, setLineasEntrada] = useState<LineaEntradaEscrita[]>(() => [lineaEntradaVacia()]);
  const [entradaId] = useState(nuevoIdInventario);
  /** La factura ya se guardó y falta la entrada (reintento). */
  const [guardado, setGuardado] = useState<GastoGuardado | null>(null);

  const categorias = useMemo(() => opciones.categorias.filter((c) => c.activa), [opciones]);
  const porId = useMemo(() => new Map(opciones.categorias.map((c) => [c.id, c])), [opciones]);
  const grupos = useMemo(
    () =>
      opciones.tipos
        .map((t) => ({ tipo: t, categorias: categorias.filter((c) => c.tipo_id === t.id) }))
        .filter((g) => g.categorias.length > 0),
    [opciones, categorias]
  );

  /** Cambiar las fotos invalida lo ya subido: id nuevo. */
  const cambiarAdjuntos = (nuevos: Adjunto[]) => {
    setAdjuntos(nuevos);
    subidas.current = null;
    setGastoId(nuevoIdGasto());
  };

  const alternarCategoria = (c: CategoriaGasto) => {
    setElegidas((prev) =>
      prev.some((e) => e.categoria_id === c.id) ? prev.filter((e) => e.categoria_id !== c.id) : [...prev, { categoria_id: c.id, zona: c.zona_defecto, importe: '' }]
    );
  };

  const hayMercancia = elegidas.some((e) => porId.get(e.categoria_id)?.tipo_id === 'mercancia');
  const conEntrada = hayMercancia && llegaAhora && documento !== 'cuenta_cobro';

  useEffect(() => {
    if (!hayMercancia || stock) return;
    fetchStock().then(({ data }) => setStock(data ?? []));
  }, [hayMercancia, stock]);
  const totalCents = parseEurosToCents(total);
  const ivaCents = parseEurosToCents(iva);
  const esCuentaCobro = documento === 'cuenta_cobro';

  const validar = (): string | null => {
    if (adjuntos.length === 0) return 'Haz la foto del justificante (es obligatoria).';
    if (elegidas.length === 0) return 'Elige en qué se ha gastado.';
    const sinZona = elegidas.find((e) => !e.zona);
    if (sinZona) return `Elige la zona de «${porId.get(sinZona.categoria_id)?.nombre ?? 'la categoría'}».`;
    if (!proveedor.trim()) return esCuentaCobro ? 'Escribe quién cobra.' : 'Escribe el proveedor.';
    if (!esCuentaCobro && !numero.trim()) return 'Escribe el número de la factura (en un ticket del súper, el número del ticket).';
    if (!fecha) return 'Elige la fecha.';
    if (typeof totalCents !== 'number' || totalCents <= 0) return 'Escribe el total, por ejemplo 23,40.';
    if (ivaCents === undefined || (typeof ivaCents === 'number' && ivaCents > totalCents)) return 'El IVA no es válido (no puede ser mayor que el total).';
    if (!metodo) return 'Elige cómo se pagó.';
    if (respaldo && hayMercancia) return 'La mercancía (comida y bebida) siempre la paga el bar: quita el Respaldo.';
    if (conCaja && fecha !== hoy) return 'Con el efectivo de la caja, la fecha tiene que ser la de hoy (sale de la caja abierta).';
    const reparto = repartoEscrito();
    if (typeof reparto === 'string') return reparto;
    const entrada = entradaEscrita();
    if (typeof entrada === 'string') return entrada;
    return null;
  };

  /** Con varias categorías e importes escritos: el reparto listo para guardar (null si no se escribió). */
  const repartoEscrito = (): LineaReparto[] | null | string => {
    if (elegidas.length < 2 || !elegidas.some((e) => e.importe.trim())) return null;
    const importes = elegidas.map((e) => parseEurosToCents(e.importe));
    if (importes.some((x) => typeof x !== 'number' || x < 0)) return 'Pon el importe de cada categoría (o déjalos todos en blanco y se reparte después).';
    const suma = (importes as number[]).reduce((a, b) => a + b, 0);
    if (typeof totalCents === 'number' && suma !== totalCents) {
      const falta = totalCents - suma;
      return falta > 0 ? `Los importes de las categorías no llegan al total: faltan ${formatEuros(falta)}.` : `Los importes de las categorías se pasan del total en ${formatEuros(-falta)}.`;
    }
    return elegidas.map((e, i) => ({ categoria_id: e.categoria_id, zona: e.zona as Zona, descripcion: null, importe_centimos: importes[i] as number }));
  };

  /** La mercancía que ha llegado, lista para mandar (null si no se apunta ahora). */
  const entradaEscrita = (): LineaEntradaFactura[] | null | string => {
    if (!conEntrada || !stock || stock.length === 0) return null;
    const envio = prepararLineasEntrada(lineasEntrada, stock);
    if (typeof envio === 'string') return envio;
    if (envio.length === 0) return 'Apunta lo que ha llegado (ingrediente y cantidad), o marca «Llega más tarde».';
    return envio;
  };

  /** Segundo paso: la entrada de la mercancía, con la factura ya guardada. */
  const apuntarEntrada = async (info: GastoGuardado, envio: LineaEntradaFactura[]) => {
    setSaving(true);
    setPaso('Sumando la mercancía…');
    const { data, error: err } = await registrarEntradaConFactura({
      id: entradaId,
      gastoId: info.gastoId,
      recepcionAt: new Date().toISOString(),
      lineas: envio,
      notas: null,
    });
    setSaving(false);
    setPaso(null);
    if (err) {
      setGuardado(info);
      setError(`La factura se guardó, pero la mercancía no: ${err} Corrígelo y pulsa «Reintentar la mercancía», o sigue sin apuntarla.`);
      return;
    }
    onGuardado({ ...info, mercanciaPendiente: false, entrada: data?.lineas ?? [] });
  };

  const guardar = async (confirmarRepetido: boolean) => {
    if (guardado) {
      const envio = entradaEscrita();
      if (typeof envio === 'string') return setError(envio);
      if (!envio) return onGuardado(guardado);
      setError(null);
      return apuntarEntrada(guardado, envio);
    }
    const problema = validar();
    if (problema) {
      setError(problema);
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
    const datos: DatosGasto = {
      documento,
      fecha,
      proveedor: proveedor.trim(),
      proveedor_documento: proveedorDoc.trim() || null,
      numero: esCuentaCobro ? null : numero.trim() || null,
      concepto: concepto.trim() || null,
      total_centimos: totalCents as number,
      iva_centimos: typeof ivaCents === 'number' ? ivaCents : null,
      metodo_pago: metodo as MetodoPago,
      origen: respaldo && !conCaja ? 'respaldo' : 'bar',
      notas: notas.trim() || null,
      lineas: elegidas.map((e) => ({ categoria_id: e.categoria_id, zona: e.zona })),
      confirmar_repetido: confirmarRepetido,
    };
    const { data, error: err, codigo } = conCaja
      ? await pagarGastoConCaja(gastoId, datos, rutas)
      : await registrarGasto(gastoId, datos, rutas);
    setSaving(false);
    setPaso(null);
    if (!data) {
      if (codigo === 'GASTO_REPETIDO') setRepetido(true);
      setError(err);
      return;
    }
    // El reparto escrito (si lo hay): si falla, la factura queda «Por repartir» y se avisa.
    const reparto = repartoEscrito();
    let repartoFallo: string | null = null;
    if (Array.isArray(reparto) && data.estado === 'por_repartir') {
      setSaving(true);
      setPaso('Guardando el reparto…');
      const r = await repartirGastoPersonal(gastoId, reparto);
      repartoFallo = r.error;
    }
    const info: GastoGuardado = {
      gastoId,
      total: totalCents as number,
      proveedor: proveedor.trim(),
      porRepartir: data.estado === 'por_repartir' && (!Array.isArray(reparto) || repartoFallo !== null),
      conCaja,
      mercanciaPendiente: hayMercancia && documento !== 'cuenta_cobro',
      entrada: null,
      repartoFallo,
    };
    const envio = entradaEscrita();
    if (Array.isArray(envio)) return apuntarEntrada(info, envio);
    setSaving(false);
    setPaso(null);
    onGuardado(info);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    guardar(false);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {/* 1. Foto y qué es */}
      <section aria-labelledby="g-foto">
        <h2 id="g-foto" className="mb-2 text-sm font-semibold text-carbon/85">
          1. Foto del justificante <span className="font-normal text-carbon/55">(obligatoria)</span>
        </h2>
        <SelectorArchivos adjuntos={adjuntos} onChange={cambiarAdjuntos} onError={setError} onPreparando={setPreparando} disabled={saving} />

        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="¿Qué documento es?">
          {DOCUMENTOS_FORMULARIO.map((d) => (
            <button key={d} type="button" aria-pressed={documento === d} onClick={() => setDocumento(d)} className={chip(documento === d)}>
              {DOCUMENTOS[d]}
            </button>
          ))}
        </div>
        {esCuentaCobro && (
          <p className="mt-1 text-xs text-carbon/60">Cuenta de cobro: quien cobra sin factura (un DJ, un arreglo puntual…).</p>
        )}
      </section>

      {/* 2. En qué se ha gastado */}
      <section aria-labelledby="g-cat">
        <h2 id="g-cat" className="mb-1 text-sm font-semibold text-carbon/85">2. ¿En qué se ha gastado?</h2>
        <p className="mb-2 text-xs text-carbon/60">Marca todas las que haya en el papel. Con más de una, puedes poner el importe de cada una (o dejarlo en blanco y repartirlo después).</p>
        <div className="space-y-3">
          {grupos.map(({ tipo, categorias: cats }) => (
            <div key={tipo.id}>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-carbon/50">{tipo.nombre}</p>
              <div className="flex flex-wrap gap-1.5">
                {cats.map((c) => {
                  const activa = elegidas.some((e) => e.categoria_id === c.id);
                  return (
                    <button key={c.id} type="button" aria-pressed={activa} onClick={() => alternarCategoria(c)} className={chip(activa)}>
                      {c.nombre}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {elegidas.length > 0 && (
          <div className="mt-3 space-y-2 rounded-r-sm border border-piedra/60 bg-piedra-suave/40 p-3">
            <p className="text-xs font-semibold text-carbon/70">¿Para dónde? (solo cámbialo si no encaja)</p>
            {elegidas.map((e) => {
              const c = porId.get(e.categoria_id);
              return (
                <div key={e.categoria_id} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-[8rem] text-sm font-semibold text-carbon/85">{c?.nombre}</span>
                  <div className="flex flex-wrap gap-1" role="group" aria-label={`Zona de ${c?.nombre}`}>
                    {(Object.keys(ZONAS) as Zona[])
                      .filter((z) => z !== 'personal' || opciones.es_admin)
                      .map((z) => (
                        <button
                          key={z}
                          type="button"
                          aria-pressed={e.zona === z}
                          onClick={() => setElegidas((prev) => prev.map((x) => (x.categoria_id === e.categoria_id ? { ...x, zona: z } : x)))}
                          className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${focusRing} ${
                            e.zona === z ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/70'
                          }`}
                        >
                          {ZONAS[z]}
                        </button>
                      ))}
                  </div>
                  {!e.zona && <span className="text-xs font-semibold text-vino">Elige la zona</span>}
                  {elegidas.length > 1 && (
                    <input
                      aria-label={`Importe de ${c?.nombre ?? 'la categoría'}`}
                      placeholder="Importe (opcional)"
                      inputMode="decimal"
                      value={e.importe}
                      onChange={(ev) => setElegidas((prev) => prev.map((x) => (x.categoria_id === e.categoria_id ? { ...x, importe: ev.target.value } : x)))}
                      className="ml-auto w-36 rounded-r-sm border border-carbon/25 bg-white px-2.5 py-1.5 text-right text-sm tabular-nums outline-none focus:border-vino"
                    />
                  )}
                </div>
              );
            })}
            {elegidas.length > 1 && elegidas.some((e) => e.importe.trim()) && <RepartoCuadra elegidas={elegidas} total={totalCents} />}
          </div>
        )}
      </section>

      {/* 3. Proveedor, fecha y total */}
      <section aria-labelledby="g-datos" className="space-y-3">
        <h2 id="g-datos" className="text-sm font-semibold text-carbon/85">3. {esCuentaCobro ? 'Quién cobra' : 'Proveedor'}, fecha y total</h2>
        <div>
          <label htmlFor="g-proveedor" className="mb-1 block text-xs font-semibold text-carbon/80">
            {esCuentaCobro ? 'Quién cobra (nombre)' : 'Proveedor'}
          </label>
          <input
            id="g-proveedor"
            list="g-proveedores"
            value={proveedor}
            onChange={(e) => setProveedor(e.target.value)}
            maxLength={120}
            autoComplete="off"
            className={inputClass}
          />
          <datalist id="g-proveedores">
            {opciones.proveedores.map((p) => (
              <option key={p.id} value={p.nombre} />
            ))}
          </datalist>
        </div>
        {!esCuentaCobro && (
          <div>
            <label htmlFor="g-numero" className="mb-1 block text-xs font-semibold text-carbon/80">Nº de factura</label>
            <input id="g-numero" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={60} className={inputClass} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="g-fecha" className="mb-1 block text-xs font-semibold text-carbon/80">Fecha del documento</label>
            <input
              id="g-fecha"
              type="date"
              value={fecha}
              max={hoy}
              disabled={conCaja}
              onChange={(e) => setFecha(e.target.value)}
              className={`${inputClass} disabled:bg-carbon/5`}
            />
          </div>
          <div>
            <label htmlFor="g-total" className="mb-1 block text-xs font-semibold text-carbon/80">Total (con IVA)</label>
            <div className="flex items-center overflow-hidden rounded-r-sm border border-carbon/25 bg-white focus-within:border-vino">
              <input
                id="g-total"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                className="min-w-0 flex-1 px-3 py-2.5 text-lg font-semibold tabular-nums outline-none"
              />
              <span className="px-3 text-carbon/60" aria-hidden="true">€</span>
            </div>
          </div>
        </div>

        <button type="button" onClick={() => setVerMas((v) => !v)} aria-expanded={verMas} className={`text-sm font-semibold text-vino hover:underline ${focusRing}`}>
          {verMas ? 'Ocultar los datos opcionales' : esCuentaCobro ? '+ Documento de identidad y concepto (opcional)' : '+ CIF, IVA y concepto (opcional)'}
        </button>
        {verMas && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="g-doc" className="mb-1 block text-xs font-semibold text-carbon/80">{esCuentaCobro ? 'DNI / NIE' : 'CIF / NIF'}</label>
              <input id="g-doc" value={proveedorDoc} onChange={(e) => setProveedorDoc(e.target.value)} maxLength={30} className={inputClass} />
            </div>
            {!esCuentaCobro && (
              <div>
                <label htmlFor="g-iva" className="mb-1 block text-xs font-semibold text-carbon/80">IVA (€)</label>
                <input id="g-iva" value={iva} onChange={(e) => setIva(e.target.value)} inputMode="decimal" placeholder="0,00" className={inputClass} />
              </div>
            )}
            <div className="sm:col-span-2">
              <label htmlFor="g-concepto" className="mb-1 block text-xs font-semibold text-carbon/80">Concepto</label>
              <input id="g-concepto" value={concepto} onChange={(e) => setConcepto(e.target.value)} maxLength={300} className={inputClass} />
            </div>
          </div>
        )}
      </section>

      {/* 4. Cómo se pagó */}
      <section aria-labelledby="g-pago">
        <h2 id="g-pago" className="mb-2 text-sm font-semibold text-carbon/85">4. ¿Cómo se pagó?</h2>
        {!desdeCaja && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Cómo se pagó">
            {(['efectivo_caja', ...METODOS_FORMULARIO] as MetodoPago[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={metodo === m}
                onClick={() => {
                  setMetodo(m);
                  if (m === 'efectivo_caja') {
                    // Sale hoy de la caja abierta (y la caja del bar no paga el Respaldo).
                    setFecha(hoy);
                    setRespaldo(false);
                  }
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
            <strong>Efectivo de la caja.</strong> Al guardar, se apunta también la salida de caja
            {typeof totalCents === 'number' && totalCents > 0 ? ` de ${formatEuros(totalCents)}` : ''} en la jornada de hoy: el cierre la
            descontará. La caja tiene que estar iniciada.
          </p>
        )}

        {opciones.es_admin && !conCaja && (
          <label className="mt-3 flex items-start gap-2 text-sm text-carbon/85">
            <input type="checkbox" checked={respaldo} onChange={(e) => setRespaldo(e.target.checked)} className="mt-1 h-4 w-4 accent-vino" />
            <span>
              <strong>Respaldo</strong>: lo paga dinero de fuera del bar (dueño o socio). No resta del beneficio del bar.
              {respaldo && hayMercancia && <span className="block font-semibold text-vino">La mercancía siempre la paga el bar.</span>}
            </span>
          </label>
        )}
      </section>

      {hayMercancia && documento !== 'cuenta_cobro' && (
        <section aria-labelledby="g-mercancia">
          <h2 id="g-mercancia" className="mb-1 text-sm font-semibold text-carbon/85">5. ¿Ha llegado ya la mercancía?</h2>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="¿Ha llegado ya la mercancía?">
            <button type="button" aria-pressed={llegaAhora} onClick={() => setLlegaAhora(true)} className={chip(llegaAhora)}>
              Sí, apuntarla ahora
            </button>
            <button type="button" aria-pressed={!llegaAhora} onClick={() => setLlegaAhora(false)} className={chip(!llegaAhora)}>
              Llega más tarde
            </button>
          </div>
          {llegaAhora ? (
            !stock ? (
              <p className="mt-2 text-sm text-carbon/60">Cargando los ingredientes…</p>
            ) : stock.length === 0 ? (
              <p className="mt-2 text-sm text-carbon/60">Todavía no hay ingredientes con «Controlar stock»: la factura se guarda sin entrada.</p>
            ) : (
              <div className="mt-3">
                <p className="mb-2 text-xs text-carbon/60">
                  Lo que suma al stock. Si pones el importe de un ingrediente, su precio se actualiza (sin IVA) y la rentabilidad se recalcula.
                </p>
                <LineasEntrada stock={stock} lineas={lineasEntrada} onChange={setLineasEntrada} disabled={saving} />
              </div>
            )
          ) : (
            <p className="mt-2 text-xs text-carbon/60">La factura queda «Sin entrada». Cuando llegue, se apunta en Inventario → «Llegó mercancía».</p>
          )}
        </section>
      )}

      <div>
        <label htmlFor="g-notas" className="mb-1 block text-xs font-semibold text-carbon/80">Notas (opcional)</label>
        <textarea id="g-notas" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500} rows={2} className={inputClass} />
      </div>

      {guardado && (
        <Notice kind="info">
          La factura ya está guardada. Solo falta la mercancía.{' '}
          <button type="button" onClick={() => onGuardado(guardado)} disabled={saving} className={`font-semibold text-vino underline ${focusRing}`}>
            Seguir sin apuntarla
          </button>
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {repetido && (
        <button type="button" onClick={() => guardar(true)} disabled={saving} className={`btn-outline-vino w-full ${focusRing}`}>
          <CheckCircle2 size={16} aria-hidden="true" /> No es el mismo: guardar igualmente
        </button>
      )}
      <SubmitButton loading={saving} loadingText={paso ?? 'Guardando…'} disabled={preparando}>
        {guardado ? 'Reintentar la mercancía' : conCaja ? 'Pagar con la caja y guardar' : 'Guardar gasto'}
        {!guardado && typeof totalCents === 'number' && totalCents > 0 ? ` · ${formatEuros(totalCents)}` : ''}
      </SubmitButton>
    </form>
  );
}

/** «Cuadra ✔» o lo que falta, mientras se escriben los importes de las categorías. */
function RepartoCuadra({ elegidas, total }: { elegidas: { importe: string }[]; total: number | null | undefined }) {
  const suma = elegidas.reduce((a, e) => a + (parseEurosToCents(e.importe) ?? 0), 0);
  if (typeof total !== 'number') return <p className="text-xs text-carbon/60">Escribe el total para comprobar el reparto.</p>;
  const falta = total - suma;
  return (
    <p className={`text-right text-xs font-semibold ${falta === 0 ? 'text-[#1f4a2b]' : 'text-[#7a4e00]'}`} role="status">
      {falta === 0 ? 'Cuadra con el total ✔' : falta > 0 ? `Faltan ${formatEuros(falta)}` : `Te pasas en ${formatEuros(-falta)}`}
    </p>
  );
}
