import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// tools/** has its own package and `bun test` (node-datachannel lives there): keep it out of the root run.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      exclude: [...configDefaults.exclude, 'tools/**'],
      // The default is one worker per CPU thread (31 on a 32-thread PC). Each worker loads jsdom and the ~4,000-entry
      // compendium, so the default took ~60 GB of RAM. Four workers cut a full run to ~25 GB (see the test-memory plan for the rest).
      pool: 'forks',
      poolOptions: { forks: { minForks: 1, maxForks: 4 } },
    },
  })
);
