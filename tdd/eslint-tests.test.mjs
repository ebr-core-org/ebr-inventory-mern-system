// Tests that the lint rules refuse fake tests. Run from the repo root: node --test tdd/eslint-tests.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { it } from 'node:test';
import { pathToFileURL } from 'node:url';
import honestTests from './eslint-tests.mjs';

const require = createRequire(path.resolve('backend/package.json'));
const { Linter } = require('eslint');
const plugin = await import(pathToFileURL(require.resolve('@vitest/eslint-plugin')));
const lint = (code) => new Linter().verify(code, [honestTests(plugin.default ?? plugin, ['**/*.js'])], 'a.js').map((m) => m.ruleId ?? m.message);

const honest = "it('a', () => { expect(add(1), 'why').toBe(2); });";

it('accepts honest tests, and it.fails with a reason', () => {
  assert.deepEqual(lint(honest), []);
  assert.deepEqual(lint(`// Known bug: rounds down.\n${honest.replace('it(', 'it.fails(')}`), []);
});

const fakes = {
  '.only': honest.replace('it(', 'it.only('),
  '.skip': honest.replace('it(', 'it.skip('),
  'describe.skip': `describe.skip('b', () => { ${honest} });`,
  '.todo': "it.todo('a');",
  '.skipIf': honest.replace('it(', 'it.skipIf(true)('),
  'no expect': "it('a', () => { add(1); });",
  'expect(true)': "it('a', () => { expect(true).toBe(true); });",
  'expect without a matcher': "it('a', () => { expect(add(1)); });",
  'a commented-out test': `// ${honest}\n${honest}`,
  'it.fails without a reason': honest.replace('it(', 'it.fails('),
  'eslint-disable': `/* eslint-disable */\n${honest.replace('it(', 'it.only(')}`,
};
for (const [name, code] of Object.entries(fakes)) it(`refuses ${name}`, () => assert.notDeepEqual(lint(code), []));
