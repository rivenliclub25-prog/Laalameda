import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { consumeAuthCallback, isSupabaseConfigured, sesionSinConexion, supabase } from '@/plataforma/lib/supabase';
import { storageKey } from '@/plataforma/lib/entorno';
import { translateAuthErrorCode } from '@/areas/club/cuenta/authErrors';
import { navigate } from '@/plataforma/app/router';
import { consumeGoogleFlag } from '@/areas/club/cuenta/auth';
import { CAFE_GRATIS_VOLVER, consumirVueltaCafeGratis } from '@/areas/club/cafe-gratis';
import { AuthContext, type AuthNotice } from '@/plataforma/sesion/AuthContext';

/**
 * El último rol conocido de quien entró en este navegador (SIN-CONEXION.md, F1): sin red, el TPV no
 * puede leer el perfil y lo trataría como un cliente. Solo el id y si es admin o camarero; no da
 * ningún permiso, porque la base de datos lo comprueba todo.
 */
const CLAVE_ROL = storageKey('alameda-rol-v1');
interface RolGuardado {
  userId: string;
  isAdmin: boolean;
  esCamarero: boolean;
}

function leerRolGuardado(userId: string): RolGuardado | null {
  try {
    const rol = JSON.parse(window.localStorage.getItem(CLAVE_ROL) ?? 'null') as RolGuardado | null;
    return rol?.userId === userId ? rol : null;
  } catch {
    return null;
  }
}

function guardarRol(rol: RolGuardado | null) {
  try {
    if (rol && (rol.isAdmin || rol.esCamarero)) window.localStorage.setItem(CLAVE_ROL, JSON.stringify(rol));
    else window.localStorage.removeItem(CLAVE_ROL);
  } catch {
    // Sin almacenamiento: sin red, el TPV pedirá volver a entrar.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [notice, setNotice] = useState<AuthNotice | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;

    // getSession espera a que el cliente procese el enlace del correo, si lo hay.
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      // Sin red y con el token caducado, la sesión guardada (SIN-CONEXION.md, F1).
      setSession(data.session ?? (error ? sesionSinConexion(error) : null));
      setLoading(false);

      const callback = consumeAuthCallback();
      const { fromGoogle, volver } = consumeGoogleFlag();
      if (!callback) return;

      // Supabase puede dejar parámetros en la query (?error=…); se limpian para que no reaparezcan al recargar.
      if (window.location.search) {
        window.history.replaceState(null, '', window.location.pathname + window.location.hash);
      }

      if (callback.errorCode && fromGoogle) {
        setNotice({
          kind: 'error',
          text:
            callback.errorCode === 'access_denied'
              ? 'Has cancelado el acceso con Google. Puedes intentarlo de nuevo o entrar con tu email.'
              : 'No hemos podido entrar con Google. Inténtalo de nuevo o entra con tu email y contraseña.',
        });
        navigate('/club', { replace: true, params: { modo: 'login' } });
      } else if (callback.errorCode) {
        setNotice({ kind: 'error', text: translateAuthErrorCode(callback.errorCode) });
        navigate('/club', { replace: true });
      } else if (callback.type === 'recovery') {
        navigate('/nueva-contrasena', { replace: true });
      } else if (callback.hasSession && data.session) {
        if (callback.type === 'signup') {
          setNotice({ kind: 'success', text: '¡Email confirmado! Ya formas parte del club de La Alameda.' });
        }
        // Con Google, si estaba pidiendo desde una mesa, vuelve a ella (como al entrar con email).
        if (fromGoogle && volver) window.location.replace(volver);
        // Alta con email empezada en el cartel del café: al confirmar, vuelve a por el ticket.
        else if (callback.type === 'signup' && consumirVueltaCafeGratis()) window.location.replace(CAFE_GRATIS_VOLVER);
        else navigate('/perfil', { replace: true });
      }
    });

    const { data } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!active) return;
      // La primera la pone getSession() (puede ser la guardada sin red).
      if (event === 'INITIAL_SESSION') return;
      if (event === 'SIGNED_OUT') guardarRol(null);
      setSession(newSession);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // Permisos del usuario conectado (admin, camarero). Se guardan junto a su id para saber si
  // corresponden a la sesión actual.
  const userId = session?.user.id ?? null;
  const [roleState, setRoleState] = useState<{
    userId: string;
    isAdmin: boolean;
    esCamarero: boolean;
    privacidadPendiente: boolean;
  } | null>(null);
  const [perfilVersion, setPerfilVersion] = useState(0);
  const refreshPerfil = useCallback(() => setPerfilVersion((v) => v + 1), []);

  useEffect(() => {
    if (!userId) {
      setRoleState(null);
      return;
    }
    let active = true;
    supabase
      .from('profiles')
      // "*" en vez de columnas concretas: si falta alguna (SQL sin ejecutar), no falla todo.
      .select('*')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        // Si falla (p. ej. sin red), el último rol guardado de este usuario; si no hay, usuario normal.
        if (error) {
          console.error('[club] No se pudo leer el rol:', error);
          const guardado = leerRolGuardado(userId);
          setRoleState({
            userId,
            isAdmin: guardado?.isAdmin === true,
            esCamarero: guardado?.esCamarero === true,
            privacidadPendiente: false,
          });
          return;
        }
        guardarRol({ userId, isAdmin: data?.role === 'admin', esCamarero: data?.es_camarero === true });
        setRoleState({
          userId,
          isAdmin: data?.role === 'admin',
          esCamarero: data?.es_camarero === true,
          // Solo si el perfil existe y la columna viene vacía (alta con Google sin terminar).
          privacidadPendiente: !!data && 'acepta_privacidad_at' in data && data.acepta_privacidad_at === null,
        });
      });
    return () => {
      active = false;
    };
  }, [userId, perfilVersion]);

  const roleLoading = userId !== null && roleState?.userId !== userId;
  const isAdmin = !roleLoading && userId !== null && roleState?.isAdmin === true;
  const esCamarero = !roleLoading && userId !== null && roleState?.esCamarero === true;
  const privacidadPendiente = !roleLoading && userId !== null && roleState?.privacidadPendiente === true;

  const clearNotice = useCallback(() => setNotice(null), []);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      configured: isSupabaseConfigured,
      isAdmin,
      esCamarero,
      roleLoading,
      privacidadPendiente,
      refreshPerfil,
      notice,
      notify: setNotice,
      clearNotice,
    }),
    [session, loading, isAdmin, esCamarero, roleLoading, privacidadPendiente, refreshPerfil, notice, clearNotice]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
