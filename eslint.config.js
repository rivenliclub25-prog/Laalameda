import { readdirSync } from 'node:fs';
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

// ---------------------------------------------------------------------
// Reglas de dependencia (ARQUITECTURA.md, sección 4; fase A5b).
// Los módulos se leen de las carpetas: uno nuevo (p. ej. gestion/inventario) queda vigilado solo.
// ---------------------------------------------------------------------

const carpetas = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
};

const nada = (ruta) => [ruta, `${ruta}/**`];
const NO_PANEL = { group: nada('@/panel'), message: 'El panel solo lo carga el router (ARQUITECTURA.md, regla 6).' };
const NO_GESTION = { group: nada('@/areas/gestion'), message: 'Esta área no puede usar gestión (ARQUITECTURA.md, sección 4, regla 1).' };
const NO_OPERACION = { group: nada('@/areas/operacion'), message: 'Esta área no puede usar operación (ARQUITECTURA.md, sección 4, regla 1).' };
const NO_AREAS = { group: nada('@/areas'), message: 'Plataforma y núcleo no usan ninguna área (ARQUITECTURA.md, sección 4).' };
const NO_NUCLEO = { group: nada('@/nucleo'), message: 'Plataforma no usa el núcleo (ARQUITECTURA.md, sección 4).' };
const SOLO_MARCO = {
  // Ojo: si se excluye la carpeta entera (@/areas/web), ya no se puede volver a permitir marco.
  group: ['@/areas/web/*', '!@/areas/web/marco'],
  message: 'De la web solo se puede usar su marco, @/areas/web/marco (ARQUITECTURA.md, regla 5).',
};

/**
 * TPV sin conexión (docs/operacion/SIN-CONEXION.md, §5.3): el guardado local, el service worker y la
 * impresión van detrás de la capa plataforma/dispositivo. Solo su implementación para el navegador
 * (dispositivo/navegador) puede usar estas librerías; al pasar a escritorio solo cambia esa carpeta.
 */
const NAVEGADOR = 'src/plataforma/dispositivo/navegador/**';
const NO_DISPOSITIVO_DIRECTO = {
  group: ['dexie', 'dexie/*', 'workbox-*', 'virtual:pwa-register', 'virtual:pwa-register/*', '@/plataforma/lib/imprimir'],
  message: 'El guardado local, el service worker y la impresión solo se usan desde plataforma/dispositivo (ARQUITECTURA.md, regla 7).',
};
const MENSAJE_CAPA = 'Las pantallas no lo usan directamente: pasa por plataforma/dispositivo (ARQUITECTURA.md, regla 7).';

/** Prohibido entrar en otro módulo por dentro: solo por su puerta (`@/areas/club/tickets`, nunca `…/tickets/admin/…`). */
const soloPuerta = (propio) => ({
  group: ['@/areas/*/*/**', '@/nucleo/*/**', `!${propio}/**`],
  message: 'Otro módulo solo se usa por su puerta, su index.ts (ARQUITECTURA.md, sección 4, regla 4).',
});

/** Qué no puede usar cada área (además de la puerta). */
const PROHIBIDO = {
  web: [NO_OPERACION, NO_GESTION, NO_PANEL],
  club: [NO_OPERACION, NO_GESTION, SOLO_MARCO, NO_PANEL],
  operacion: [NO_GESTION, SOLO_MARCO, NO_PANEL],
  gestion: [SOLO_MARCO, NO_PANEL],
};

const bloque = (files, patterns, ignores) => ({
  files,
  ...(ignores ? { ignores } : {}),
  rules: { 'no-restricted-imports': ['error', { patterns: [...patterns, NO_DISPOSITIVO_DIRECTO] }] },
});

const dependencias = [
  // Plataforma (salvo plataforma/app, que es el cableado): no usa a nadie
  bloque(['src/plataforma/**/*.{ts,tsx}'], [NO_AREAS, NO_NUCLEO, NO_PANEL], ['src/plataforma/app/**', NAVEGADOR]),
  // La implementación de la capa para el navegador: igual que plataforma, pero sí puede usar dexie y el service worker
  {
    files: [`${NAVEGADOR}/*.{ts,tsx}`],
    rules: { 'no-restricted-imports': ['error', { patterns: [NO_AREAS, NO_NUCLEO, NO_PANEL] }] },
  },
  // El cableado y el panel: pueden usar todas las áreas, pero no las librerías de la capa
  bloque(['src/plataforma/app/**/*.{ts,tsx}', 'src/panel/**/*.{ts,tsx}'], []),
  // Núcleo: solo plataforma
  ...carpetas('src/nucleo').map((m) => bloque([`src/nucleo/${m}/**/*.{ts,tsx}`], [NO_AREAS, NO_PANEL, soloPuerta(`@/nucleo/${m}`)])),
  // Cada módulo de cada área
  ...Object.entries(PROHIBIDO).flatMap(([area, reglas]) =>
    carpetas(`src/areas/${area}`).map((m) =>
      bloque([`src/areas/${area}/${m}/**/*.{ts,tsx}`], [...reglas, soloPuerta(`@/areas/${area}/${m}`)])
    )
  ),
];

/** Ninguna pantalla imprime ni toca IndexedDB, Cache Storage o el service worker por su cuenta (SIN-CONEXION.md, §5.3). */
const sinAccesoDirecto = {
  files: ['src/areas/**/*.{ts,tsx}', 'src/panel/**/*.{ts,tsx}', 'src/nucleo/**/*.{ts,tsx}'],
  rules: {
    'no-restricted-globals': [
      'error',
      { name: 'print', message: MENSAJE_CAPA },
      { name: 'indexedDB', message: MENSAJE_CAPA },
      { name: 'caches', message: MENSAJE_CAPA },
    ],
    'no-restricted-properties': [
      'error',
      { object: 'window', property: 'print', message: MENSAJE_CAPA },
      { object: 'window', property: 'indexedDB', message: MENSAJE_CAPA },
      { object: 'window', property: 'caches', message: MENSAJE_CAPA },
      { object: 'navigator', property: 'serviceWorker', message: MENSAJE_CAPA },
    ],
  },
};

export default tseslint.config(
  { ignores: ['dist'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  ...dependencias,
  sinAccesoDirecto
);
