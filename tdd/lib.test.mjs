// Tests of the TDD check's own rules. Run from the repo root: node --test tdd/lib.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { behaviourChanged, isGuard, isSource, isTest, judgeGreen, judgeRed, weakened } from './lib.mjs';

const FILE = 'backend/test/unit/a.test.ts';
const base = `
import { it, expect, describe, beforeEach } from 'vitest';
import { add } from '../../src/add';
const CASES = [1, 2, 3];
beforeEach(() => reset());
describe('add', () => {
  it('adds', () => {
    expect(add(1, 2)).toBe(3);
    expect(add(0, 0)).toBe(0);
  });
  it.each([[1], [2]])('takes %i', (n) => { expect(add(n, 0)).toBe(n); });
});
`;
const change = (from, to) => {
  assert.ok(base.includes(from), from);
  return weakened({ [FILE]: base }, { [FILE]: base.replace(from, to) });
};

describe('weakened', () => {
  it('accepts an unchanged file, formatting, comments and trailing commas', () => {
    assert.deepEqual(change("it('adds', () => {", "// why\n  it('adds',   () => {\n\n"), []);
    assert.deepEqual(change('[1, 2, 3]', '[\n  1,\n  2,\n  3,\n]'), []);
  });
  it('accepts a new test and a new import in an existing file', () => {
    assert.deepEqual(change("  it('adds'", "  it('new', () => { expect(add(5, 5)).toBe(10); });\n  it('adds'"), []);
    assert.deepEqual(change('import { add }', 'import { add, sub }'), []);
  });
  it('accepts a test moved to another changed file', () => {
    const moved = 'backend/test/unit/b.test.ts';
    assert.deepEqual(weakened({ [FILE]: base }, { [moved]: base }), []);
  });
  const cheats = {
    'a deleted assertion': ['    expect(add(0, 0)).toBe(0);\n', ''],
    'a loosened assertion': ['.toBe(3)', '.toBeDefined()'],
    'a changed expected value': ['.toBe(3)', '.toBe(4)'],
    'an early return': ["it('adds', () => {", "it('adds', () => { return;"],
    'a skipped test': ["it('adds'", "it.skip('adds'"],
    'a removed table row': ['[[1], [2]]', '[[1]]'],
    'a shortened list': ['[1, 2, 3]', '[1]'],
    'a changed hook': ['reset()', 'undefined'],
    'a swapped import': ['../../src/add', './fakeAdd'],
    'a new mock': ['const CASES', "vi.mock('../../src/add');\nconst CASES"],
  };
  for (const [name, [from, to]] of Object.entries(cheats)) {
    it(`catches ${name}`, () => assert.equal(change(from, to).length > 0, true));
  }
  it('catches a deleted file, and one of two identical tests removed', () => {
    assert.ok(weakened({ [FILE]: base }, {}).length > 0);
    const one = "it('x', () => { expect(1 + a).toBe(2); });";
    assert.equal(weakened({ [FILE]: `${one}\n${one}` }, { [FILE]: one }).length, 1);
  });
});

const result = (status, tests, file = FILE) => ({ file, status, tests: tests.map(([name, s]) => ({ name, status: s })) });

describe('judgeRed', () => {
  it('counts a test that failed on the old code and passes on the new', () => {
    const green = [result('passed', [['a', 'passed'], ['b', 'passed']])];
    const red = [result('failed', [['a', 'failed'], ['b', 'passed']])];
    assert.deepEqual(judgeRed(red, green), [`${FILE} > a`]);
  });
  it('counts a file that could not load on the old code', () => {
    assert.deepEqual(judgeRed([result('failed', [])], [result('passed', [['a', 'passed']])]), [`${FILE} > a`]);
  });
  it('counts nothing when no test failed, or it still fails', () => {
    assert.deepEqual(judgeRed([result('passed', [['a', 'passed']])], [result('passed', [['a', 'passed']])]), []);
    assert.deepEqual(judgeRed([result('failed', [['a', 'failed']])], [result('failed', [['a', 'failed']])]), []);
  });
});

describe('judgeGreen', () => {
  it('accepts passing tests', () => assert.deepEqual(judgeGreen([result('passed', [['a', 'passed']])], [FILE]), []));
  it('refuses failed, skipped and todo tests, load errors, empty and missing files', () => {
    for (const status of ['failed', 'skipped', 'pending', 'todo']) {
      assert.equal(judgeGreen([result('passed', [['a', status]])], [FILE]).length, 1, status);
    }
    assert.equal(judgeGreen([result('failed', [])], [FILE]).length, 1);
    assert.equal(judgeGreen([], [FILE]).length, 1);
  });
});

describe('which files count', () => {
  it('knows tests, source and guards', () => {
    assert.ok(isTest('frontend/src/a/B.test.tsx') && isTest(FILE) && !isTest('backend/src/a.ts'));
    assert.ok(isSource('backend/src/a.ts') && isSource('frontend/src/B.tsx') && isSource('backend/server.ts'));
    for (const f of ['frontend/src/B.test.tsx', 'frontend/src/a.css', 'docs/a.md', 'backend/test/helpers/db.ts']) assert.ok(!isSource(f), f);
    for (const f of ['tdd/check.mjs', '.github/workflows/test.yml', 'backend/vitest.config.mjs', 'backend/vitest.mutation.config.mjs', 'backend/stryker.config.mjs', 'frontend/vitest.config.js',
      'frontend/vite.config.js', 'backend/test/helpers/db.ts', 'backend/test/setup/env.ts', 'frontend/test/setup.ts', 'backend/eslint.config.mjs',
      '.claude/settings.json', '.claude/hooks/a.mjs', '.githooks/pre-push', 'CLAUDE.md']) assert.ok(isGuard(f), f);
    for (const f of [FILE, 'backend/src/a.ts', 'docs/TESTING.md']) assert.ok(!isGuard(f), f);
  });
  it('ignores source changes that cannot change behaviour', () => {
    assert.equal(behaviourChanged('a.ts', 'const a = 1;', '// note\nconst a: number = 1;'), false);
    assert.equal(behaviourChanged('a.ts', undefined, 'export interface A { b: string }'), false);
    assert.equal(behaviourChanged('a.ts', 'const a = 1;', 'const a = 2;'), true);
    assert.equal(behaviourChanged('a.tsx', undefined, 'export const A = () => <p>hi</p>'), true);
  });
});
