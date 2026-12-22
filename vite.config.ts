import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    // Even Hub skips the default hidden .vite directory when packaging.
    license: { fileName: 'THIRD-PARTY-NOTICES.txt' },
  },
  plugins: [
    {
      name: 'crypto-hud-license',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'LICENSE.txt',
          source: readFileSync(new URL('./LICENSE', import.meta.url), 'utf8'),
        });
      },
    },
  ],
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
