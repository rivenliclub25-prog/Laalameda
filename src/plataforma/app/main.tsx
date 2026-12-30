import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from '@/areas/club/cuenta/AuthProvider';
import { BloqueoEntorno, FranjaEntorno } from '@/plataforma/ui/Entorno';
import { bloqueoEntorno } from '@/plataforma/lib/supabase';
import { montarDispositivo } from '@/plataforma/dispositivo';
import { crearDispositivoNavegador } from '@/plataforma/dispositivo/navegador';
import { servidorSupabase } from '@/plataforma/lib/sincronizar';
import { AvisoVersion } from '@/plataforma/ui/AvisoVersion';
import '@/index.css';

// Capa del dispositivo (SIN-CONEXION.md, §5): hoy, la del navegador (PWA).
montarDispositivo(crearDispositivoNavegador(servidorSupabase));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {bloqueoEntorno ? (
      // Entorno y base de datos no casan (p. ej. en local con la de PRODUCCIÓN): no se arranca nada.
      <BloqueoEntorno mensaje={bloqueoEntorno} />
    ) : (
      <>
        <FranjaEntorno />
        <AuthProvider>
          <App />
        </AuthProvider>
        <AvisoVersion />
      </>
    )}
  </StrictMode>
);
