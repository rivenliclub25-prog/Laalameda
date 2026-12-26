import { useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros, parseEurosToCents } from '@/plataforma/lib/formato';
import type { LineaReparto } from '@/areas/gestion/gastos/api';
import { ZONAS, type OpcionesGasto, type Zona } from '@/areas/gestion/gastos/types';

const inputClass = 'w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 py-2 text-sm outline-none focus:border-vino';
const sinEuro = (c: number) => formatEuros(c).replace(/\s?€/, '');

interface LineaEditable {
  clave: string;
  categoria_id: string;
  zona: Zona | '';
  descripcion: string;
  importe: string;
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

/**
 * Repartir el total de una factura entre sus líneas (GASTOS.md §2): cada una con categoría, zona e importe, y tienen que
 * sumar el total. Lo usan el admin (detalle del gasto) y el camarero («Por repartir» en #/gasto, INV5b).
 */
export function RepartirForm({
  total,
  lineasIniciales,
  opciones,
  esAdmin,
  saving,
  onCancel,
  onGuardar,
}: {
  total: number;
  lineasIniciales: { categoria_id: string; zona: Zona; descripcion: string | null; importe_centimos: number | null }[];
  opciones: OpcionesGasto;
  /** El camarero no ve la zona Personal ni las categorías solo de admin (la base de datos tampoco se las deja). */
  esAdmin: boolean;
  saving: boolean;
  onCancel: () => void;
  onGuardar: (lineas: LineaReparto[]) => void;
}) {
  const [lineas, setLineas] = useState<LineaEditable[]>(() =>
    lineasIniciales.map((l, i) => ({
      clave: String(i),
      categoria_id: l.categoria_id,
      zona: l.zona,
      descripcion: l.descripcion ?? '',
      importe: l.importe_centimos === null ? (lineasIniciales.length === 1 ? sinEuro(total) : '') : sinEuro(l.importe_centimos),
    }))
  );
  const [aviso, setAviso] = useState<string | null>(null);
  const porId = useMemo(() => new Map(opciones.categorias.map((c) => [c.id, c])), [opciones]);
  const suma = lineas.reduce((s, l) => s + (parseEurosToCents(l.importe) ?? 0), 0);
  const falta = total - suma;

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
      <p className="text-xs font-semibold text-carbon/70">Reparte el total ({formatEuros(total)}) entre las líneas</p>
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
                  .filter((c) => c.tipo_id === t.id && (c.activa || c.id === l.categoria_id) && (esAdmin || !c.solo_admin))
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
            {(Object.keys(ZONAS) as Zona[])
              .filter((z) => esAdmin || z !== 'personal')
              .map((z) => (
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
