// Run from the repo root: node --test .claude/hooks/tdd-guard.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { decide } from './tdd-guard.mjs';

const root = process.cwd();
const LEDGER = 'backend/test/unit/services/ledger.test.ts';
const answer = async (tool, input) => (await decide(tool, input, root))?.decision ?? 'allow';
const edit = (file, old_string, new_string) => answer('Edit', { file_path: path.join(root, file), old_string, new_string });
const bash = (command) => answer('Bash', { command });

describe('editing files', () => {
  it('allows app code, docs and new test files', async () => {
    assert.equal(await edit('backend/src/services/balance.service.ts', 'a', 'b'), 'allow');
    assert.equal(await answer('Write', { file_path: path.join(root, 'backend/test/unit/new.test.ts'), content: "it('a', () => {})" }), 'allow');
    assert.equal(await answer('Write', { file_path: '/tmp/notes.md', content: 'x' }), 'allow');
  });
  it('allows adding a test to an existing file', async () => {
    assert.equal(await edit(LEDGER, "  it('can go negative'", "  it('new', () => { expect(walkLedger([]).balance).toBe(0); });\n  it('can go negative'"), 'allow');
  });
  it('asks before changing or removing an existing test', async () => {
    assert.equal(await edit(LEDGER, 'expect(result.balance).toBe(9);', ''), 'ask');
    assert.equal(await edit(LEDGER, "it('can go negative'", "it.skip('can go negative'"), 'ask');
    assert.equal(await answer('Write', { file_path: path.join(root, LEDGER), content: '' }), 'ask');
    assert.equal(await answer('Edit', { file_path: path.join(root, LEDGER), old_string: 'toBe', new_string: 'not.toBe', replace_all: true }), 'ask');
  });
  it('asks before changing the guards', async () => {
    for (const f of ['tdd/check.mjs', '.github/workflows/tdd.yml', 'backend/test/helpers/db.ts', '.claude/settings.json', '.claude/settings.local.json',
      '.claude/hooks/tdd-guard.mjs', 'CLAUDE.md', 'backend/vitest.config.mjs']) assert.equal(await edit(f, 'a', 'b'), 'ask', f);
  });
});

describe('shell commands', () => {
  it('allows everyday commands', async () => {
    for (const c of ['npm test', `cd backend && npx vitest run ${LEDGER} > /tmp/out.log 2>&1`, `cat ${LEDGER}`, 'git push -u origin feature/x',
      'git push -n origin x', 'git commit -m "docs: explain --verify"', 'git add -A && git commit -m "test: a"', 'gh pr create --base staging --title "docs: explain tdd-exempt"',
      'git config core.hooksPath .githooks', 'gh api repos/o/r/branches/staging/protection', `git diff ${LEDGER}`, 'gh pr checks 1']) assert.equal(await bash(c), 'allow', c);
  });
  it('refuses to skip the push checks or approve itself', async () => {
    for (const c of ['git push --no-verify', 'cd x && git push origin a --no-verify', 'git commit --no-verify -m a', 'git commit -nm a', 'git -c core.hooksPath=/dev/null push',
      'git config core.hooksPath /dev/null', 'git config --unset core.hooksPath', 'gh pr edit 5 --add-label test-change-approved', 'gh pr create --label tdd-exempt',
      'gh api repos/o/r/issues/5/labels -f "labels[]=tdd-exempt"']) assert.equal(await bash(c), 'deny', c);
  });
  it('asks before changing tests, guards or GitHub protection from the shell', async () => {
    for (const c of [`sed -i s/9/8/ ${LEDGER}`, `rm ${LEDGER}`, `echo "" > ${LEDGER}`, `git checkout main -- ${LEDGER}`, `cat x | tee ${LEDGER}`, 'rm -rf tdd/', 'mv tdd/check.mjs /tmp',
      `python3 - <<'E'\nopen('${LEDGER}','w').write('')\nE`, 'gh api -X DELETE repos/o/r/branches/staging/protection', 'gh api repos/o/r/rulesets --input x.json',
      'gh pr merge 5 --admin']) assert.equal(await bash(c), 'ask', c);
  });
});

it('answers in the format Claude Code reads', () => {
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push --no-verify' }, cwd: root });
  const out = JSON.parse(execFileSync('node', ['.claude/hooks/tdd-guard.mjs'], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } }));
  assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.ok(out.hookSpecificOutput.permissionDecisionReason);
});
it('is turned on in the shared settings', () => {
  const { hooks } = JSON.parse(fs.readFileSync('.claude/settings.json', 'utf8'));
  assert.match(JSON.stringify(hooks.PreToolUse), /tdd-guard\.mjs/);
});
