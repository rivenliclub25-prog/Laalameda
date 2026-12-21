import { useEffect, useRef, useState } from 'react';
import { Camera, FileText, Loader2, Paperclip, X } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { reducirFoto } from '@/plataforma/lib/imagen';
import { nuevoIdGasto, type ArchivoParaSubir } from '@/areas/gestion/gastos/api';

export const MAX_ARCHIVOS = 5;
const MAX_BYTES = 10 * 1024 * 1024;

export interface Adjunto extends ArchivoParaSubir {
  clave: string;
  nombre: string;
  /** Vista previa (solo fotos). */
  url: string | null;
}

/**
 * Fotos o PDF del justificante (G-D3): «Hacer foto» abre la cámara trasera; las fotos se reducen en el
 * navegador antes de subirlas. Lo usan el formulario de gasto y el de nómina.
 */
export function SelectorArchivos({
  adjuntos,
  onChange,
  onError,
  onPreparando,
  disabled = false,
  sinVistaPrevia = false,
}: {
  adjuntos: Adjunto[];
  onChange: (nuevos: Adjunto[]) => void;
  onError: (texto: string | null) => void;
  onPreparando?: (preparando: boolean) => void;
  disabled?: boolean;
  /** Recibos de nómina: sin miniatura (datos personales, GASTOS.md §9). */
  sinVistaPrevia?: boolean;
}) {
  const [preparando, setPreparando] = useState(false);
  const camara = useRef<HTMLInputElement>(null);
  const archivo = useRef<HTMLInputElement>(null);

  // Liberar las vistas previas al salir.
  const ultimos = useRef(adjuntos);
  useEffect(() => {
    ultimos.current = adjuntos;
  }, [adjuntos]);
  useEffect(() => () => ultimos.current.forEach((a) => a.url && URL.revokeObjectURL(a.url)), []);

  const anadir = async (lista: FileList | null) => {
    if (!lista || lista.length === 0) return;
    onError(null);
    const hueco = MAX_ARCHIVOS - adjuntos.length;
    if (hueco <= 0) {
      onError(`Como mucho ${MAX_ARCHIVOS} fotos o PDF por gasto.`);
      return;
    }
    setPreparando(true);
    onPreparando?.(true);
    const nuevos: Adjunto[] = [];
    try {
      for (const f of Array.from(lista).slice(0, hueco)) {
        if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
          if (f.size > MAX_BYTES) throw new Error(`«${f.name}» pesa más de 10 MB.`);
          nuevos.push({ clave: nuevoIdGasto(), nombre: f.name, blob: f, extension: 'pdf', tipo: 'application/pdf', url: null });
        } else {
          const blob = await reducirFoto(f);
          nuevos.push({
            clave: nuevoIdGasto(),
            nombre: f.name || 'Foto',
            blob,
            extension: 'jpg',
            tipo: 'image/jpeg',
            url: sinVistaPrevia ? null : URL.createObjectURL(blob),
          });
        }
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : 'No se ha podido leer el archivo.');
    }
    setPreparando(false);
    onPreparando?.(false);
    if (nuevos.length) onChange([...adjuntos, ...nuevos]);
  };

  const quitar = (clave: string) => {
    const a = adjuntos.find((x) => x.clave === clave);
    if (a?.url) URL.revokeObjectURL(a.url);
    onChange(adjuntos.filter((x) => x.clave !== clave));
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {adjuntos.map((a) => (
          <div key={a.clave} className="relative h-24 w-20 overflow-hidden rounded-r-sm border border-carbon/20 bg-white">
            {a.url ? (
              <img src={a.url} alt={`Foto ${a.nombre}`} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center p-1 text-center text-[10px] text-carbon/70">
                <FileText size={22} className="text-vino" aria-hidden="true" />
                <span className="mt-1 line-clamp-2 break-all">{a.extension === 'pdf' ? a.nombre : 'Foto lista ✔'}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => quitar(a.clave)}
              disabled={disabled}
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
              disabled={preparando || disabled}
              className={`flex h-24 w-28 flex-col items-center justify-center gap-1 rounded-r-sm border-2 border-dashed border-vino/50 bg-vino/5 text-sm font-semibold text-vino hover:bg-vino/10 ${focusRing}`}
            >
              {preparando ? <Loader2 size={22} className="animate-spin" aria-hidden="true" /> : <Camera size={24} aria-hidden="true" />}
              {adjuntos.length ? 'Otra foto' : 'Hacer foto'}
            </button>
            <button
              type="button"
              onClick={() => archivo.current?.click()}
              disabled={preparando || disabled}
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
          anadir(e.target.files);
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
          anadir(e.target.files);
          e.target.value = '';
        }}
      />
    </>
  );
}
