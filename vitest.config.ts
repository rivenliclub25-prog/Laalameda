import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

// Pruebas de lógica sin navegador (p. ej. las reglas de la cola, SIN-CONEXION.md §6).
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
