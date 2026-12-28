import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { devvit } from '@devvit/start/vite';

/** Every library in the game with its licence text, shown on the Licences page. */
const LICENSES_FILE = 'licenses.json';

/** Young Serif, for the word "Pitched" and every other heading. */
const TITLE_FONT = 'young-serif-latin-400-normal.woff2';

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

/**
 * Each page starts with a small script that asks the server, then loads the rest (see
 * src/client/lib/init.ts). This tells the browser about the rest, and the title's font, up front,
 * so they load alongside that script and not after it.
 */
const preload = (): Plugin => ({
  name: 'preload',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle, chunk }) {
      if (!bundle || !chunk) return;
      const scripts = new Set<string>();
      const add = (file: string) => {
        const script = bundle[file];
        if (script?.type !== 'chunk' || scripts.has(file)) return;
        scripts.add(file);
        script.imports.forEach(add);
      };
      chunk.dynamicImports.forEach(add);
      // Vite already adds the ones the page's own script imports.
      [chunk.fileName, ...chunk.imports].forEach((f) => scripts.delete(f));

      if (!bundle[TITLE_FONT]) this.error(`${TITLE_FONT} is missing`);
      const link = (attrs: Record<string, string>) => ({
        tag: 'link',
        attrs: { ...attrs, crossorigin: true },
        injectTo: 'head' as const,
      });
      return [
        link({
          rel: 'preload',
          as: 'font',
          type: 'font/woff2',
          href: `/${TITLE_FONT}`,
        }),
        ...[...scripts].map((file) =>
          link({ rel: 'modulepreload', href: `/${file}` })
        ),
      ];
    },
  },
});

export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    devvit({ client: { build: { license: { fileName: LICENSES_FILE } } } }),
    tailwindLicense(),
    preload(),
  ],
});
