import { useEffect, useRef, type ReactNode } from 'react';
import { useAuth } from '@/plataforma/sesion/AuthContext';
import { navigate } from '@/plataforma/app/router';
import { UltimoPaso } from '@/areas/club/cuenta/UltimoPaso';

export function RouteLoading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-live="polite">
      <span className="h-8 w-8 animate-spin rounded-full border-2 border-vino/25 border-t-vino" aria-hidden="true" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}

/**
 * Para páginas que se pueden ver sin sesión (pedir desde la mesa): si hay sesión pero la cuenta aún
 * no ha aceptado la privacidad (alta con Google), muestra antes «Un último paso».
 */
export function PrivacyGate({ children }: { children: ReactNode }) {
  const { session, roleLoading, privacidadPendiente } = useAuth();
  if (session && roleLoading) return <RouteLoading />;
  if (session && privacidadPendiente) return <UltimoPaso />;
  return <>{children}</>;
}

/**
 * Muestra su contenido solo con sesión iniciada; si no, lleva a la página de acceso. Si la cuenta
 * aún no ha aceptado la privacidad (alta con Google), muestra antes «Un último paso».
 */
export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, loading, roleLoading, privacidadPendiente } = useAuth();
  const hashOnMount = useRef(window.location.hash);

  useEffect(() => {
    // Si ya se está navegando a otra página (p. ej. a la home al cerrar sesión), no se interfiere.
    if (!loading && !session && window.location.hash === hashOnMount.current) {
      navigate('/club', { replace: true });
    }
  }, [loading, session]);

  if (loading || (session && roleLoading)) return <RouteLoading />;
  if (session && privacidadPendiente) return <UltimoPaso />;

  return session ? <>{children}</> : null;
}
