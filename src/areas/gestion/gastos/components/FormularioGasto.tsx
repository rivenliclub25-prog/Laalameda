import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Camera, CheckCircle2, FileText, Loader2, Paperclip, X } from 'lucide-react';
import { Notice, SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, isoDate, parseEurosToCents } from '@/plataforma/lib/formato';
import { reducirFoto } from '@/plataforma/lib/imagen';
import {
  nuevoIdGasto,
  pagarGastoConCaja,
  registrarGasto,
  subirArchivos,
  type ArchivoParaSubir,
} from '@/areas/gestion/gastos/api';
import {
  DOCUMENTOS,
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

const MAX_ARCHIVOS = 5;
const MAX_BYTES = 10 * 1024 * 1024;

interface Adjunto extends ArchivoParaSubir {
  clave: string;
  nombre: string;
  /** Vista previa (solo fotos). */
  url: string | null;
}

const inputClass =
  'w-full rounded-r-sm border border-carbon/25 bg-white px-3 py-2.5 text-base outline-none focus:border-vino sm:text-sm';
const chip = (activo: boolean) =>
  `rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${focusRing} ${
    activo ? 'border-vino bg-vino text-white' : 'border-carbon/25 bg-white text-carbon/80 hover:border-vino hover:text-vino'
  }`;

/**
 * Registrar un gasto con la foto de su justificante (GASTOS.md §6). Con `desdeCaja`, el método queda
 * fijado en «Efectivo de la caja» y al guardar se crea también la salida de caja (G-D2).
 */
export function FormularioGasto({
  opciones,
  desdeCaja,
  onGuardado,
}: {
  opciones: OpcionesGasto;
  desdeCaja: boolean;
  onGuardado: (info: { total: number; proveedor: string; porRepartir: boolean }) => void;
}) {
  const [gastoId, setGastoId] = useState(nuevoIdGasto);
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [preparando, setPreparando] = useState(false);
  const [documento, setDocumento] = useState<Documento>('factura');
  const [elegidas, setElegidas] = useState<{ categoria_id: string; zona: Zona | null }[]>([]);
  const [proveedor, setProveedor] = useState('');
  const [proveedorDoc, setProveedorDoc] = useState('');
  const [fecha, setFecha] = useState(() => isoDate(new Date()));
  const [total, setTotal] = useState('');
  const [numero, setNumero] = useState('');
  const [iva, setIva] = useState('');
  const [concepto, setConcepto] = useState('');
  const [metodo, setMetodo] = useState<MetodoPago | null>(desdeCaja ? 'efectivo_caja' : null);
  const [respaldo, setRespaldo] = useState(false);
  const [notas, setNotas] = useState('');
  const [verMas, setVerMas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [paso, setPaso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repetido, setRepetido] = useState(false);
  const camara = useRef<HTMLInputElement>(null);
  const archivo = useRef<HTMLInputElement>(null);
  /** Rutas ya subidas con este id (si falla el guardado, el reintento no vuelve a subir). */
  const subidas = useRef<string[] | null>(null);

  const categorias = useMemo(() => opciones.categorias.filter((c) => c.activa), [opciones]);
  const porId = useMemo(() => new Map(opciones.categorias.map((c) => [c.id, c])), [opciones]);
  const grupos = useMemo(
    () =>
      opciones.tipos
        .map((t) => ({ tipo: t, categorias: categorias.filter((c) => c.tipo_id === t.id) }))
        .filter((g) => g.categorias.length > 0),
    [opciones, categorias]
  );

  // Liberar las vistas previas al salir.
  const adjuntosRef = useRef(adjuntos);
  adjuntosRef.current = adjuntos;
  useEffect(() => () => adjuntosRef.current.forEach((a) => a.url && URL.revokeObjectURL(a.url)), []);

  /** Cambiar las fotos invalida lo ya subido: id nuevo. */
  const cambiarAdjuntos = (nuevos: Adjunto[]) => {
    setAdjuntos(nuevos);
    subidas.current = null;
    setGastoId(nuevoIdGasto());
  };

  const anadirArchivos = async (lista: FileList | null) => {
    if (!lista || lista.length === 0) return;
    setError(null);
    const hueco = MAX_ARCHIVOS - adjuntos.length;
    if (hueco <= 0) {
      setError(`Como mucho ${MAX_ARCHIVOS} fotos o PDF por gasto.`);
      return;
    }
    setPreparando(true);
    const nuevos: Adjunto[] = [];
    try {
      for (const f of Array.from(lista).slice(0, hueco)) {
        if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
          if (f.size > MAX_BYTES) throw new Error(`«${f.name}» pesa más de 10 MB.`);
          nuevos.push({ clave: nuevoIdGasto(), nombre: f.name, blob: f, extension: 'pdf', tipo: 'application/pdf', url: null });
        } else {
          const blob = await reducirFoto(f);
          nuevos.push({ clave: nuevoIdGasto(), nombre: f.name || 'Foto', blob, extension: 'jpg', tipo: 'image/jpeg', url: URL.createObjectURL(blob) });
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido leer el archivo.');
    }
    setPreparando(false);
    if (nuevos.length) cambiarAdjuntos([...adjuntos, ...nuevos]);
  };

  const quitarAdjunto = (clave: string) => {
    const a = adjuntos.find((x) => x.clave === clave);
    if (a?.url) URL.revokeObjectURL(a.url);
    cambiarAdjuntos(adjuntos.filter((x) => x.clave !== clave));
  };

  const alternarCategoria = (c: CategoriaGasto) => {
    setElegidas((prev) =>
      prev.some((e) => e.categoria_id === c.id) ? prev.filter((e) => e.categoria_id !== c.id) : [...prev, { categoria_id: c.id, zona: c.zona_defecto }]
    );
  };

  const hayMercancia = elegidas.some((e) => porId.get(e.categoria_id)?.tipo_id === 'mercancia');
  const totalCents = parseEurosToCents(total);
  const ivaCents = parseEurosToCents(iva);
  const esCuentaCobro = documento === 'cuenta_cobro';

  const validar = (): string | null => {
    if (adjuntos.length === 0) return 'Haz la foto del justificante (es obligatoria).';
    if (elegidas.length === 0) return 'Elige en qué se ha gastado.';
    const sinZona = elegidas.find((e) => !e.zona);
    if (sinZona) return `Elige la zona de «${porId.get(sinZona.categoria_id)?.nombre ?? 'la categoría'}».`;
    if (!proveedor.trim()) return esCuentaCobro ? 'Escribe quién cobra.' : 'Escribe el proveedor.';
    if (!fecha) return 'Elige la fecha.';
    if (typeof totalCents !== 'number' || totalCents <= 0) return 'Escribe el total, por ejemplo 23,40.';
    if (ivaCents === undefined || (typeof ivaCents === 'number' && ivaCents > totalCents)) return 'El IVA no es válido (no puede ser mayor que el total).';
    if (!metodo) return 'Elige cómo se pagó.';
    if (respaldo && hayMercancia) return 'La mercancía (comida y bebida) siempre la paga el bar: quita el Respaldo.';
    return null;
  };

  const guardar = async (confirmarRepetido: boolean) => {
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
      origen: respaldo ? 'respaldo' : 'bar',
      notas: notas.trim() || null,
      lineas: elegidas.map((e) => ({ categoria_id: e.categoria_id, zona: e.zona })),
      confirmar_repetido: confirmarRepetido,
    };
    const { data, error: err, codigo } = desdeCaja
      ? await pagarGastoConCaja(gastoId, datos, rutas)
      : await registrarGasto(gastoId, datos, rutas);
    setSaving(false);
    setPaso(null);
    if (!data) {
      if (codigo === 'GASTO_REPETIDO') setRepetido(true);
      setError(err);
      return;
    }
    onGuardado({ total: totalCents as number, proveedor: proveedor.trim(), porRepartir: data.estado === 'por_repartir' });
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
        <div className="flex flex-wrap gap-2">
          {adjuntos.map((a) => (
            <div key={a.clave} className="relative h-24 w-20 overflow-hidden rounded-r-sm border border-carbon/20 bg-white">
              {a.url ? (
                <img src={a.url} alt={`Foto ${a.nombre}`} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-1 text-center text-[10px] text-carbon/70">
                  <FileText size={22} className="text-vino" aria-hidden="true" />
                  <span className="mt-1 line-clamp-2 break-all">{a.nombre}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => quitarAdjunto(a.clave)}
                disabled={saving}
                className={`absolute right-0.5 top-0.5 rounded-full bg-carbon/70 p-0.5 text-white ${focusRing}`}
                aria-label={`Quitar ${a.nombre}`}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          {adjuntos.length < MAX_ARCHIVOS && (
            <>
              <button
                type="button"
                onClick={() => camara.current?.click()}
                disabled={preparando || saving}
                className={`flex h-24 w-28 flex-col items-center justify-center gap-1 rounded-r-sm border-2 border-dashed border-vino/50 bg-vino/5 text-sm font-semibold text-vino hover:bg-vino/10 ${focusRing}`}
              >
                {preparando ? <Loader2 size={22} className="animate-spin" aria-hidden="true" /> : <Camera size={24} aria-hidden="true" />}
                {adjuntos.length ? 'Otra foto' : 'Hacer foto'}
              </button>
              <button
                type="button"
                onClick={() => archivo.current?.click()}
                disabled={preparando || saving}
                className={`flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-r-sm border border-carbon/25 bg-white text-xs font-semibold text-carbon/70 hover:border-vino hover:text-vino ${focusRing}`}
              >
                <Paperclip size={20} aria-hidden="true" /> Foto o PDF guardado
              </button>
            </>
          )}
        </div>
        <input
          ref={camara}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            anadirArchivos(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={archivo}
          type="file"
          accept="image/*,application/pdf"
          multiple
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            anadirArchivos(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="¿Qué documento es?">
          {(Object.keys(DOCUMENTOS) as Documento[]).map((d) => (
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
        <p className="mb-2 text-xs text-carbon/60">Marca todas las que haya en el papel. Con más de una, el admin reparte los importes después.</p>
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
                </div>
              );
            })}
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
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="g-fecha" className="mb-1 block text-xs font-semibold text-carbon/80">Fecha del documento</label>
            <input id="g-fecha" type="date" value={fecha} max={isoDate(new Date())} onChange={(e) => setFecha(e.target.value)} className={inputClass} />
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
          {verMas ? 'Ocultar los datos opcionales' : esCuentaCobro ? '+ Documento de identidad y concepto (opcional)' : '+ Nº de factura, IVA y concepto (opcional)'}
        </button>
        {verMas && (
          <div className="grid gap-3 sm:grid-cols-2">
            {!esCuentaCobro && (
              <div>
                <label htmlFor="g-numero" className="mb-1 block text-xs font-semibold text-carbon/80">Nº de factura</label>
                <input id="g-numero" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={60} className={inputClass} />
              </div>
            )}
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
        {desdeCaja ? (
          <p className="rounded-r-sm bg-piedra-suave/60 px-3 py-2 text-sm text-carbon/80">
            <strong>Efectivo de la caja.</strong> Al guardar, se apunta también la salida de caja
            {typeof totalCents === 'number' && totalCents > 0 ? ` de ${formatEuros(totalCents)}` : ''}: el cierre cuadrará.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Cómo se pagó">
              {METODOS_FORMULARIO.map((m) => (
                <button key={m} type="button" aria-pressed={metodo === m} onClick={() => setMetodo(m)} className={chip(metodo === m)}>
                  {METODOS_PAGO[m]}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-carbon/60">¿Pagado con el efectivo de la caja? Regístralo desde el TPV: Efectivo → Sacar → Pagar un gasto.</p>
          </>
        )}

        {opciones.es_admin && !desdeCaja && (
          <label className="mt-3 flex items-start gap-2 text-sm text-carbon/85">
            <input type="checkbox" checked={respaldo} onChange={(e) => setRespaldo(e.target.checked)} className="mt-1 h-4 w-4 accent-vino" />
            <span>
              <strong>Respaldo</strong>: lo paga dinero de fuera del bar (dueño o socio). No resta del beneficio del bar.
              {respaldo && hayMercancia && <span className="block font-semibold text-vino">La mercancía siempre la paga el bar.</span>}
            </span>
          </label>
        )}
      </section>

      <div>
        <label htmlFor="g-notas" className="mb-1 block text-xs font-semibold text-carbon/80">Notas (opcional)</label>
        <textarea id="g-notas" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500} rows={2} className={inputClass} />
      </div>

      {error && <Notice kind="error">{error}</Notice>}
      {repetido && (
        <button type="button" onClick={() => guardar(true)} disabled={saving} className={`btn-outline-vino w-full ${focusRing}`}>
          <CheckCircle2 size={16} aria-hidden="true" /> No es el mismo: guardar igualmente
        </button>
      )}
      <SubmitButton loading={saving} loadingText={paso ?? 'Guardando…'} disabled={preparando}>
        {desdeCaja ? 'Pagar con la caja y guardar' : 'Guardar gasto'}
        {typeof totalCents === 'number' && totalCents > 0 ? ` · ${formatEuros(totalCents)}` : ''}
      </SubmitButton>
    </form>
  );
}
