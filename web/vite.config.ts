/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  // En mrtz.app la web vivirá bajo su propia ruta; en local y en los tests, en la raíz.
  base: process.env.VITRINE_BASE ?? '/',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: {
    // Los de e2e/ son de Playwright y corren contra la web compilada.
    include: ['src/**/*.test.ts'],
  },
});
