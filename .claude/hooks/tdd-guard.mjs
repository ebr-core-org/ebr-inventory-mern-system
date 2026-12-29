// Claude Code runs this before every file edit and shell command (.claude/settings.json).
// It asks the developer before existing tests or the TDD guards change, and refuses to skip the
// push checks or add the approval labels. See docs/TESTING.md, "Strict TDD".
// Shell commands can be written in endless ways, so this catches the usual ones; the TDD check on
// the pull request catches the rest.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ask = (reason) => ({ decision: 'ask', reason });
const deny = (reason) => ({ decision: 'deny', reason });

const PROTECTED = String.raw`[^\s'";|&]*(?:\.test\.[jt]sx?|\btdd/|\.github/|\.githooks/|\.claude/(?:hooks|settings)|CLAUDE\.md|(?:backend|frontend)/test/|(?:vitest|vite|eslint|stryker)\.config\.)`;

function decideShell(command) {
  const git = (verb) => new RegExp(String.raw`\bgit\b[^\n;|&]*\b${verb}\b[^\n;|&]*`, 'g');
  // Quoted text (commit messages) isn't an option.
  const bare = command.replace(/(["'])(?:(?!\1)[\s\S])*\1/g, '""');
  const skips =
    [...bare.matchAll(git('(?:push|commit|merge)'))].some(([c]) => /\s--no-verify\b/.test(c)) ||
    [...bare.matchAll(git('commit'))].some(([c]) => /\s-[a-z]*n[a-z]*\b/.test(c.replace(/\s--[\w-]+/g, '')));
  if (skips) return deny('Never skip the git checks. Fix what fails, or ask the developer to run it themselves.');
  if (/core\.hooksPath/i.test(command) && !/core\.hooksPath\s+\.githooks\s*(?:$|[;&|\n])/.test(command)) return deny('Never turn off the git hooks.');
  if (/\bgh\b/.test(command) && /test-change-approved|tdd-exempt/.test(command) && /--add-label|--label\b|\s-l\s|labels/i.test(command)) {
    return deny('Only a person may add the approval labels. Explain what needs approval and let the developer add it on GitHub.');
  }
  if (/\bgh\s+pr\s+merge\b[^\n;|&]*--admin/.test(command)) return ask('This merges without the required checks.');
  if (/\bgh\s+api\b/.test(command) && /protection|rulesets/.test(command) && /\s(?:-X|--method|--input|-f|-F|--field|--raw-field)\b/.test(command)) {
    return ask('This changes the GitHub branch protection.');
  }
  const writes = [
    String.raw`\b(?:sed|perl)\s+(?:-\S+\s+)*-\w*i[^\n;|&]*${PROTECTED}`,
    String.raw`\b(?:rm|mv|cp|tee|truncate|ln|patch)\s[^\n;|&]*${PROTECTED}`,
    String.raw`\bgit\b[^\n;|&]*\b(?:checkout|restore|rm|mv)\b[^\n;|&]*${PROTECTED}`,
    String.raw`>>?\s*["']?${PROTECTED}`,
    String.raw`\b(?:python3?|node|ruby)\b[\s\S]*${PROTECTED}[\s\S]*(?:write|unlink|remove|rename)|\b(?:python3?|node|ruby)\b[\s\S]*(?:write|unlink|remove|rename)[\s\S]*${PROTECTED}`,
  ];
  if (writes.some((w) => new RegExp(w).test(command))) return ask('This command may change existing tests or the TDD guards.');
  return null;
}

async function decideEdit(tool, input, root) {
  const file = path.relative(root, path.resolve(root, input.file_path ?? input.notebook_path ?? ''));
  if (file.startsWith('..')) return null;
  const { isGuard, isTest, weakened } = await import('../../tdd/lib.mjs');
  if (isGuard(file) || /^\.claude\/settings/.test(file)) return ask(`${file} is one of the TDD guards.`);
  const full = path.join(root, file);
  if (!isTest(file) || !fs.existsSync(full)) return null;
  const before = fs.readFileSync(full, 'utf8');
  const after =
    tool === 'Write' ? input.content : input.replace_all ? before.replaceAll(input.old_string, () => input.new_string) : before.replace(input.old_string, () => input.new_string);
  const lost = weakened({ [file]: before }, { [file]: after });
  return lost.length ? ask(`This changes an existing test, instead of only adding tests:\n${lost.slice(0, 5).join('\n')}`) : null;
}

// { decision: 'ask' | 'deny', reason }, or null to leave it to the normal permissions.
export const decide = async (tool, input, root) => (tool === 'Bash' ? decideShell(input.command ?? '') : decideEdit(tool, input, root));

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let result;
  try {
    const { tool_name, tool_input } = JSON.parse(fs.readFileSync(0, 'utf8'));
    const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
    process.chdir(root); // tdd/lib.mjs finds TypeScript from the repo root
    result = await decide(tool_name, tool_input, root);
  } catch (err) {
    result = ask(`The TDD guard could not check this (does backend/ need npm install?): ${err.message}`);
  }
  if (result) {
    console.log(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: result.decision, permissionDecisionReason: `Strict TDD: ${result.reason}` },
    }));
  }
}
