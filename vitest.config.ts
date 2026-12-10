import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    reporters: ['verbose'],
    // Usa node:test y lo ejecuta CI aparte.
    exclude: [...configDefaults.exclude, 'scripts/release.test.mjs'],
  },
});
