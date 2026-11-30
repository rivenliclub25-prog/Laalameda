import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '@/plataforma/lib/supabase';

/** Barra de anuncio de la home (tabla `anuncio`, una sola fila). */
export interface Anuncio {
  activo: boolean;
  /** Lo que vaya entre *asteriscos* se resalta. */
  texto: string;
  texto_movil: string | null;
  enlace_texto: string;
  enlace: string;
  updated_at: string;
}

export type AnuncioCambios = Pick<Anuncio, 'activo' | 'texto' | 'texto_movil' | 'enlace_texto' | 'enlace'>;

const COLUMNAS = 'activo, texto, texto_movil, enlace_texto, enlace, updated_at';
const CLAVE_CERRADO = 'alameda-anuncio-cerrado';

/** Ancla de la home (#promos, #promo-<id>…) o https://… — lo mismo que exige la base de datos. */
export function enlaceValido(enlace: string): boolean {
  return /^(#[A-Za-z0-9/_?=&-]*|https:\/\/[^\s"<>]+)$/.test(enlace) && enlace.length <= 300;
}

/** Parte el texto en trozos normales y resaltados (*así*). */
export function trozosAnuncio(texto: string): { texto: string; resaltado: boolean }[] {
  return texto
    .split(/(\*[^*]+\*)/)
    .filter(Boolean)
    .map((t) => (t.startsWith('*') && t.endsWith('*') && t.length > 2 ? { texto: t.slice(1, -1), resaltado: true } : { texto: t, resaltado: false }));
}

export async function fetchAnuncio(): Promise<{ anuncio: Anuncio | null; error: string | null }> {
  if (!isSupabaseConfigured) return { anuncio: null, error: null };
  const { data, error } = await supabase.from('anuncio').select(COLUMNAS).eq('id', true).maybeSingle();
  if (error) return { anuncio: null, error: error.code === '42P01' ? 'Falta la migración del anuncio en la base de datos.' : error.message };
  return { anuncio: data as Anuncio | null, error: null };
}

export async function updateAnuncio(cambios: AnuncioCambios): Promise<{ anuncio: Anuncio | null; error: string | null }> {
  const { data, error } = await supabase.from('anuncio').update(cambios).eq('id', true).select(COLUMNAS).single();
  if (error) {
    if (error.code === '42501') return { anuncio: null, error: 'Tu cuenta no tiene permisos para hacer este cambio.' };
    if (error.code === '23514')
      return { anuncio: null, error: 'Revisa los datos: texto de 1 a 140 caracteres, móvil hasta 70, y el enlace debe empezar por # o https://.' };
    return { anuncio: null, error: error.message };
  }
  return { anuncio: data as Anuncio, error: null };
}

/** El cierre se recuerda por versión: si el bar cambia el anuncio, vuelve a salir. */
function leerCerrado(): string | null {
  try {
    return localStorage.getItem(CLAVE_CERRADO);
  } catch {
    return null;
  }
}

function guardarCerrado(version: string) {
  try {
    localStorage.setItem(CLAVE_CERRADO, version);
  } catch {
    /* modo privado: se cierra solo hasta recargar */
  }
}

/** Anuncio visible para el cliente (activo y no cerrado por él), con la acción de cerrarlo. */
export function useAnuncioVisible(): { anuncio: Anuncio | null; cerrar: () => void } {
  const [anuncio, setAnuncio] = useState<Anuncio | null>(null);
  const [cerrado, setCerrado] = useState<string | null>(() => leerCerrado());

  useEffect(() => {
    let vivo = true;
    fetchAnuncio().then(({ anuncio: a }) => {
      if (vivo) setAnuncio(a);
    });
    return () => {
      vivo = false;
    };
  }, []);

  const visible = anuncio && anuncio.activo && cerrado !== anuncio.updated_at ? anuncio : null;

  const cerrar = () => {
    if (!anuncio) return;
    guardarCerrado(anuncio.updated_at);
    setCerrado(anuncio.updated_at);
  };

  return { anuncio: visible, cerrar };
}
