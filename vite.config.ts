import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

/**
 * Emits `dist/precache-manifest.json` listing emitted production assets (JS/CSS/HTML/SVG/PNG/WOFF2/webmanifest/JSON)
 * and stamps a deterministic build hash into `dist/sw.js` so offline cache invalidation is automatic.
 */
function swPrecacheManifest(): Plugin {
  let outDir = 'dist';
  let buildHash = '';
  return {
    name: 'sw-precache-manifest',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle)
        .filter((file) => !file.endsWith('.map') && file !== 'sw.js' && file !== 'precache-manifest.json')
        .sort()
        .map((file) => `./${file}`);
      buildHash = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.json',
        source: JSON.stringify(assets, null, 2),
      });
    },
    closeBundle() {
      const swPath = resolve(outDir, 'sw.js');
      try {
        const src = readFileSync(swPath, 'utf8');
        if (src.includes('__BUILD_HASH__')) {
          writeFileSync(swPath, src.replace('__BUILD_HASH__', buildHash || String(Date.now())), 'utf8');
        }
      } catch {
        // Ignore when sw.js isn't emitted (e.g. non-standard build outputs).
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), noChunkCycles(), swPrecacheManifest()],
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
