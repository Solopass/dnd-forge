/** `bun run sim`: loads the simulator through Vite (the content loader needs `import.meta.glob`) and runs it. */
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { installDom } from './src/env';

const root = fileURLToPath(new URL('../..', import.meta.url));
const loader = fileURLToPath(new URL('./src/loader.ts', import.meta.url));
const diceTap = fileURLToPath(new URL('./src/dice-tap.ts', import.meta.url));

installDom();
const server = await createServer({
  root,
  configFile: false,
  mode: 'test', // switches the two-tab character sync off
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  resolve: {
    alias: [
      { find: /^(\.{1,2}\/)+(engine\/)?custom-content-loader$/, replacement: loader },
      // every roll goes through a recorder (the recorder itself imports `dice.ts` with its extension)
      { find: /^(\.{1,2}\/)+(src\/)?(engine\/)?dice$/, replacement: diceTap },
    ],
  },
});
let code = 1;
try {
  const main = await server.ssrLoadModule('/' + (process.env.SIM_ENTRY ?? 'tools/combat-sim/main.ts'));
  code = await (main.main as (argv: string[], root: string) => Promise<number>)(process.argv.slice(2), root);
} catch (e) {
  console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
} finally {
  await server.close();
}
process.exit(code);
