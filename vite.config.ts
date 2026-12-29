import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Fails the build when output chunks import each other in a loop. Such a build can read a value before the other chunk
 * has made it, which leaves a blank page in production only (it took down v1.95); the dev server and Vitest never see it.
 */
function noChunkCycles(): Plugin {
  return {
    name: 'no-chunk-cycles',
    generateBundle(_options, bundle) {
      const done = new Set<string>();
      const visit = (file: string, path: string[]): void => {
        const at = path.indexOf(file);
        if (at >= 0) this.error(`Chunks import each other in a loop: ${[...path.slice(at), file].join(' -> ')}. Fix manualChunks in vite.config.ts.`);
        const chunk = bundle[file];
        if (done.has(file) || chunk?.type !== 'chunk') return;
        for (const next of chunk.imports) visit(next, [...path, file]);
        done.add(file);
      };
      for (const file of Object.keys(bundle)) visit(file, []);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), noChunkCycles()],
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const p = id.replace(/\\/g, '/');
          if (/\/node_modules\/(react|react-dom|dexie)\//.test(p)) return 'vendor';
          if (/\/src\/engine\/(srd-packs|rules-math|combat-machine|classes|dice|live-sync)\.ts$/.test(p)) return 'rulesEngine';
          if (/\/src\/engine\/(srd-spell-class-lookup|srd-spell-classes)\.ts$/.test(p)) return 'spellClasses';
          if (/\/src\/engine\/dm-tools\.ts$/.test(p)) return 'dmHub';
          if (/\/src\/engine\/(import-pipeline|import-normalize|ddb-pdf-importer|five-tools-adapter|pack-manifest|campaign-repo-sync)\.ts$/.test(p)) return 'importers';
          if (/\/src\/(state|storage)\//.test(p)) return 'store';
          return undefined;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5198,
    strictPort: true,
    open: false,
  },
});
