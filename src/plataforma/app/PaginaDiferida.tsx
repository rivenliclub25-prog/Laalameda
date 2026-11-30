import { Component, Suspense, type ReactNode } from 'react';
import { RouteLoading } from '@/areas/club/cuenta/ProtectedRoute';

/** Si la página no se pudo descargar (o falla al abrirse), un aviso con «Recargar» en vez de una pantalla en blanco. */
class FalloDePagina extends Component<{ children: ReactNode }, { fallo: boolean }> {
  state = { fallo: false };

  static getDerivedStateFromError() {
    return { fallo: true };
  }

  render() {
    if (!this.state.fallo) return this.props.children;
    return (
      <div className="flex min-h-[50vh] items-center justify-center px-4" role="alert">
        <div className="max-w-sm text-center">
          <p className="font-medium text-carbon">No se pudo abrir esta página.</p>
          <p className="mt-1 text-sm text-carbon/70">Comprueba la conexión y vuelve a intentarlo. No se ha perdido nada.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-full bg-vino px-5 py-2 text-sm font-medium text-white hover:bg-vino/90"
          >
            Recargar
          </button>
        </div>
      </div>
    );
  }
}

/** Envuelve una página cargada con `lazyPagina`: «Cargando…» mientras se descarga (ARQUITECTURA.md, A1b). */
export function PaginaDiferida({ children }: { children: ReactNode }) {
  return (
    <FalloDePagina>
      <Suspense fallback={<RouteLoading />}>{children}</Suspense>
    </FalloDePagina>
  );
}
