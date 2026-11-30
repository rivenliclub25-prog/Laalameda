import { useEffect } from 'react';
import { QRPage } from '@/areas/web/qr/QRPage';
import { HomePage } from '@/areas/web/portada/HomePage';
import { PrivacyGate, ProtectedRoute } from '@/auth/ProtectedRoute';
import { AdminRoute } from '@/auth/AdminRoute';
import { MisTicketsPage } from '@/pages/MisTicketsPage';
import { CamareroRoute } from '@/auth/CamareroRoute';
import { ClubPage } from '@/pages/ClubPage';
import { RecuperarPage } from '@/pages/RecuperarPage';
import { NuevaContrasenaPage } from '@/pages/NuevaContrasenaPage';
import { PrivacidadPage } from '@/pages/PrivacidadPage';
import { PerfilPage } from '@/pages/PerfilPage';
import { useRoute } from '@/plataforma/app/router';
import { lazyPagina } from '@/plataforma/app/lazyPagina';
import { PaginaDiferida } from '@/plataforma/app/PaginaDiferida';

// Carga diferida (ARQUITECTURA.md, A1b): el panel, el TPV, los pedidos desde la mesa y Café gratis se descargan al entrar en ellos.
const AdminPage = lazyPagina(() => import('@/pages/AdminPage'), 'AdminPage');
const CanjearPage = lazyPagina(() => import('@/pages/CanjearPage'), 'CanjearPage');
const PosPage = lazyPagina(() => import('@/pages/PosPage'), 'PosPage');
const MesaPage = lazyPagina(() => import('@/pages/MesaPage'), 'MesaPage');
const PedirPage = lazyPagina(() => import('@/pages/PedirPage'), 'PedirPage');
const CafeGratisPage = lazyPagina(() => import('@/pages/CafeGratisPage'), 'CafeGratisPage');

function App() {
  const { path, anchor } = useRoute();

  useEffect(() => {
    if (path !== '/') {
      window.scrollTo(0, 0);
    }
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
    case '/admin':
      return (
        <AdminRoute>
          <PaginaDiferida>
            <AdminPage />
          </PaginaDiferida>
        </AdminRoute>
      );
  }
}

export default App;
