import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, FileText, Loader2, PackagePlus, Pencil, Undo2 } from 'lucide-react';
import { Modal } from '@/plataforma/ui/Modal';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { anularEntrada, corregirLineaEntrada, fetchControlEntradas, fetchEntrada } from '@/areas/gestion/inventario/api';
import { CANTIDAD_VACIA, aBaseConCero, etiquetaFactura, fechaHora, textoCantidad, textoEscrito, type CantidadEscrita } from '@/areas/gestion/inventario/logica';
import { CantidadFormato } from '@/areas/gestion/inventario/components/CantidadFormato';
import { EntradaConFactura } from '@/areas/gestion/inventario/components/EntradaConFactura';
import { EntradaSinFactura } from '@/areas/gestion/inventario/admin/EntradaSinFactura';
import { MOTIVOS_ENTRADA, type ControlEntradas, type EntradaDetalle, type StockIngrediente } from '@/areas/gestion/inventario/types';

type Modo = 'factura' | 'sin_factura';

const inputClass = `h-10 w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 text-sm outline-none focus:border-vino ${focusRing}`;
const precio = (n: number) => formatEuros(Math.round(n * 100));

/**
 * Panel → Inventario → Entradas (INVENTARIO.md §5): apuntar la mercancía de una factura (o sin factura), y las listas de control:
 * facturas de mercancía sin entrada y las entradas de los últimos 60 días, con su ficha para corregir una cantidad o anular.
 */
export function EntradasView({ stock, onCambiado }: { stock: StockIngrediente[]; onCambiado: () => void }) {
  const [modo, setModo] = useState<Modo>('factura');
  const [factura, setFactura] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [control, setControl] = useState<ControlEntradas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchControlEntradas();
    setControl(data);
    setError(err);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const hecha = () => {
    cargar();
    onCambiado();
  };

  return (
    <div className="space-y-8">
      <section>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de entrada">
          {(
            [
              ['factura', 'Con factura'],
              ['sin_factura', 'Sin factura (regalo, traspaso)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={modo === id}
              onClick={() => setModo(id)}
              className={`min-h-10 rounded-r-sm border px-3 text-sm font-semibold ${focusRing} ${
                modo === id ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon/80 hover:border-vino'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-4">
          {modo === 'factura' ? (
            <EntradaConFactura key={`${factura ?? ''}-${formKey}`} stock={stock} facturaInicial={factura} onHecha={hecha} />
          ) : (
            <EntradaSinFactura stock={stock} onHecha={hecha} />
          )}
        </div>
      </section>

      {error && <Notice kind="error">{error}</Notice>}
      {!control && !error && (
        <div className="flex justify-center py-6" role="status">
          <Loader2 size={24} className="animate-spin text-vino" aria-hidden="true" />
          <span className="sr-only">Cargando…</span>
        </div>
      )}
      {control && (
        <>
          <section aria-labelledby="ent-sin">
            <h3 id="ent-sin" className="font-display text-lg font-semibold text-vino">
              Facturas de mercancía sin entrada <span className="text-sm font-normal text-carbon/60">(últimos 60 días)</span>
            </h3>
            {control.facturas_sin_entrada.length === 0 ? (
              <p className="mt-2 text-sm text-carbon/65">Ninguna: toda la mercancía facturada tiene su entrada.</p>
            ) : (
              <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
                {control.facturas_sin_entrada.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      <FileText size={14} className="mr-1 inline text-carbon/50" aria-hidden="true" />
                      {etiquetaFactura(f)}
                      {f.categorias.length > 0 && <span className="text-carbon/60"> · {f.categorias.join(', ')}</span>}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setModo('factura');
                        setFactura(f.id);
                        setFormKey((k) => k + 1);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`btn-outline-vino inline-flex min-h-9 items-center gap-1.5 px-3 text-sm ${focusRing}`}
                    >
                      <PackagePlus size={14} aria-hidden="true" /> Apuntar la entrada
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-xs text-carbon/55">
              Puede que la mercancía aún no haya llegado, o que alguien se olvidara de apuntarla. Las facturas anuladas no salen.
            </p>
          </section>

          <section aria-labelledby="ent-lista">
            <h3 id="ent-lista" className="font-display text-lg font-semibold text-vino">
              Entradas <span className="text-sm font-normal text-carbon/60">(últimos 60 días)</span>
            </h3>
            {control.entradas.length === 0 ? (
              <p className="mt-2 text-sm text-carbon/65">Todavía no hay entradas.</p>
            ) : (
              <ul className="mt-2 divide-y divide-carbon/10 rounded-r-md border border-carbon/10 bg-white">
                {control.entradas.map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => setAbierta(e.id)} className={`flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-carbon/5 ${focusRing}`}>
                      <span className={e.estado === 'anulada' ? 'text-carbon/50 line-through' : ''}>
                        {fechaHora(e.recepcion_at)} ·{' '}
                        {e.gasto_id ? (
                          <>
                            <strong>{e.proveedor ?? 'Factura'}</strong>
                            {e.numero && ` nº ${e.numero}`}
                          </>
                        ) : (
                          <strong>Sin factura · {MOTIVOS_ENTRADA.find((m) => m.id === e.motivo)?.label ?? e.motivo}</strong>
                        )}{' '}
                        · {e.lineas} {e.lineas === 1 ? 'ingrediente' : 'ingredientes'}
                        {e.importe_centimos !== null && ` · ${formatEuros(e.importe_centimos)}`}
                        {e.precios > 0 && ` · ${e.precios} ${e.precios === 1 ? 'precio actualizado' : 'precios actualizados'}`}
                        {e.creado_por_nombre && <span className="text-carbon/60"> · {e.creado_por_nombre}</span>}
                      </span>
                      {e.estado === 'anulada' && <span className="rounded-full bg-carbon/10 px-2 py-0.5 text-xs font-semibold text-carbon/70">Anulada</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {abierta && <FichaEntrada entradaId={abierta} onClose={() => setAbierta(null)} onCambiado={hecha} />}
    </div>
  );
}

/** Ficha de una entrada: lo que suma cada línea, los precios que cambió, corregir una cantidad y anular la entrada entera. */
function FichaEntrada({ entradaId, onClose, onCambiado }: { entradaId: string; onClose: () => void; onCambiado: () => void }) {
  const [datos, setDatos] = useState<EntradaDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [corrigiendo, setCorrigiendo] = useState<number | null>(null);
  const [cantidad, setCantidad] = useState<CantidadEscrita>(CANTIDAD_VACIA);
  const [motivo, setMotivo] = useState('');
  const [anulando, setAnulando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const { data, error: err } = await fetchEntrada(entradaId);
    setDatos(data);
    setError(err);
  }, [entradaId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const linea = datos?.lineas.find((l) => l.id === corrigiendo) ?? null;

  const corregir = async () => {
    if (!linea) return;
    const base = aBaseConCero(cantidad, linea.cantidad_formato);
    if (base === null) return setError('Escribe la cantidad que llegó de verdad (0 si no llegó nada).');
    if (!motivo.trim()) return setError('Escribe el motivo de la corrección.');
    setGuardando(true);
    const { error: err } = await corregirLineaEntrada(linea.id, base, motivo.trim(), textoEscrito(cantidad, { unidad_base: linea.unidad, formato: linea.formato }));
    setGuardando(false);
    if (err) return setError(err);
    setCorrigiendo(null);
    setMotivo('');
    setError(null);
    setAviso('Cantidad corregida.');
    await cargar();
    onCambiado();
  };

  const anular = async () => {
    if (!motivo.trim()) return setError('Escribe por qué se anula la entrada.');
    setGuardando(true);
    const { data, error: err } = await anularEntrada(entradaId, motivo.trim());
    setGuardando(false);
    if (err) return setError(err);
    setAnulando(false);
    setMotivo('');
    setError(null);
    setAviso(
      data?.precio_no_se_deshace
        ? 'Entrada anulada: el stock vuelve. Ojo: el precio que cambió esta entrada no se deshace; si estaba mal, corrígelo en Rentabilidad.'
        : 'Entrada anulada: el stock vuelve.'
    );
    await cargar();
    onCambiado();
  };

  const activa = datos?.estado === 'activa';

  return (
    <Modal open title="Entrada de mercancía" onClose={onClose} busy={guardando} maxWidth="680px">
      {!datos && !error && (
        <div className="flex justify-center py-6" role="status">
          <Loader2 size={24} className="animate-spin text-vino" aria-hidden="true" />
        </div>
      )}
      {datos && (
        <div className="space-y-4 text-sm">
          <p>
            {fechaHora(datos.recepcion_at)}
            {datos.creado_por_nombre && ` · la apuntó ${datos.creado_por_nombre}`}
            <br />
            {datos.factura ? (
              <>Factura: {etiquetaFactura(datos.factura)}</>
            ) : (
              <>Sin factura · {MOTIVOS_ENTRADA.find((m) => m.id === datos.motivo)?.label ?? datos.motivo}</>
            )}
            {datos.notas && (
              <>
                <br />
                Notas: {datos.notas}
              </>
            )}
          </p>
          {datos.estado === 'anulada' && (
            <Notice kind="info">
              Anulada {datos.anulada_at && fechaHora(datos.anulada_at)}
              {datos.anulada_por_nombre && ` por ${datos.anulada_por_nombre}`}
              {datos.anulada_motivo && `: ${datos.anulada_motivo}`}.
            </Notice>
          )}
          <ul className="divide-y divide-carbon/10 rounded-r-md border border-carbon/10">
            {datos.lineas.map((l) => {
              const ing = { cantidad_formato: l.cantidad_formato, unidad_base: l.unidad, formato: l.formato };
              return (
                <li key={l.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <strong>{l.nombre}</strong>: {l.cantidad_texto ?? textoCantidad(l.cantidad_base, ing)}
                      {l.vigente !== l.cantidad_base && activa && <span className="text-amber-800"> · corregido a {textoCantidad(l.vigente, ing)}</span>}
                      {l.importe_centimos !== null && (
                        <span className="text-carbon/70">
                          {' '}
                          · {formatEuros(l.importe_centimos)} {l.con_iva ? 'con IVA' : 'sin IVA'}
                        </span>
                      )}
                      {l.precio_nuevo !== null && l.precio_anterior !== null && (
                        <div className="text-xs text-carbon/65">
                          Precio {precio(l.precio_anterior)} → {precio(l.precio_nuevo)} {l.formato?.trim() ? `por ${l.formato.trim()}` : 'por envase'}
                        </div>
                      )}
                    </div>
                    {activa && corrigiendo !== l.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setCorrigiendo(l.id);
                          setAnulando(false);
                          setCantidad(CANTIDAD_VACIA);
                          setMotivo('');
                          setError(null);
                        }}
                        className={`inline-flex items-center gap-1 text-xs font-semibold text-vino hover:underline ${focusRing}`}
                      >
                        <Pencil size={12} aria-hidden="true" /> Corregir cantidad
                      </button>
                    )}
                  </div>
                  {corrigiendo === l.id && (
                    <div className="mt-2 space-y-2 rounded-r-sm bg-carbon/5 p-2">
                      <p className="text-xs text-carbon/70">¿Cuánto llegó de verdad? (en total; 0 si no llegó nada)</p>
                      <CantidadFormato ingrediente={ing} valor={cantidad} onChange={setCantidad} permitirCero disabled={guardando} />
                      <input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo: «eran 2 cajas, no 3»" className={inputClass} />
                      <div className="flex gap-2">
                        <button type="button" disabled={guardando} onClick={corregir} className={`btn-vino inline-flex min-h-9 items-center gap-2 px-3 text-sm ${focusRing}`}>
                          {guardando && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Corregir
                        </button>
                        <button type="button" onClick={() => setCorrigiendo(null)} className={`btn-outline-vino min-h-9 px-3 text-sm ${focusRing}`}>
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {aviso && <Notice kind="success">{aviso}</Notice>}
          {error && <Notice kind="error">{error}</Notice>}

          {activa &&
            (anulando ? (
              <div className="space-y-2 rounded-r-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <p className="flex items-start gap-2">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  Se anula la entrada entera: todo lo que sumó vuelve a restarse. Los precios que cambió no se deshacen.
                </p>
                <input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo: «era de otro pedido»" className={inputClass} />
                <div className="flex gap-2">
                  <button type="button" disabled={guardando} onClick={anular} className={`btn-vino inline-flex min-h-9 items-center gap-2 px-3 text-sm ${focusRing}`}>
                    {guardando && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Anular la entrada
                  </button>
                  <button type="button" onClick={() => setAnulando(false)} className={`btn-outline-vino min-h-9 px-3 text-sm ${focusRing}`}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAnulando(true);
                  setCorrigiendo(null);
                  setMotivo('');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 text-sm font-semibold text-vino hover:underline ${focusRing}`}
              >
                <Undo2 size={14} aria-hidden="true" /> Anular la entrada
              </button>
            ))}
          <p className="text-xs text-carbon/55">Nada se borra: corregir y anular crean movimientos nuevos, con la hora de la entrada.</p>
        </div>
      )}
      {!datos && error && <Notice kind="error">{error}</Notice>}
    </Modal>
  );
}
