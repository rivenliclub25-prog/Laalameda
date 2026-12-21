import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Pencil, Plus } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { fetchProveedores, guardarProveedor } from '@/areas/gestion/gastos/api';
import type { Proveedor } from '@/areas/gestion/gastos/types';

const inputClass = 'w-full rounded-r-sm border border-carbon/25 bg-white px-2.5 py-2 text-sm outline-none focus:border-vino';

interface Edicion {
  id: string | null;
  nombre: string;
  documento: string;
  notas: string;
  activo: boolean;
}

/** Proveedores (nombre y CIF opcional). Se crean solos al registrar un gasto; aquí se corrigen o se dan de baja. */
export function ProveedoresView() {
  const [lista, setLista] = useState<Proveedor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [saving, setSaving] = useState(false);
  const [buscar, setBuscar] = useState('');

  useEffect(() => {
    fetchProveedores().then(({ data, error: err }) => {
      setLista(data);
      setError(err);
    });
  }, []);

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!edicion) return;
    setSaving(true);
    const { data, error: err } = await guardarProveedor({
      id: edicion.id,
      nombre: edicion.nombre,
      documento: edicion.documento.trim() || null,
      notas: edicion.notas.trim() || null,
      activo: edicion.activo,
    });
    setSaving(false);
    setError(err);
    if (data) {
      setLista(data);
      setEdicion(null);
    }
  };

  if (!lista) {
    return error ? <Notice kind="error">{error}</Notice> : <Loader2 size={24} className="animate-spin text-vino" aria-label="Cargando" />;
  }

  const filtro = buscar.trim().toLowerCase();
  const visibles = lista.filter((p) => !filtro || p.nombre.toLowerCase().includes(filtro));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input aria-label="Buscar proveedor" placeholder="Buscar…" value={buscar} onChange={(e) => setBuscar(e.target.value)} className={`${inputClass} max-w-xs`} />
        <button
          type="button"
          onClick={() => setEdicion({ id: null, nombre: '', documento: '', notas: '', activo: true })}
          className={`btn-outline-vino inline-flex items-center gap-1 px-3 py-2 text-sm ${focusRing}`}
        >
          <Plus size={14} aria-hidden="true" /> Nuevo proveedor
        </button>
      </div>

      {edicion && (
        <form onSubmit={guardar} className="grid gap-2 rounded-r-sm border border-piedra/60 bg-piedra-suave/40 p-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-carbon/70">
            Nombre
            <input value={edicion.nombre} onChange={(e) => setEdicion({ ...edicion, nombre: e.target.value })} maxLength={120} className={`${inputClass} mt-1`} autoFocus />
          </label>
          <label className="text-xs font-semibold text-carbon/70">
            CIF / NIF / DNI (opcional)
            <input value={edicion.documento} onChange={(e) => setEdicion({ ...edicion, documento: e.target.value })} maxLength={30} className={`${inputClass} mt-1`} />
          </label>
          <label className="text-xs font-semibold text-carbon/70 sm:col-span-2">
            Notas
            <input value={edicion.notas} onChange={(e) => setEdicion({ ...edicion, notas: e.target.value })} maxLength={500} className={`${inputClass} mt-1`} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={edicion.activo} onChange={(e) => setEdicion({ ...edicion, activo: e.target.checked })} className="h-4 w-4 accent-vino" />
            Activo (sale en el autocompletado)
          </label>
          <div className="flex gap-2 sm:justify-end">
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

      {visibles.length === 0 ? (
        <p className="text-sm text-carbon/60">Todavía no hay proveedores: se crean solos al registrar el primer gasto.</p>
      ) : (
        <ul className="divide-y divide-carbon/10 rounded-r-sm border border-carbon/15 bg-white">
          {visibles.map((p) => (
            <li key={p.id} className={`flex items-center justify-between gap-3 px-3 py-2 text-sm ${p.activo ? '' : 'opacity-60'}`}>
              <span className="min-w-0">
                <span className="font-semibold">{p.nombre}</span>
                {p.documento_identidad && <span className="text-carbon/60"> · {p.documento_identidad}</span>}
                {!p.activo && <span className="text-carbon/60"> · de baja</span>}
                <span className="block text-xs text-carbon/55">{p.gastos === 1 ? '1 gasto' : `${p.gastos} gastos`}</span>
              </span>
              <button
                type="button"
                onClick={() => setEdicion({ id: p.id, nombre: p.nombre, documento: p.documento_identidad ?? '', notas: p.notas ?? '', activo: p.activo })}
                className={`rounded-r-sm p-2 text-carbon/60 hover:text-vino ${focusRing}`}
                aria-label={`Editar ${p.nombre}`}
              >
                <Pencil size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
