import { createClient, isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { publicBaseUrl } from '@/plataforma/lib/sitio';
import { problemaDeEntorno } from '@/plataforma/lib/entornoReglas';

/** Se queda solo con el dominio, por si se copió la URL con "/rest/v1/" u otra ruta detrás. */
function normalizeSupabaseUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return undefined;
  try {
    return new URL(trimmed).origin;
  } catch {
    console.warn('[club] VITE_SUPABASE_URL no es una URL válida:', trimmed);
    return undefined;
  }
}

export const supabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim().replace(/^["']|["']$/g, '');

/**
 * Si el entorno y la base de datos no casan (p. ej. en local con la URL de PRODUCCIÓN), la web no
 * arranca y enseña este texto (ENTORNOS.md, E2). vite.config.ts hace la misma comprobación antes.
 */
export const bloqueoEntorno = problemaDeEntorno(import.meta.env.VITE_APP_ENV, supabaseUrl);

/** false si faltan las variables de entorno: la web sigue funcionando, pero el club se muestra como no disponible. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey) && !bloqueoEntorno;

if (!isSupabaseConfigured) {
  console.warn('[club] Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY: el club de clientes está desactivado.');
}

/**
 * Datos que traen los enlaces de los correos de Supabase (confirmación, recuperación, OAuth).
 * Se leen antes de crear el cliente porque este limpia el hash de la URL al procesarlos.
 */
export interface AuthCallback {
  type: string | null;
  hasSession: boolean;
  errorCode: string | null;
  errorDescription: string | null;
}

function readAuthCallback(): AuthCallback | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  new URLSearchParams(window.location.search).forEach((value, key) => params.set(key, value));

  const hasSession = params.has('access_token');
  const errorCode = params.get('error_code') ?? params.get('error');
  if (!hasSession && !errorCode) return null;

  return {
    type: params.get('type'),
    hasSession,
    errorCode,
    errorDescription: params.get('error_description'),
  };
}

let pendingAuthCallback = readAuthCallback();

/** Devuelve el callback de la URL inicial una sola vez (StrictMode ejecuta los efectos dos veces). */
export function consumeAuthCallback(): AuthCallback | null {
  const callback = pendingAuthCallback;
  pendingAuthCallback = null;
  return callback;
}

/** URL a la que vuelven los enlaces de los correos. Funciona igual en localhost y en GitHub Pages. */
export function authRedirectUrl(): string {
  return `${window.location.origin}${publicBaseUrl}`;
}

// Con valores de relleno si no hay configuración, para no romper la web; las llamadas se bloquean con isSupabaseConfigured.
export const supabase = createClient(
  (!bloqueoEntorno && supabaseUrl) || 'https://placeholder.supabase.co',
  (!bloqueoEntorno && supabaseAnonKey) || 'placeholder-anon-key',
  {
    auth: {
      // Implícito: los enlaces de los correos funcionan aunque se abran en otro navegador (habitual en móvil).
      flowType: 'implicit',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

/**
 * La sesión guardada en el navegador, para cuando no hay red (SIN-CONEXION.md, F1).
 * Si el token caduca sin red, Supabase no puede renovarlo y getSession() devuelve null aunque la sesión
 * siga guardada. Con esto, quien ya había entrado (el camarero del TPV) sigue dentro hasta que vuelva
 * la red; entonces Supabase la renueva sola. No da ningún permiso: la base de datos lo comprueba todo.
 * Solo se usa si el error es de red; nunca se guardan contraseñas.
 */
export function sesionSinConexion(error: unknown): Session | null {
  if (!supabaseUrl || !(isAuthRetryableFetchError(error) || !navigator.onLine)) return null;
  try {
    const clave = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
    const guardada = JSON.parse(window.localStorage.getItem(clave) ?? 'null') as Session | null;
    return guardada?.user?.id && guardada.access_token ? guardada : null;
  } catch {
    return null;
  }
}

// Solo en local (npm run dev): permite usar `supabase` desde la consola del navegador para hacer pruebas.
// En la web publicada no existe.
if (import.meta.env.DEV) {
  (window as unknown as { supabase: typeof supabase }).supabase = supabase;
}
