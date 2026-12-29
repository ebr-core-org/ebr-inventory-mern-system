import vitest from '@vitest/eslint-plugin';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import honestTests from '../tdd/eslint-tests.mjs';

// Tests only: refuses fake tests (see docs/TESTING.md, "Strict TDD").
export default defineConfig([
  { files: ['test/**/*.ts'], languageOptions: { parser: tseslint.parser } },
  honestTests(vitest, ['test/**/*.test.ts']),
]);
