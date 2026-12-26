import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, FileSignature, FileText, List, Loader2, Plus, Store, Tags, Users } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { routeHref } from '@/plataforma/app/router';
import { enlacesTemporales, fetchGastos, fetchOpcionesGasto } from '@/areas/gestion/gastos/api';
import { enPeriodo, faltaPorRepartir, mesDe } from '@/areas/gestion/gastos/logica';
import { DetalleGasto } from '@/areas/gestion/gastos/admin/DetalleGasto';
import { ResumenGastosView } from '@/areas/gestion/gastos/admin/ResumenGastosView';
import { ProveedoresView } from '@/areas/gestion/gastos/admin/ProveedoresView';
import { CategoriasView } from '@/areas/gestion/gastos/admin/CategoriasView';
import { PersonalView } from '@/areas/gestion/gastos/admin/PersonalView';
import {
  DOCUMENTOS,
  ESTADOS,
  METODOS_PAGO,
  ORIGENES,
  ZONAS,
  type Documento,
  type Gasto,
  type MetodoPago,
  type OpcionesGasto,
  type Origen,
  type Zona,
} from '@/areas/gestion/gastos/types';

type Vista = 'lista' | 'resumen' | 'proveedores' | 'personal' | 'categorias';

const VISTAS: { id: Vista; label: string; icon: typeof List }[] = [
  { id: 'lista', label: 'Lista', icon: List },
  { id: 'resumen', label: 'Resumen y Excel', icon: BarChart3 },
  { id: 'proveedores', label: 'Proveedores', icon: Store },
  { id: 'personal', label: 'Personal y nóminas', icon: Users },
  { id: 'categorias', label: 'Categorías', icon: Tags },
];

const selectClass = 'rounded-r-sm border border-carbon/25 bg-white px-2.5 py-2 text-sm outline-none focus:border-vino';

/**
 * Pestaña «Gastos» del panel (GASTOS.md §6): lista con la foto, filtros y totales; detalle para repartir,
 * corregir, pagar o anular; resumen del periodo y Excel; proveedores y categorías. Solo admins.
 */
export function GastosSection() {
  const [vista, setVista] = useState<Vista>('lista');
  const [[desde, hasta], setPeriodo] = useState<[string, string]>(() => mesDe(new Date()));
  const [opciones, setOpciones] = useState<OpcionesGasto | null>(null);
  const [gastos, setGastos] = useState<Gasto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(async () => {
    setCargando(true);
    const [o, g] = await Promise.all([fetchOpcionesGasto(), fetchGastos(desde, hasta)]);
    setOpciones(o.data);
    setGastos(g.data);
    setError(o.error ?? g.error);
    setCargando(false);
  }, [desde, hasta]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const nombresTipo = useMemo(() => Object.fromEntries((opciones?.tipos ?? []).map((t) => [t.id, t.nombre])), [opciones]);

  const preset = (meses: number) => {
    const d = new Date();
    setPeriodo(mesDe(new Date(d.getFullYear(), d.getMonth() - meses, 1)));
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-vino">Gastos</h2>
          <p className="mt-1 text-sm text-carbon/70">
            Facturas y cuentas de cobro con su foto. Solo lo ven los administradores; los camareros solo registran.
          </p>
        </div>
        <a href={routeHref('/gasto')} className={`btn-vino inline-flex items-center gap-1.5 px-4 py-2 text-sm ${focusRing}`}>
          <Plus size={16} aria-hidden="true" /> Registrar un gasto
        </a>
        <button type="button" onClick={() => setVista('personal')} className={`btn-outline-vino inline-flex items-center gap-1.5 px-4 py-2 text-sm ${focusRing}`}>
          <FileSignature size={16} aria-hidden="true" /> Registrar nómina
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Apartados de gastos">
        {VISTAS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={vista === id}
            onClick={() => setVista(id)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-r-sm border px-3 text-sm font-semibold transition-colors ${focusRing} ${
              vista === id ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon/75 hover:border-vino'
            }`}
          >
            <Icon size={16} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {(vista === 'lista' || vista === 'resumen') && (
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold text-carbon/70">
            Desde
            <input type="date" value={desde} max={hasta} onChange={(e) => e.target.value && setPeriodo([e.target.value, hasta])} className={`${selectClass} mt-1 block`} />
          </label>
          <label className="text-xs font-semibold text-carbon/70">
            Hasta
            <input type="date" value={hasta} min={desde} onChange={(e) => e.target.value && setPeriodo([desde, e.target.value])} className={`${selectClass} mt-1 block`} />
          </label>
          <button type="button" onClick={() => preset(0)} className={`rounded-full border border-carbon/20 bg-white px-3 py-2 text-xs font-semibold hover:border-vino ${focusRing}`}>
            Este mes
          </button>
          <button type="button" onClick={() => preset(1)} className={`rounded-full border border-carbon/20 bg-white px-3 py-2 text-xs font-semibold hover:border-vino ${focusRing}`}>
            Mes pasado
          </button>
        </div>
      )}

      <div className="mt-5">
        {error && <Notice kind="error">{error}</Notice>}
        {cargando && !gastos ? (
          <div className="flex justify-center py-10" role="status">
            <Loader2 size={28} className="animate-spin text-vino" aria-hidden="true" />
            <span className="sr-only">Cargando los gastos…</span>
          </div>
        ) : !opciones || !gastos ? null : vista === 'lista' ? (
          <ListaGastos gastos={gastos} opciones={opciones} desde={desde} hasta={hasta} onCambiado={cargar} />
        ) : vista === 'resumen' ? (
          <ResumenGastosView gastos={gastos.filter((g) => enPeriodo(g, desde, hasta))} desde={desde} hasta={hasta} nombresTipo={nombresTipo} />
        ) : vista === 'proveedores' ? (
          <ProveedoresView />
        ) : vista === 'personal' ? (
          <PersonalView onNomina={cargar} />
        ) : (
          <CategoriasView opciones={opciones} onCambiadas={setOpciones} />
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------
// Lista con filtros y totales
// ---------------------------------------------------------------------

interface Filtros {
  tipo: string;
  categoria: string;
  zona: '' | Zona;
  documento: '' | Documento;
  metodo: '' | MetodoPago;
  origen: '' | Origen;
  fijo: '' | 'fijo' | 'variable';
  proveedor: string;
  porRepartir: boolean;
  pendientes: boolean;
  anulados: boolean;
  /** Inventario (INV5a): facturas de mercancía con o sin entrada. */
  entrada: '' | 'con' | 'sin';
}

const SIN_FILTROS: Filtros = {
  tipo: '',
  categoria: '',
  zona: '',
  documento: '',
  metodo: '',
  origen: '',
  fijo: '',
  proveedor: '',
  porRepartir: false,
  pendientes: false,
  anulados: false,
  entrada: '',
};

function ListaGastos({
  gastos,
  opciones,
  desde,
  hasta,
  onCambiado,
}: {
  gastos: Gasto[];
  opciones: OpcionesGasto;
  desde: string;
  hasta: string;
  onCambiado: () => void;
}) {
  const [f, setF] = useState<Filtros>(SIN_FILTROS);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [miniaturas, setMiniaturas] = useState<Record<string, string>>({});
  const set = <K extends keyof Filtros>(k: K, v: Filtros[K]) => setF((prev) => ({ ...prev, [k]: v }));

  const filtrados = useMemo(() => {
    const prov = f.proveedor.trim().toLowerCase();
    return gastos.filter((g) => {
      if (!f.anulados && g.estado === 'anulado') return false;
      if (f.porRepartir && g.estado !== 'por_repartir') return false;
      if (f.pendientes && g.metodo_pago !== 'pendiente') return false;
      // Fuera del periodo solo se ven los que siguen abiertos (por repartir o pendientes).
      if (!enPeriodo(g, desde, hasta) && !f.porRepartir && !f.pendientes && g.estado !== 'por_repartir' && g.metodo_pago !== 'pendiente') return false;
      if (f.documento && g.documento !== f.documento) return false;
      if (f.metodo && g.metodo_pago !== f.metodo) return false;
      if (f.origen && g.origen !== f.origen) return false;
      if (prov && !g.proveedor.toLowerCase().includes(prov)) return false;
      if (f.tipo && !g.lineas.some((l) => l.tipo_id === f.tipo)) return false;
      if (f.categoria && !g.lineas.some((l) => l.categoria_id === f.categoria)) return false;
      if (f.zona && !g.lineas.some((l) => l.zona === f.zona)) return false;
      if (f.fijo && !g.lineas.some((l) => l.fijo === (f.fijo === 'fijo'))) return false;
      if (f.entrada && (!g.es_mercancia || Boolean(g.entradas) !== (f.entrada === 'con'))) return false;
      return true;
    });
  }, [gastos, f, desde, hasta]);

  const totales = useMemo(() => {
    let bar = 0;
    let respaldo = 0;
    let pendiente = 0;
    let porRepartir = 0;
    for (const g of filtrados) {
      if (g.estado === 'anulado' || !enPeriodo(g, desde, hasta)) continue;
      if (g.origen === 'respaldo') respaldo += g.total_centimos;
      else bar += g.total_centimos;
      if (g.metodo_pago === 'pendiente') pendiente += g.total_centimos;
      if (g.estado === 'por_repartir') porRepartir += faltaPorRepartir(g);
    }
    return { bar, respaldo, pendiente, porRepartir };
  }, [filtrados, desde, hasta]);

  // Miniatura: la primera foto de los primeros 60 gastos de la lista.
  const visibles = filtrados.slice(0, 200);
  const rutasMini = useMemo(
    () =>
      visibles
        .slice(0, 60)
        .map((g) => (g.documento === 'nomina' ? undefined : g.archivos.find((a) => a.tipo.startsWith('image/'))?.ruta))
        .filter((r): r is string => !!r),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- basta con la lista filtrada
    [filtrados]
  );
  useEffect(() => {
    const faltan = rutasMini.filter((r) => !miniaturas[r]);
    if (faltan.length === 0) return;
    enlacesTemporales(faltan).then((e) => setMiniaturas((prev) => ({ ...prev, ...e })));
  }, [rutasMini, miniaturas]);

  const nTipos = opciones.tipos;
  const categoriasFiltro = opciones.categorias.filter((c) => !f.tipo || c.tipo_id === f.tipo);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Tipo" value={f.tipo} onChange={(e) => setF((p) => ({ ...p, tipo: e.target.value, categoria: '' }))} className={selectClass}>
          <option value="">Todos los tipos</option>
          {nTipos.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </select>
        <select aria-label="Categoría" value={f.categoria} onChange={(e) => set('categoria', e.target.value)} className={selectClass}>
          <option value="">Todas las categorías</option>
          {categoriasFiltro.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
        <select aria-label="Zona" value={f.zona} onChange={(e) => set('zona', e.target.value as Filtros['zona'])} className={selectClass}>
          <option value="">Todas las zonas</option>
          {(Object.keys(ZONAS) as Zona[]).map((z) => (
            <option key={z} value={z}>
              {ZONAS[z]}
            </option>
          ))}
        </select>
        <select aria-label="Documento" value={f.documento} onChange={(e) => set('documento', e.target.value as Filtros['documento'])} className={selectClass}>
          <option value="">Todos los documentos</option>
          {(Object.keys(DOCUMENTOS) as Documento[]).map((d) => (
            <option key={d} value={d}>
              {DOCUMENTOS[d]}
            </option>
          ))}
        </select>
        <select aria-label="Método de pago" value={f.metodo} onChange={(e) => set('metodo', e.target.value as Filtros['metodo'])} className={selectClass}>
          <option value="">Todos los métodos</option>
          {(Object.keys(METODOS_PAGO) as MetodoPago[]).map((m) => (
            <option key={m} value={m}>
              {METODOS_PAGO[m]}
            </option>
          ))}
        </select>
        <select aria-label="Origen del dinero" value={f.origen} onChange={(e) => set('origen', e.target.value as Filtros['origen'])} className={selectClass}>
          <option value="">Bar y Respaldo</option>
          {(Object.keys(ORIGENES) as Origen[]).map((o) => (
            <option key={o} value={o}>
              {ORIGENES[o]}
            </option>
          ))}
        </select>
        <select aria-label="Fijo o variable" value={f.fijo} onChange={(e) => set('fijo', e.target.value as Filtros['fijo'])} className={selectClass}>
          <option value="">Fijos y variables</option>
          <option value="fijo">Fijos</option>
          <option value="variable">Variables</option>
        </select>
        <select aria-label="Entrada en inventario" value={f.entrada} onChange={(e) => set('entrada', e.target.value as Filtros['entrada'])} className={selectClass}>
          <option value="">Con y sin entrada</option>
          <option value="con">Mercancía con entrada</option>
          <option value="sin">Mercancía sin entrada</option>
        </select>
        <input aria-label="Proveedor" placeholder="Proveedor…" value={f.proveedor} onChange={(e) => set('proveedor', e.target.value)} className={selectClass} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {(
          [
            ['porRepartir', 'Por repartir'],
            ['pendientes', 'Pendientes de pagar'],
            ['anulados', 'Ver anulados'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={f[k]}
            onClick={() => set(k, !f[k])}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${focusRing} ${f[k] ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon/75'}`}
          >
            {label}
          </button>
        ))}
        {JSON.stringify(f) !== JSON.stringify(SIN_FILTROS) && (
          <button type="button" onClick={() => setF(SIN_FILTROS)} className={`text-xs font-semibold text-vino hover:underline ${focusRing}`}>
            Quitar filtros
          </button>
        )}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Cifra titulo="Paga el bar" valor={formatEuros(totales.bar)} />
        <Cifra titulo="Respaldo" valor={formatEuros(totales.respaldo)} />
        <Cifra titulo="Pendiente de pagar" valor={formatEuros(totales.pendiente)} />
        <Cifra titulo="Sin repartir" valor={formatEuros(totales.porRepartir)} />
      </dl>
      <p className="mt-1 text-xs text-carbon/55">Totales del periodo con los filtros, sin anulados. La lista añade los por repartir y pendientes de otras fechas.</p>

      {filtrados.length === 0 ? (
        <p className="mt-6 text-sm text-carbon/60">No hay gastos con estos filtros.</p>
      ) : (
        <ul className="mt-4 divide-y divide-carbon/10 rounded-r-sm border border-carbon/15 bg-white">
          {visibles.map((g) => {
            // Recibos de nómina: sin miniatura (datos personales, GASTOS.md §9).
            const foto = g.documento === 'nomina' ? undefined : g.archivos.find((a) => a.tipo.startsWith('image/'));
            const mini = foto ? miniaturas[foto.ruta] : undefined;
            return (
              <li key={g.id}>
                <button type="button" onClick={() => setAbierto(g.id)} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-piedra-suave/40 ${focusRing}`}>
                  <span className="flex h-12 w-10 shrink-0 items-center justify-center overflow-hidden rounded-r-sm border border-carbon/15 bg-piedra-suave/50">
                    {mini ? <img src={mini} alt="" className="h-full w-full object-cover" /> : <FileText size={18} className="text-carbon/40" aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-carbon">{g.proveedor}</span>
                    <span className="block truncate text-xs text-carbon/60">
                      {g.fecha.split('-').reverse().join('/')} · {DOCUMENTOS[g.documento]} · {g.lineas.map((l) => l.categoria).join(', ')}
                    </span>
                    <span className="mt-0.5 flex flex-wrap gap-1 text-[11px] font-semibold">
                      {g.estado !== 'completo' && (
                        <span className={g.estado === 'anulado' ? 'text-vino' : 'text-[#7a4e00]'}>{ESTADOS[g.estado]}</span>
                      )}
                      <span className={g.metodo_pago === 'pendiente' ? 'text-[#7a4e00]' : 'text-carbon/55'}>{METODOS_PAGO[g.metodo_pago]}</span>
                      {g.origen === 'respaldo' && <span className="text-carbon/70">· Respaldo</span>}
                      {g.es_mercancia && g.estado !== 'anulado' && (
                        <span className={g.entradas ? 'text-emerald-800' : 'text-[#7a4e00]'}>· {g.entradas ? 'Con entrada' : 'Sin entrada'}</span>
                      )}
                    </span>
                  </span>
                  <span className={`shrink-0 text-sm font-semibold tabular-nums ${g.estado === 'anulado' ? 'text-carbon/40 line-through' : 'text-carbon'}`}>
                    {formatEuros(g.total_centimos)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {filtrados.length > visibles.length && <p className="mt-2 text-xs text-carbon/60">Se muestran 200 de {filtrados.length}. Acota el periodo o los filtros.</p>}

      {abierto && <DetalleGasto gastoId={abierto} opciones={opciones} onClose={() => setAbierto(null)} onCambiado={onCambiado} />}
    </>
  );
}

function Cifra({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div className="rounded-r-sm border border-carbon/15 bg-white px-3 py-2">
      <dt className="text-xs text-carbon/60">{titulo}</dt>
      <dd className="text-lg font-semibold tabular-nums text-carbon">{valor}</dd>
    </div>
  );
}

