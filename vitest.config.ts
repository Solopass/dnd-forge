import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// tools/** has its own package and `bun test` (node-datachannel lives there): keep it out of the root run.
export default mergeConfig(
  viteConfig,
  defineConfig({
    resolve: {
      // Tests read the SRD library through a wrapper that can return a slim subset (see
      // src/state/__tests__/test-compendium.ts). The wrapper imports the real module with its `.ts`
      // extension, which this pattern does not match.
      alias: [
        {
          find: /^(\.{1,2}\/)+(engine\/)?custom-content-loader$/,
          replacement: fileURLToPath(new URL('./src/state/__tests__/custom-content-loader-slim.ts', import.meta.url)),
        },
      ],
    },
    test: {
      // .claude/worktrees holds other chats' copies of the whole project
      exclude: [...configDefaults.exclude, 'tools/**', '.claude/**'],
      // The default is one worker per CPU thread (31 on a 32-thread PC). Each worker loads jsdom and the ~4,000-entry
      // compendium, so the default took ~60 GB of RAM. Four workers cut a full run to ~25 GB (see the test-memory plan for the rest).
      pool: 'forks',
      poolOptions: { forks: { minForks: 1, maxForks: 4 } },
    },
  })
);
