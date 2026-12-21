import { useMemo, useState, type ChangeEvent } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { ErrorExcel, leerExcel } from '@/plataforma/lib/xlsx';
import { descargarExcel } from '@/plataforma/lib/xlsxEscribir';
import { isoDate } from '@/plataforma/lib/formato';
import { formatPrecioCompra } from '@/nucleo/catalogo';
import { fetchEmparejamientos, fetchIngredientesAjustes, importarCatalogo, type FilaEnvioCatalogo, type InformeCatalogo } from '@/areas/gestion/inventario/api';
import { encenderPorDefecto, hojaCatalogo, leerCatalogo, proponer, type FilaCatalogo, type Propuesta } from '@/areas/gestion/inventario/catalogo';
import { formatBase } from '@/areas/gestion/inventario/logica';
import type { IngredienteAjustes, UnidadBase } from '@/areas/gestion/inventario/types';

const selectClass = `h-9 max-w-full rounded-r-sm border border-carbon/25 bg-white px-2 text-sm outline-none focus:border-vino ${focusRing}`;

const CONFIANZA: Record<Propuesta['confianza'], string> = {
  id: 'Por Id',
  guardado: 'Ya emparejado',
  nombre: 'Mismo nombre',
  dudoso: 'Parecido: revisa',
  nuevo: 'Nuevo',
};

interface Cargado {
  archivo: string;
  filas: FilaCatalogo[];
  ingredientes: IngredienteAjustes[];
  propuestas: Propuesta[];
}

/**
 * Importar y exportar el catálogo de inventario (INVENTARIO.md §7, INV2): lee «Inventario general» (y el precio de
 * «Productos»), propone qué ingrediente es cada fila, enseña qué pasaría y solo aplica si no hay errores.
 * Nunca borra ni cambia precio, medida o contenido de lo que ya existe. Solo admins.
 */
export function ImportarCatalogo({ onImportado }: { onImportado: () => void }) {
  const [cargado, setCargado] = useState<Cargado | null>(null);
  const [decisiones, setDecisiones] = useState<Map<number, number | null>>(new Map());
  const [encender, setEncender] = useState<Map<string, boolean>>(new Map());
  const [informe, setInforme] = useState<InformeCatalogo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'leer' | 'previa' | 'aplicar' | 'exportar' | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  const leer = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setInforme(null);
    setHecho(null);
    setOcupado('leer');
    try {
      const libro = await leerExcel(file);
      const { filas, error: err } = leerCatalogo(libro);
      if (err) throw new ErrorExcel(err);
      const [ing, emp] = await Promise.all([fetchIngredientesAjustes(), fetchEmparejamientos()]);
      if (ing.error || emp.error || !ing.data || !emp.data) throw new ErrorExcel(ing.error ?? emp.error ?? 'No se han podido cargar los ingredientes.');
      const guardados = new Map(emp.data.map((x) => [x.nombre_excel, x.insumo_id]));
      const propuestas = proponer(filas, ing.data, guardados);
      setCargado({ archivo: file.name, filas, ingredientes: ing.data, propuestas });
      setDecisiones(new Map(propuestas.map((p, n) => [n, p.insumoId])));
      setEncender(new Map([...new Set(filas.map((f) => f.categoria ?? ''))].map((c) => [c, encenderPorDefecto(c || null)])));
    } catch (er) {
      setCargado(null);
      setError(er instanceof ErrorExcel ? er.message : 'No se ha podido leer el archivo. ¿Es un Excel (.xlsx)?');
    } finally {
      setOcupado(null);
    }
  };

  const porId = useMemo(() => new Map((cargado?.ingredientes ?? []).map((i) => [i.id, i])), [cargado]);
  const categorias = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of cargado?.filas ?? []) m.set(f.categoria ?? '', (m.get(f.categoria ?? '') ?? 0) + 1);
    return [...m.entries()];
  }, [cargado]);
  const resumen = useMemo(() => {
    const r: Record<Propuesta['confianza'], number> = { id: 0, guardado: 0, nombre: 0, dudoso: 0, nuevo: 0 };
    for (const p of cargado?.propuestas ?? []) r[p.confianza]++;
    return r;
  }, [cargado]);

  const envio = (): FilaEnvioCatalogo[] =>
    (cargado?.filas ?? []).map((f, n) => ({
      fila: f.fila,
      nombre: f.nombre,
      categoria: f.categoria,
      unidad_base: f.unidad_base,
      cantidad_formato: f.cantidad_formato,
      formato: f.formato,
      precio: f.precio,
      insumo_id: decisiones.get(n) ?? null,
      controlar: encender.get(f.categoria ?? '') ?? false,
    }));

  const enviar = async (confirmar: boolean) => {
    if (!cargado) return;
    setError(null);
    setOcupado(confirmar ? 'aplicar' : 'previa');
    const { data, error: err } = await importarCatalogo(cargado.archivo, envio(), confirmar);
    setOcupado(null);
    if (err || !data) return setError(err ?? 'No se ha podido importar.');
    setInforme(data);
    if (confirmar && data.aplicada) {
      setHecho(`Importado: ${data.nuevos.length} ingredientes nuevos, ${data.emparejados} emparejados y ${data.encender} con «Controlar stock» encendido.`);
      setCargado(null);
      setInforme(null);
      onImportado();
    }
  };

  const cambiar = (fn: () => void) => {
    fn();
    setInforme(null);
  };

  const exportar = async () => {
    setOcupado('exportar');
    setError(null);
    const { data, error: err } = await fetchIngredientesAjustes();
    setOcupado(null);
    if (err || !data) return setError(err ?? 'No se han podido cargar los ingredientes.');
    descargarExcel(`inventario-catalogo-${isoDate(new Date())}.xlsx`, [hojaCatalogo(data)]);
  };

  return (
    <div className="max-w-[900px]">
      <div className="flex flex-wrap gap-2">
        <label className={`btn-vino inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
          {ocupado === 'leer' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <FileSpreadsheet size={16} aria-hidden="true" />}
          Importar catálogo (.xlsx)
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={leer} className="sr-only" />
        </label>
        <button type="button" onClick={exportar} disabled={ocupado !== null} className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
          {ocupado === 'exportar' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
          Descargar catálogo
        </button>
      </div>
      <p className="mt-2 text-xs text-carbon/60">
        Se lee la hoja <strong>«Inventario general»</strong> (Categoría, Producto, Medida y Contenido por envase) y el precio sin IVA de{' '}
        <strong>«Productos»</strong>. Crea los ingredientes que faltan y nunca cambia el precio, la medida ni el contenido de los que ya existen (eso se
        hace en Rentabilidad). El stock se importa aparte (INV3). «Descargar catálogo» lleva el Id de cada ingrediente.
      </p>

      {hecho && (
        <p className="mt-4 flex items-start gap-2 rounded-r-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" /> {hecho}
        </p>
      )}
      {error && (
        <div className="mt-4">
          <Notice kind="error">{error}</Notice>
        </div>
      )}

      {cargado && (
        <div className="mt-5 space-y-5">
          <p className="text-sm text-carbon/75">
            <strong>{cargado.archivo}</strong>: {cargado.filas.length} filas · {resumen.id + resumen.guardado + resumen.nombre} ya están en la web ·{' '}
            {resumen.nuevo} nuevas · {resumen.dudoso} con un nombre parecido para revisar.
          </p>

          <fieldset className="min-w-0 rounded-r-md border border-carbon/10 bg-white p-3">
            <legend className="px-1 text-xs font-semibold text-carbon/75">Encender «Controlar stock» en</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {categorias.map(([c, n]) => (
                <label key={c} className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={encender.get(c) ?? false}
                    onChange={(e) => cambiar(() => setEncender((m) => new Map(m).set(c, e.target.checked)))}
                    className="h-4 w-4 accent-vino"
                  />
                  {c || 'Sin categoría'} <span className="text-carbon/55">({n})</span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-carbon/55">Solo enciende: lo que ya estaba encendido no se apaga.</p>
          </fieldset>

          {resumen.dudoso > 0 && (
            <section>
              <h3 className="text-sm font-semibold text-carbon">Nombres parecidos: ¿es el mismo ingrediente?</h3>
              <p className="text-xs text-carbon/60">Por defecto se crea uno nuevo. Si es el mismo, elígelo para no duplicarlo.</p>
              <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-amber-200 bg-amber-50/40">
                {cargado.propuestas.map((p, n) => {
                  if (p.confianza !== 'dudoso') return null;
                  const f = cargado.filas[n];
                  const misma = cargado.ingredientes.filter((i) => i.unidad_base === f.unidad_base);
                  return (
                    <li key={f.fila} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      <span className="min-w-[180px] flex-1 text-sm">
                        <strong>{f.nombre}</strong> <span className="text-xs text-carbon/55">(fila {f.fila})</span>
                      </span>
                      <select
                        value={decisiones.get(n) ?? ''}
                        onChange={(e) => cambiar(() => setDecisiones((m) => new Map(m).set(n, e.target.value ? Number(e.target.value) : null)))}
                        className={selectClass}
                        aria-label={`Qué ingrediente es ${f.nombre}`}
                      >
                        <option value="">Crear nuevo</option>
                        {p.sugerencia && <option value={p.sugerencia.id}>Es «{p.sugerencia.nombre}»</option>}
                        <optgroup label="Otro ingrediente">
                          {misma
                            .filter((i) => i.id !== p.sugerencia?.id)
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.nombre}
                              </option>
                            ))}
                        </optgroup>
                      </select>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <details className="rounded-r-md border border-carbon/10 bg-white">
            <summary className={`cursor-pointer px-3 py-2 text-sm font-semibold ${focusRing}`}>Ver todas las filas</summary>
            <ul className="max-h-[420px] divide-y divide-carbon/10 overflow-auto">
              {cargado.filas.map((f, n) => {
                const p = cargado.propuestas[n];
                const id = decisiones.get(n) ?? null;
                const ing = id !== null ? porId.get(id) : undefined;
                return (
                  <li key={f.fila} className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5 text-sm">
                    <span className="w-12 text-xs text-carbon/50">{f.fila}</span>
                    <span className="min-w-[160px] flex-1">{f.nombre}</span>
                    <span className="text-xs text-carbon/60">
                      {f.cantidad_formato !== null ? formatBase(f.cantidad_formato, (f.unidad_base as UnidadBase) ?? 'ud') : '—'}
                      {f.precio !== null && ` · ${formatPrecioCompra(f.precio)}`}
                    </span>
                    <span className="w-56 text-right text-xs">
                      {ing ? (
                        <span className="text-carbon/70">→ {ing.nombre}</span>
                      ) : (
                        <span className="font-semibold text-vino">Se crea</span>
                      )}{' '}
                      <span className="text-carbon/45">· {CONFIANZA[p.confianza]}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => enviar(false)} disabled={ocupado !== null} className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
              {ocupado === 'previa' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Ver qué pasaría
            </button>
            {informe && !informe.aplicada && (
              <button
                type="button"
                onClick={() => enviar(true)}
                disabled={ocupado !== null || informe.errores.length > 0}
                className={`btn-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}
              >
                {ocupado === 'aplicar' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Importar
              </button>
            )}
          </div>

          {informe && (
            <section className="space-y-3 rounded-r-md border border-piedra/60 bg-piedra-suave/40 p-4" aria-live="polite">
              <p className="text-sm">
                Se crean <strong>{informe.nuevos.length}</strong> ingredientes · <strong>{informe.emparejados}</strong> ya existen ·{' '}
                <strong>{informe.encender}</strong> quedan con «Controlar stock» encendido.
              </p>
              {informe.errores.length > 0 && (
                <div>
                  <Notice kind="error">
                    {informe.errores.length} {informe.errores.length === 1 ? 'fila tiene un error' : 'filas tienen errores'}: no se importa nada hasta
                    corregirlas.
                  </Notice>
                  <ul className="mt-2 space-y-1 text-sm text-red-900">
                    {informe.errores.map((e) => (
                      <li key={`${e.fila}-${e.motivo}`}>
                        Fila {e.fila} · <strong>{e.nombre ?? '—'}</strong>: {e.motivo}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {informe.avisos.length > 0 && (
                <div>
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-900">
                    <AlertTriangle size={16} aria-hidden="true" /> Avisos (no impiden importar)
                  </p>
                  <ul className="mt-1 space-y-1 text-sm text-amber-900">
                    {informe.avisos.map((a) => (
                      <li key={`${a.fila}-${a.motivo}`}>
                        Fila {a.fila} · <strong>{a.nombre}</strong>: {a.motivo}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {informe.nuevos.length > 0 && (
                <details>
                  <summary className={`cursor-pointer text-sm font-semibold ${focusRing}`}>Ingredientes que se crean ({informe.nuevos.length})</summary>
                  <ul className="mt-1 space-y-0.5 text-sm text-carbon/80">
                    {informe.nuevos.map((x) => (
                      <li key={x.fila}>
                        {x.nombre} · {formatBase(x.cantidad_formato, x.unidad_base as UnidadBase)} · {formatPrecioCompra(x.precio)}
                        {x.controlar && ' · con control'}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
