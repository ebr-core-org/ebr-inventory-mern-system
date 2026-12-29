// The TDD check: proves that a branch's tests are honest. See docs/TESTING.md, "Strict TDD".
//
//   node tdd/check.mjs [base]     compares HEAD (committed work) with base (origin/staging)
//
// 1. Red:      if code changed, at least one test must fail on the OLD code.
// 2. Green:    every added or changed test file passes on the new code, with nothing skipped.
// 3. Old tests: existing tests weren't edited, removed or mocked, and still pass on the NEW code.
// 4. Guards:   the test setup, CI, lint rules and this check weren't changed.
// A person can approve 3 and 4 with the label test-change-approved, and 1 with tdd-exempt
// (LABELS: comma-separated, set by .github/workflows/tdd.yml). Nothing excuses 2.
// Works in throwaway copies (git worktrees), so your files are never touched.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { behaviourChanged, isGuard, isSource, isSupport, isTest, judgeGreen, judgeRed, weakened } from './lib.mjs';

const run = promisify(execFile);
const root = process.cwd();
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const labels = (process.env.LABELS ?? '').split(',').map((l) => l.trim());
const APPROVED = 'test-change-approved';
const EXEMPT = 'tdd-exempt';

const head = git('rev-parse', 'HEAD').trim();
const base = git('merge-base', process.argv[2] ?? 'origin/staging', head).trim();
const list = (commit) => git('ls-tree', '-r', '--name-only', '-z', commit).split('\0').filter(Boolean);
const files = { base: new Set(list(base)), head: new Set(list(head)) };
const changed = git('diff', '--name-only', '--no-renames', '-z', base, head).split('\0').filter(Boolean);
const text = (side, file) => (files[side].has(file) ? git('show', `${side === 'base' ? base : head}:${file}`) : undefined);
const texts = (side, names) => Object.fromEntries(names.filter((f) => files[side].has(f)).map((f) => [f, text(side, f)]));

const sources = changed.filter((f) => isSource(f) && behaviourChanged(f, text('base', f), text('head', f)));
const tests = changed.filter(isTest);
const newTests = tests.filter((f) => files.head.has(f));
const supportChanged = changed.some(isSupport);
// Changed setup can affect every test, so then all the old tests run on the new code.
const oldTests = supportChanged ? [...files.base].filter(isTest) : tests.filter((f) => files.base.has(f));

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdd-check-'));
const trees = [];

// A copy of `commit`; testsFrom: the commit its tests and their setup come from.
function tree(name, commit, testsFrom) {
  const dir = path.join(temp, name);
  git('worktree', 'add', '--detach', '--quiet', dir, commit);
  trees.push(dir);
  if (testsFrom) {
    const isTestSide = (f) => isTest(f) || isSupport(f);
    for (const f of files[commit === base ? 'base' : 'head']) if (isTestSide(f)) fs.rmSync(path.join(dir, f));
    const wanted = [...files[testsFrom === base ? 'base' : 'head']].filter(isTestSide);
    if (wanted.length) execFileSync('git', ['checkout', testsFrom, '--', ...wanted], { cwd: dir, stdio: 'pipe' });
  }
  for (const app of ['backend', 'frontend']) fs.symlinkSync(path.join(root, app, 'node_modules'), path.join(dir, app, 'node_modules'));
  return dir;
}

// Runs the test files in a copy. Gives [{ file, status, tests: [{ name, status }] }].
async function vitest(dir, wanted) {
  const perApp = await Promise.all(
    ['backend', 'frontend'].map(async (app) => {
      const mine = wanted.filter((f) => f.startsWith(`${app}/`)).map((f) => f.slice(app.length + 1));
      if (!mine.length) return [];
      const output = path.join(temp, `${path.basename(dir)}-${app}.json`);
      const args = [path.join(root, app, 'node_modules/vitest/vitest.mjs'), 'run', '--reporter=json', `--outputFile=${output}`, ...mine];
      let log = '';
      try {
        await run(process.execPath, args, { cwd: path.join(dir, app), maxBuffer: 1 << 28, env: { ...process.env, CI: 'true' } });
      } catch (err) {
        log = `${err.stdout}\n${err.stderr}`; // failing tests are expected; the report says which
      }
      if (!fs.existsSync(output)) throw new Error(`vitest gave no report for ${app} in ${path.basename(dir)}:\n${log.slice(-3000)}`);
      return JSON.parse(fs.readFileSync(output, 'utf8')).testResults.map((r) => ({
        file: path.relative(fs.realpathSync(dir), fs.realpathSync(r.name)),
        status: r.status,
        tests: r.assertionResults.map((t) => ({ name: t.fullName, status: t.status })),
      }));
    }),
  );
  return perApp.flat();
}

function cleanUp() {
  for (const dir of trees) git('worktree', 'remove', '--force', dir);
  fs.rmSync(temp, { recursive: true, force: true });
}

const report = [];
let failed = false;
// good/bad: the title when there are no problems, and when there are.
function section(good, bad, problems, label) {
  const excused = problems.length > 0 && label !== undefined && labels.includes(label);
  if (problems.length && !excused) failed = true;
  report.push(problems.length ? `### ${excused ? '🟡' : '❌'} ${bad}` : `### ✅ ${good}`);
  if (excused) report.push(`A person approved this with the \`${label}\` label:`);
  report.push(...problems.slice(0, 30).map((p) => `- ${p}`));
  if (problems.length > 30) report.push(`- …and ${problems.length - 30} more`);
  if (problems.length && !excused && label) report.push('', `If this is right, a person (never an AI) adds the \`${label}\` label to the PR.`);
  report.push('');
}

try {
  const jobs = {
    red: sources.length && newTests.length ? () => vitest(tree('old-code-new-tests', base, head), newTests) : null,
    green: newTests.length ? () => vitest(tree('new-code', head), newTests) : null,
    old: oldTests.length ? () => vitest(tree('new-code-old-tests', head, base), oldTests) : null,
  };
  const [red, green, old] = await Promise.all(Object.values(jobs).map((job) => (job ? job() : [])));

  const wentRed = judgeRed(red, green);
  section(
    sources.length ? 'Red: a new test failed on the old code, as it should' : 'Red: not needed, because the code still does the same',
    'Red: the code changed, but no new test fails on the old code',
    sources.length && !wentRed.length ? [`No test fails without this change to: ${sources.join(', ')}`] : [],
    EXEMPT,
  );
  if (wentRed.length) report.push(`${wentRed.length} test(s) failed on the old code and pass now:`, ...wentRed.slice(0, 15).map((t) => `- ${t}`), '');

  section(
    newTests.length ? 'Green: all added and changed tests pass, none skipped' : 'Green: no test files were added or changed',
    'Green: some added or changed tests fail, are skipped or did not run',
    judgeGreen(green, newTests),
  );
  section(
    'Existing tests: none were changed or removed, and they still pass',
    'Existing tests: some were changed or removed, or fail on the new code',
    [
      ...weakened(texts('base', tests), texts('head', tests)),
      ...judgeGreen(old, oldTests).map((p) => `old version of the test, on the new code: ${p}`),
    ],
    APPROVED,
  );

  // Only the scripts that run checks; other npm scripts may come and go.
  const scripts = (side, f) =>
    JSON.stringify(Object.entries(JSON.parse(text(side, f) ?? '{}').scripts ?? {}).filter(([name]) => /test|lint|typecheck/.test(name)));
  section(
    'Guards: no guard files changed',
    'Guards: these files control how tests run and are judged, and they changed',
    [
      ...changed.filter(isGuard),
      ...changed.filter((f) => /^(backend|frontend)\/package\.json$/.test(f) && scripts('base', f) !== scripts('head', f)).map((f) => `${f}: test, lint or typecheck scripts`),
    ],
    APPROVED,
  );
} finally {
  cleanUp();
}

const output = `## TDD check: ${failed ? 'blocked' : 'passed'}\n\n${report.join('\n')}`;
console.log(output);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, output);
process.exitCode = failed ? 1 : 0;
