import { useState, type ChangeEvent } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { ErrorExcel, leerExcel } from '@/plataforma/lib/xlsx';
import { descargarExcel } from '@/plataforma/lib/xlsxEscribir';
import { isoDate } from '@/plataforma/lib/formato';
import { fetchEmparejamientos, fetchIngredientesAjustes, importarStock, type FilaEnvioStock, type InformeStock } from '@/areas/gestion/inventario/api';
import { emparejarStock, hojaStock, leerStock } from '@/areas/gestion/inventario/stock';
import { aDatetimeLocal, formatBase } from '@/areas/gestion/inventario/logica';
import type { StockIngrediente, UnidadBase } from '@/areas/gestion/inventario/types';

/**
 * Importar el stock del Excel (INVENTARIO.md §7, INV-D39): «Stock inicial» de «Inventario general» y las botellas de
 * «Licores y vinos». No cambia el stock: crea un recuento «por revisar» que se confirma en Recuentos, como cualquier
 * otro. También descarga la hoja para contar y el stock actual (INV-D42). Solo admins.
 */
export function ImportarStock({ stock, onImportado }: { stock: StockIngrediente[] | null; onImportado: () => void }) {
  const [archivo, setArchivo] = useState<string | null>(null);
  const [filas, setFilas] = useState<FilaEnvioStock[] | null>(null);
  const [hojas, setHojas] = useState<string[]>([]);
  const [hora, setHora] = useState(() => aDatetimeLocal(new Date()));
  const [informe, setInforme] = useState<InformeStock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'leer' | 'previa' | 'aplicar' | null>(null);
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
      const leido = leerStock(libro);
      if (leido.error) throw new ErrorExcel(leido.error);
      const [ing, emp] = await Promise.all([fetchIngredientesAjustes(), fetchEmparejamientos()]);
      if (ing.error || emp.error || !ing.data || !emp.data) throw new ErrorExcel(ing.error ?? emp.error ?? 'No se han podido cargar los ingredientes.');
      setFilas(emparejarStock(leido.filas, ing.data, new Map(emp.data.map((x) => [x.nombre_excel, x.insumo_id]))));
      setHojas(leido.hojas);
      setArchivo(file.name);
    } catch (er) {
      setFilas(null);
      setError(er instanceof ErrorExcel ? er.message : 'No se ha podido leer el archivo. ¿Es un Excel (.xlsx)?');
    } finally {
      setOcupado(null);
    }
  };

  const enviar = async (confirmar: boolean) => {
    if (!filas || !archivo) return;
    const at = new Date(hora);
    if (Number.isNaN(at.getTime())) return setError('Pon la fecha y hora del recuento.');
    setError(null);
    setOcupado(confirmar ? 'aplicar' : 'previa');
    const { data, error: err } = await importarStock(archivo, filas, at.toISOString(), confirmar);
    setOcupado(null);
    if (err || !data) return setError(err ?? 'No se ha podido importar.');
    setInforme(data);
    if (confirmar && data.aplicada) {
      setHecho(`Creado un recuento por revisar con ${data.lineas.length} ingredientes. Revísalo y confírmalo en «Recuentos»: hasta entonces el stock no cambia.`);
      setFilas(null);
      setInforme(null);
      onImportado();
    }
  };

  const descargar = (conStock: boolean) => {
    if (!stock) return;
    descargarExcel(`inventario-${conStock ? 'stock' : 'para-contar'}-${isoDate(new Date())}.xlsx`, [hojaStock(stock, conStock)]);
  };

  const sinPareja = filas?.filter((f) => f.insumo_id === null).length ?? 0;

  return (
    <div className="max-w-[900px]">
      <h3 className="font-display text-lg font-semibold text-vino">Stock</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={`btn-vino inline-flex cursor-pointer items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
          {ocupado === 'leer' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <FileSpreadsheet size={16} aria-hidden="true" />}
          Importar stock (.xlsx)
          <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={leer} className="sr-only" />
        </label>
        <button type="button" onClick={() => descargar(false)} disabled={!stock} className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
          <ClipboardList size={16} aria-hidden="true" /> Hoja para contar
        </button>
        <button type="button" onClick={() => descargar(true)} disabled={!stock} className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
          <Download size={16} aria-hidden="true" /> Stock actual
        </button>
      </div>
      <p className="mt-2 text-xs text-carbon/60">
        Se lee <strong>«Stock inicial»</strong> de «Inventario general» (en unidades o envases, según «Se cuenta en») y la columna <strong>«Botellas…»</strong>{' '}
        de «Licores y vinos», unida por «Clave». Una celda vacía queda «Sin contar». Primero hay que importar el catálogo: lo que no esté en la web da error.
        Lo importado no cambia el stock hasta que se confirma en «Recuentos».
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

      {filas && (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-carbon/75">
            <strong>{archivo}</strong> ({hojas.join(' y ')}): {filas.length} con número
            {sinPareja > 0 && (
              <>
                {' '}
                · <span className="font-semibold text-red-800">{sinPareja} sin ingrediente en la web</span>
              </>
            )}
            .
          </p>
          <label className="block max-w-xs text-xs font-semibold text-carbon/75">
            ¿Cuándo se contó? (la hora del recuento)
            <input
              type="datetime-local"
              value={hora}
              onChange={(e) => {
                setHora(e.target.value);
                setInforme(null);
              }}
              className={`mt-1 block h-10 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-sm outline-none focus:border-vino ${focusRing}`}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => enviar(false)} disabled={ocupado !== null} className={`btn-outline-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}>
              {ocupado === 'previa' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Ver qué pasaría
            </button>
            {informe && !informe.aplicada && (
              <button
                type="button"
                onClick={() => enviar(true)}
                disabled={ocupado !== null || informe.errores.length > 0 || informe.lineas.length === 0}
                className={`btn-vino inline-flex items-center gap-2 px-4 py-2 text-sm ${focusRing}`}
              >
                {ocupado === 'aplicar' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Crear recuento para revisar
              </button>
            )}
          </div>

          {informe && (
            <section className="space-y-3 rounded-r-md border border-piedra/60 bg-piedra-suave/40 p-4" aria-live="polite">
              <p className="text-sm">
                <strong>{informe.lineas.length}</strong> ingredientes con su número · {informe.avisos.length} avisos · {informe.errores.length} errores.
              </p>
              {informe.errores.length > 0 && (
                <div>
                  <Notice kind="error">
                    {informe.errores.length} {informe.errores.length === 1 ? 'fila tiene un error' : 'filas tienen errores'}: no se importa nada hasta
                    corregirlas.
                  </Notice>
                  <ul className="mt-2 space-y-1 text-sm text-red-900">
                    {informe.errores.map((e) => (
                      <li key={`${e.hoja}-${e.fila}-${e.motivo}`}>
                        {e.hoja ?? ''} fila {e.fila} · <strong>{e.nombre ?? '—'}</strong>: {e.motivo}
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
                      <li key={`${a.hoja}-${a.fila}-${a.motivo}`}>
                        {a.hoja ?? ''} fila {a.fila} · <strong>{a.nombre}</strong>: {a.motivo}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {informe.lineas.length > 0 && (
                <details>
                  <summary className={`cursor-pointer text-sm font-semibold ${focusRing}`}>Lo que se cuenta ({informe.lineas.length})</summary>
                  <ul className="mt-1 max-h-[360px] space-y-0.5 overflow-auto text-sm text-carbon/80">
                    {informe.lineas.map((x) => (
                      <li key={`${x.hoja}-${x.fila}`}>
                        {x.nombre}: {x.texto} = {formatBase(x.contado, x.unidad_base as UnidadBase)}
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
