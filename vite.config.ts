import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
import { leerEntorno, problemaDeEntorno } from './src/plataforma/lib/entornoReglas';

/**
 * Entornos (ENTORNOS.md, E2): no se arranca ni se construye la web si el entorno y la base de datos
 * no casan (p. ej. en local con la de PRODUCCIÓN). Fuera de producción, además, la página lleva
 * «noindex» (Google no la muestra) y el entorno delante del título.
 */
function entornos(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), '');
  const entorno = leerEntorno(env.VITE_APP_ENV);
  return {
    name: 'la-alameda-entornos',
    config() {
      const problema = problemaDeEntorno(env.VITE_APP_ENV, env.VITE_SUPABASE_URL);
      if (problema) throw new Error(`\n\n  🔒 ${problema}\n`);
    },
    transformIndexHtml(html) {
      if (entorno === 'produccion') return html;
      const etiqueta = entorno === 'pruebas' ? 'PRUEBAS' : 'LOCAL';
      return html
        .replace('<title>', `<title>[${etiqueta}] `)
        .replace('</head>', '    <meta name="robots" content="noindex, nofollow" />\n  </head>');
    },
  };
}

/**
 * TPV sin conexión, F1 (docs/operacion/SIN-CONEXION.md): app instalable que abre sin red.
 * - Guarda todo el código (también las páginas de carga diferida), no las fotos.
 * - El service worker no se registra aquí: lo registra la capa plataforma/dispositivo solo al abrir el
 *   TPV (los clientes nunca lo reciben) y nunca recarga sola (registerType 'prompt': botón «Actualizar»).
 * - PRUEBAS y producción comparten dominio: sus cachés llevan el entorno en el nombre.
 */
function pwa(mode: string) {
  const env = loadEnv(mode, process.cwd(), '');
  const entorno = leerEntorno(env.VITE_APP_ENV);
  const etiqueta = entorno === 'produccion' ? '' : entorno === 'pruebas' ? '[PRUEBAS] ' : '[LOCAL] ';
  const id = entorno === 'produccion' ? 'alameda' : `alameda-${entorno}`;
  return VitePWA({
    registerType: 'prompt',
    injectRegister: false,
    includeAssets: ['iconos/icono.svg', 'iconos/apple-touch-icon.png'],
    manifest: {
      name: `${etiqueta}TPV La Alameda`,
      short_name: entorno === 'produccion' ? 'TPV Alameda' : `TPV ${entorno}`,
      description: 'TPV del bar La Alameda',
      lang: 'es',
      start_url: './#/pos',
      scope: './',
      display: 'standalone',
      background_color: '#F6F1E7',
      theme_color: '#6E1423',
      icons: [
        { src: 'iconos/icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'iconos/icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: 'iconos/icono-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      cacheId: id,
      globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
      globIgnores: ['images/**'],
      navigateFallback: 'index.html',
      cleanupOutdatedCaches: true,
      maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      runtimeCaching: [
        {
          // La copia de respaldo de la carta (POS.md, D11): primero la red; sin red, la última guardada.
          urlPattern: ({ url }) => url.pathname.endsWith('/catalogo.json'),
          handler: 'NetworkFirst',
          options: { cacheName: `${id}-carta`, networkTimeoutSeconds: 4 },
        },
        {
          urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
          handler: 'StaleWhileRevalidate',
          options: { cacheName: `${id}-fuentes-css` },
        },
        {
          urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
          handler: 'CacheFirst',
          options: {
            cacheName: `${id}-fuentes`,
            expiration: { maxEntries: 30, maxAgeSeconds: 365 * 24 * 60 * 60 },
            cacheableResponse: { statuses: [0, 200] },
          },
        },
      ],
    },
    devOptions: { enabled: false },
  });
}

/**
 * vite-plugin-pwa pone el manifest en index.html, y entonces Chrome ofrecería «Instalar TPV» también a
 * los clientes en la portada. Se quita de aquí y lo añade la capa del dispositivo solo al abrir el TPV.
 */
function manifestSoloEnTpv(): Plugin {
  return {
    name: 'la-alameda-manifest-solo-tpv',
    enforce: 'post',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/\s*<link rel="manifest"[^>]*>/g, ''),
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [entornos(mode), react(), pwa(mode), manifestSoloEnTpv()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
}));
