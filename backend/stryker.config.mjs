// Mutation testing: makes small breaks in the code ("mutants") and checks that a test notices each
// one. A mutant that survives is a missing or weak test. See docs/TESTING.md, "Mutation testing".
// Report only for now. To set a minimum score: thresholds: { break: 80 }
export default {
  testRunner: 'vitest',
  // The rules that hurt most when wrong. Add a file here together with its tests in
  // vitest.mutation.config.mjs.
  mutate: ['src/services/balance.service.ts', 'src/config/permissions.ts', 'src/utils/parse.ts'],
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'html', 'json'],
  clearTextReporter: { logTests: false },
  // Our tests load the app with require(), which "related" can't follow.
  vitest: { configFile: 'vitest.mutation.config.mjs', related: false },
};
