import { useEffect, useRef, type ReactNode } from 'react';
import { useAuth } from '@/plataforma/sesion/AuthContext';
import { RouteLoading } from '@/areas/club/cuenta/ProtectedRoute';
import { getHashParams, navigate } from '@/plataforma/app/router';

/**
 * Solo para camareros (profiles.es_camarero). Sin sesión lleva a iniciar sesión y vuelve aquí con el
 * mismo código; con sesión pero sin el permiso, al perfil con un aviso.
 * Es una comodidad de la web: quien protege el canje es la base de datos (redeem_ticket).
 */
export function CamareroRoute({
  children,
  tambienAdmin = false,
  volver = 'canjear',
}: {
  children: ReactNode;
  /** También deja pasar a los admins sin es_camarero (p. ej. #/gasto). */
  tambienAdmin?: boolean;
  /** A dónde vuelve tras iniciar sesión. */
  volver?: 'canjear' | 'gasto' | 'inventario';
}) {
  const { session, loading, esCamarero, isAdmin, roleLoading, notify } = useAuth();
  const permitido = esCamarero || (tambienAdmin && isAdmin);
  const hashOnMount = useRef(window.location.hash);
  const checking = loading || roleLoading;

  useEffect(() => {
    if (checking || window.location.hash !== hashOnMount.current) return;
    if (!session) {
      const codigo = volver === 'canjear' ? getHashParams().get('c') : null;
      navigate('/club', {
        replace: true,
        params: { modo: 'login', volver, ...(codigo ? { c: codigo } : {}) },
      });
    } else if (!permitido) {
      notify({
        kind: 'error',
        text:
          volver === 'gasto'
            ? 'Los gastos los registra el personal del bar.'
            : volver === 'inventario'
              ? 'El inventario lo lleva el personal del bar.'
              : 'Este código lo canjea el personal del bar. Enséñaselo en la barra.',
      });
      navigate('/perfil', { replace: true });
    }
  }, [checking, session, permitido, notify, volver]);

  if (checking) return <RouteLoading />;

  return session && permitido ? <>{children}</> : null;
}
