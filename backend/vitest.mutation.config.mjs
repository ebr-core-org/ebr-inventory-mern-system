import { defineConfig } from 'vitest/config';

// The tests that Stryker runs (stryker.config.mjs): the ones that cover the mutated files.
// One project, because Stryker runs them in a copy of backend/ that has no frontend next to it.
export default defineConfig({
  test: {
    setupFiles: ['test/setup/env.ts', 'test/setup/typescript.ts'],
    globalSetup: ['test/setup/globalSetup.ts'],
    include: [
      'test/unit/services/ledger.test.ts',
      'test/unit/utils/*.test.ts',
      'test/unit/config/permissions.test.ts',
      'test/unit/controllers/parsers.test.ts',
      'test/integration/balance.test.ts',
      'test/integration/authz.test.ts',
    ],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
