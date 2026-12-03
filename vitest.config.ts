import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

// tools/** has its own package and `bun test` (node-datachannel lives there): keep it out of the root run.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      exclude: [...configDefaults.exclude, 'tools/**'],
    },
  })
);
