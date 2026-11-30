import { useEffect } from 'react';
import { ArrowRight, Coffee, X } from 'lucide-react';
import { trozosAnuncio, type Anuncio } from '@/areas/web/anuncio/anuncio';

const focusDark =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piedra focus-visible:ring-offset-2 focus-visible:ring-offset-vino';

/** Texto con los *resaltados* en Cormorant cursiva. */
export function TextoAnuncio({ texto }: { texto: string }) {
  return (
    <>
      {trozosAnuncio(texto).map((t, i) =>
        t.resaltado ? (
          <strong key={i} className="font-display text-[1.15em] font-semibold italic text-white">
            {t.texto}
          </strong>
        ) : (
          <span key={i}>{t.texto}</span>
        )
      )}
    </>
  );
}

/**
 * Franja de anuncio de arriba del todo (diseño «QR Café gratis · La Alameda»).
 * Va dentro del <nav> fijo; mientras se ve, las anclas bajan un poco más para que no las tape.
 */
export function AnnouncementBar({ anuncio, onClose, onNavigate }: { anuncio: Anuncio; onClose: () => void; onNavigate?: () => void }) {
  const externo = anuncio.enlace.startsWith('https://');
  const movil = anuncio.texto_movil?.trim() || anuncio.texto;

  useEffect(() => {
    const html = document.documentElement;
    html.style.scrollPaddingTop = '120px';
    return () => {
      html.style.scrollPaddingTop = '';
    };
  }, []);

  const linkProps = {
    href: anuncio.enlace,
    onClick: onNavigate,
    ...(externo ? { target: '_blank', rel: 'noopener' } : {}),
  };

  return (
    <div role="region" aria-label="Anuncio" className="animate-slide-down border-b border-piedra/45 bg-vino text-marfil">
      {/* Escritorio */}
      <div className="relative mx-auto hidden max-w-container items-center justify-center gap-3.5 px-14 py-2.5 text-sm md:flex">
        <Coffee size={20} className="shrink-0 text-piedra" aria-hidden="true" />
        <span className="text-[0.68rem] font-bold uppercase tracking-[0.22em] text-piedra">Club La Alameda</span>
        <span className="h-1 w-1 shrink-0 rounded-full bg-piedra/70" aria-hidden="true" />
        <span className="font-medium">
          <TextoAnuncio texto={anuncio.texto} />
        </span>
        <a
          {...linkProps}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-r-sm font-bold text-piedra-suave underline decoration-piedra underline-offset-4 transition-colors hover:text-white ${focusDark}`}
        >
          {anuncio.enlace_texto}
          <ArrowRight size={14} aria-hidden="true" />
        </a>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar anuncio"
          className={`absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-r-sm text-marfil/80 transition-colors hover:bg-marfil/10 hover:text-white ${focusDark}`}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* Móvil: toda la franja es el enlace */}
      <div className="relative flex items-center gap-2.5 py-2 pl-4 pr-12 md:hidden">
        <Coffee size={22} className="shrink-0 text-piedra" aria-hidden="true" />
        <a {...linkProps} className={`flex min-w-0 flex-1 flex-col gap-px rounded-r-sm text-marfil ${focusDark}`}>
          <span className="text-[0.8rem] font-semibold leading-snug">
            <TextoAnuncio texto={movil} />
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-piedra-suave underline decoration-piedra underline-offset-[3px]">
            {anuncio.enlace_texto}
            <ArrowRight size={13} aria-hidden="true" />
          </span>
        </a>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar anuncio"
          className={`absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-marfil/80 ${focusDark}`}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
