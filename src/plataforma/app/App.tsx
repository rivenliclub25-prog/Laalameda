import { useEffect } from 'react';
import { QRPage } from '@/areas/web/qr/QRPage';
import { HomePage } from '@/areas/web/portada/HomePage';
import { PrivacyGate, ProtectedRoute } from '@/areas/club/cuenta/ProtectedRoute';
import { AdminRoute } from '@/areas/club/cuenta/AdminRoute';
import { MisTicketsPage } from '@/areas/club/tickets/pages/MisTicketsPage';
import { CamareroRoute } from '@/areas/club/cuenta/CamareroRoute';
import { ClubPage } from '@/areas/club/cuenta/pages/ClubPage';
import { RecuperarPage } from '@/areas/club/cuenta/pages/RecuperarPage';
import { NuevaContrasenaPage } from '@/areas/club/cuenta/pages/NuevaContrasenaPage';
import { PrivacidadPage } from '@/areas/club/cuenta/pages/PrivacidadPage';
import { PerfilPage } from '@/areas/club/cuenta/pages/PerfilPage';
import { useRoute } from '@/plataforma/app/router';
import { lazyPagina } from '@/plataforma/app/lazyPagina';
import { PaginaDiferida } from '@/plataforma/app/PaginaDiferida';
import { dispositivo } from '@/plataforma/dispositivo';

// Carga diferida (ARQUITECTURA.md, A1b): el panel, el TPV, los pedidos desde la mesa y Café gratis se descargan al entrar en ellos.
const PanelPage = lazyPagina(() => import('@/panel/PanelPage'), 'PanelPage');
const CanjearPage = lazyPagina(() => import('@/areas/club/tickets/pages/CanjearPage'), 'CanjearPage');
const PosPage = lazyPagina(() => import('@/areas/operacion/tpv/pages/PosPage'), 'PosPage');
const MesaPage = lazyPagina(() => import('@/areas/operacion/pedidos/pages/MesaPage'), 'MesaPage');
const PedirPage = lazyPagina(() => import('@/areas/operacion/pedidos/pages/PedirPage'), 'PedirPage');
const CafeGratisPage = lazyPagina(() => import('@/areas/club/cafe-gratis/pages/CafeGratisPage'), 'CafeGratisPage');
const GastoPage = lazyPagina(() => import('@/areas/gestion/gastos/pages/GastoPage'), 'GastoPage');
const InventarioPage = lazyPagina(() => import('@/areas/gestion/inventario/pages/InventarioPage'), 'InventarioPage');

function App() {
  const { path, anchor } = useRoute();

  useEffect(() => {
    if (path !== '/') {
      window.scrollTo(0, 0);
    }
  }, [path]);

  // App instalable (SIN-CONEXION.md, F1): se registra al abrir el TPV; en el resto de páginas, solo si
  // este navegador ya la tenía (el ordenador del TPV). Los clientes nunca la reciben.
  useEffect(() => {
    dispositivo().aplicacion.arrancar(path === '/pos');
  }, [path]);

  if (path === '/') {
    return <HomePage anchor={anchor} />;
  }

  if (path === '/qr') {
    return <QRPage />;
  }

  switch (path) {
    case '/club':
      return <ClubPage />;
    case '/recuperar':
      return <RecuperarPage />;
    case '/nueva-contrasena':
      return <NuevaContrasenaPage />;
    case '/privacidad':
      return <PrivacidadPage />;
    case '/perfil':
      return (
        <ProtectedRoute>
          <PerfilPage />
        </ProtectedRoute>
      );
    case '/mis-tickets':
      return (
        <ProtectedRoute>
          <MisTicketsPage />
        </ProtectedRoute>
      );
    case '/canjear':
      return (
        <CamareroRoute>
          <PaginaDiferida>
            <CanjearPage />
          </PaginaDiferida>
        </CamareroRoute>
      );
    case '/pos':
      return (
        <CamareroRoute>
          <PaginaDiferida>
            <PosPage />
          </PaginaDiferida>
        </CamareroRoute>
      );
    case '/mesa':
      return (
        <PrivacyGate>
          <PaginaDiferida>
            <MesaPage />
          </PaginaDiferida>
        </PrivacyGate>
      );
    case '/pedir':
      return (
        <PrivacyGate>
          <PaginaDiferida>
            <PedirPage />
          </PaginaDiferida>
        </PrivacyGate>
      );
    case '/cafe-gratis':
      return (
        <PrivacyGate>
          <PaginaDiferida>
            <CafeGratisPage />
          </PaginaDiferida>
        </PrivacyGate>
      );
    case '/gasto':
      // Gastos (GASTOS.md): camareros y admins; la base de datos lo comprueba igualmente.
      return (
        <CamareroRoute tambienAdmin volver="gasto">
          <PaginaDiferida>
            <GastoPage />
          </PaginaDiferida>
        </CamareroRoute>
      );
    case '/inventario':
      // Inventario (INVENTARIO.md): camareros y admins; la base de datos lo comprueba igualmente.
      return (
        <CamareroRoute tambienAdmin volver="inventario">
          <PaginaDiferida>
            <InventarioPage />
          </PaginaDiferida>
        </CamareroRoute>
      );
    case '/admin':
      return (
        <AdminRoute>
          <PaginaDiferida>
            <PanelPage />
          </PaginaDiferida>
        </AdminRoute>
      );
  }
}

export default App;
