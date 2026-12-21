import { useState, type FormEvent } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { guardarCategoria } from '@/areas/gestion/gastos/api';
import { ZONAS, type CategoriaGasto, type OpcionesGasto, type Zona } from '@/areas/gestion/gastos/types';

const inputClass = 'w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 py-2 text-sm outline-none focus:border-vino';

interface Edicion {
  id: string | null;
  nombre: string;
  tipo_id: string;
  fijo: boolean;
  zona_defecto: Zona | '';
  activa: boolean;
}

/** Categorías (GASTOS.md §3): añadir, renombrar u ocultar. No se borran. El tipo no se cambia. */
export function CategoriasView({ opciones, onCambiadas }: { opciones: OpcionesGasto; onCambiadas: (o: OpcionesGasto) => void }) {
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editar = (c: CategoriaGasto) =>
    setEdicion({ id: c.id, nombre: c.nombre, tipo_id: c.tipo_id, fijo: c.fijo, zona_defecto: c.zona_defecto ?? '', activa: c.activa });

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!edicion) return;
    setSaving(true);
    const { data, error: err } = await guardarCategoria({ ...edicion, zona_defecto: edicion.zona_defecto || null });
    setSaving(false);
    setError(err);
    if (data) {
      onCambiadas(data);
      setEdicion(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-carbon/70">
        Fijo o variable lo sabe la categoría. La zona por defecto es la que sale sola en el formulario («Elegir» si no la hay).
      </p>

      {edicion && (
        <form onSubmit={guardar} className="grid gap-2 rounded-r-sm border border-piedra/60 bg-piedra-suave/40 p-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-carbon/70">
            Nombre
            <input value={edicion.nombre} onChange={(e) => setEdicion({ ...edicion, nombre: e.target.value })} maxLength={60} className={`${inputClass} mt-1`} autoFocus />
          </label>
          <label className="text-xs font-semibold text-carbon/70">
            Tipo
            <select
              value={edicion.tipo_id}
              disabled={edicion.id !== null}
              onChange={(e) => setEdicion({ ...edicion, tipo_id: e.target.value })}
              className={`${inputClass} mt-1 disabled:bg-carbon/5`}
            >
              {opciones.tipos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-carbon/70">
            Zona por defecto
            <select value={edicion.zona_defecto} onChange={(e) => setEdicion({ ...edicion, zona_defecto: e.target.value as Zona | '' })} className={`${inputClass} mt-1`}>
              <option value="">Elegir al registrar</option>
              {(Object.keys(ZONAS) as Zona[]).map((z) => (
                <option key={z} value={z}>
                  {ZONAS[z]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-col justify-end gap-1 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={edicion.fijo} onChange={(e) => setEdicion({ ...edicion, fijo: e.target.checked })} className="h-4 w-4 accent-vino" /> Gasto fijo
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={edicion.activa} onChange={(e) => setEdicion({ ...edicion, activa: e.target.checked })} className="h-4 w-4 accent-vino" /> Visible en el formulario
            </label>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={saving || !edicion.nombre.trim()} className={`btn-vino px-4 py-2 text-sm disabled:opacity-60 ${focusRing}`}>
              Guardar
            </button>
            <button type="button" onClick={() => setEdicion(null)} className={`btn-outline-vino px-4 py-2 text-sm ${focusRing}`}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {error && <Notice kind="error">{error}</Notice>}

      <div className="grid gap-3 md:grid-cols-2">
        {opciones.tipos.map((t) => (
          <section key={t.id} className="rounded-r-sm border border-carbon/15 bg-white p-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-carbon/85">{t.nombre}</h3>
              <button
                type="button"
                onClick={() => setEdicion({ id: null, nombre: '', tipo_id: t.id, fijo: false, zona_defecto: '', activa: true })}
                className={`inline-flex items-center gap-1 text-xs font-semibold text-vino hover:underline ${focusRing}`}
              >
                <Plus size={12} aria-hidden="true" /> Añadir
              </button>
            </div>
            <ul className="text-sm">
              {opciones.categorias
                .filter((c) => c.tipo_id === t.id)
                .map((c) => (
                  <li key={c.id} className={`flex items-center justify-between gap-2 border-t border-carbon/5 py-1 ${c.activa ? '' : 'opacity-50'}`}>
                    <span>
                      {c.nombre}
                      <span className="text-xs text-carbon/55">
                        {' '}· {c.fijo ? 'fijo' : 'variable'} · {c.zona_defecto ? ZONAS[c.zona_defecto] : 'elegir zona'}
                        {!c.activa ? ' · oculta' : ''}
                      </span>
                    </span>
                    <button type="button" onClick={() => editar(c)} className={`rounded-r-sm p-1.5 text-carbon/55 hover:text-vino ${focusRing}`} aria-label={`Editar ${c.nombre}`}>
                      <Pencil size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
