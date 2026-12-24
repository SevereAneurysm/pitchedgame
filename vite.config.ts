import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { devvit } from '@devvit/start/vite';

/** Every library in the game with its licence text, shown on the Licences page. */
const LICENSES_FILE = 'licenses.json';

/** Vite lists what it bundles, but misses Tailwind: its styles are copied into ours, not imported. */
const tailwindLicense = (): Plugin => ({
  name: 'tailwind-license',
  applyToEnvironment: (environment) => environment.name === 'client',
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      const file = bundle[LICENSES_FILE];
      if (file?.type !== 'asset') this.error(`${LICENSES_FILE} is missing`);
      const read = (name: string) =>
        readFileSync(`node_modules/tailwindcss/${name}`, 'utf8');
      const { name, version, license } = JSON.parse(read('package.json'));
      file.source = JSON.stringify([
        ...JSON.parse(String(file.source)),
        { name, version, identifier: license, text: read('LICENSE').trim() },
      ]);
    },
  },
});

export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    devvit({ client: { build: { license: { fileName: LICENSES_FILE } } } }),
    tailwindLicense(),
  ],
});
