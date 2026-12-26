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
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-dom/client', 'dexie'],
          rulesEngine: [
            // srd-packs and classes need each other's shared modules: in two chunks they import each other in a loop
            './src/engine/srd-packs.ts',
            './src/engine/rules-math.ts',
            './src/engine/combat-machine.ts',
            './src/engine/classes.ts',
            './src/engine/dice.ts',
            './src/engine/live-sync.ts',
          ],
          spellClasses: ['./src/engine/srd-spell-class-lookup.ts', './src/engine/srd-spell-classes.ts'],
          dmHub: ['./src/engine/dm-tools.ts'],
          importers: [
            './src/engine/import-pipeline.ts',
            './src/engine/import-normalize.ts',
            './src/engine/ddb-pdf-importer.ts',
            './src/engine/five-tools-adapter.ts',
            './src/engine/pack-manifest.ts',
            './src/engine/campaign-repo-sync.ts',
          ],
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
