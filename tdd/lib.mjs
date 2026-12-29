// The rules of the TDD check (tdd/check.mjs), without git or vitest. Tested by lib.test.mjs.
import { createRequire } from 'node:module';
import path from 'node:path';

// Run from the repo root: TypeScript comes from the backend's packages.
const ts = createRequire(path.resolve('backend/package.json'))('typescript');

export const isTest = (file) => /^(backend\/test|frontend\/src)\/.*\.test\.[jt]sx?$/.test(file);

// What tests run on: helpers, setup and the test runner's settings.
export const isSupport = (file) =>
  !isTest(file) && /^((backend|frontend)\/test\/|(backend|frontend)\/(vitest|vite)(\.mutation)?\.config\.)/.test(file);

// Files that decide whether tests are honest. Changing one needs a person's approval.
export const isGuard = (file) =>
  isSupport(file) ||
  /^(tdd\/|\.github\/|\.githooks\/|\.claude\/(settings\.json$|hooks\/)|CLAUDE\.md$|(backend|frontend)\/(eslint|stryker)\.config\.)/.test(file);

export const isSource = (file) =>
  !isTest(file) && /^(backend\/(src|scripts)\/.*|backend\/server|frontend\/src\/.*)\.[jt]sx?$/.test(file);

// False when only comments, types or formatting differ: the JavaScript that runs is the same.
export function behaviourChanged(file, before, after) {
  const js = (text) => {
    if (text === undefined) return '';
    const { outputText } = ts.transpileModule(text, {
      fileName: file,
      compilerOptions: { removeComments: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve },
    });
    return tokens(parse(file, outputText.replace(/^export \{\s*\};?$/m, '')));
  };
  return js(before) !== js(after);
}

const parse = (file, text) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

// A node's code without comments, layout or trailing commas, so formatting never counts as a change.
function tokens(node) {
  const source = node.getSourceFile();
  const out = [];
  const walk = (n) => {
    if (n.kind >= ts.SyntaxKind.FirstJSDocNode && n.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = n.getChildren(source);
    if (children.length) return children.forEach(walk);
    const text = n.getText(source).replace(/\s+/g, n.kind === ts.SyntaxKind.JsxText ? ' ' : '$&').trim();
    if (!text) return;
    if (/^[)\]}]$/.test(text) && out.at(-1) === ',') out.pop();
    out.push(text);
  };
  walk(node);
  return out.join(' ');
}

// "it" for it(...), it.skip(...), it.each(...)(...)
function rootName(expression) {
  let e = expression;
  while (!ts.isIdentifier(e)) {
    if (ts.isCallExpression(e) || ts.isPropertyAccessExpression(e)) e = e.expression;
    else if (ts.isTaggedTemplateExpression(e)) e = e.tag;
    else return '';
  }
  return e.text;
}

const isMock = (code) => /^vi \. (mock|doMock) \(/.test(code);

// The pieces of a test file that must survive a change: every test, hook, helper and list, and the
// files it imports. Only looks inside describe(), so a test is one piece, whole.
function pieces(file, text) {
  const found = [];
  const add = (kind, code) => found.push({ file, kind, code });
  const specifier = (name) => {
    if (name.startsWith('.')) add('import', path.posix.join(path.posix.dirname(file), name).replace(/\.[jt]sx?$/, ''));
  };
  const visit = (statement) => {
    if (ts.isImportDeclaration(statement)) return specifier(statement.moduleSpecifier.text);
    const code = tokens(statement);
    if (!code || code === ';') return;
    const required = /^const .* = require \( ['"]([^'"]+)['"] \)/.exec(code);
    if (required) return specifier(required[1]);
    const call = ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) ? statement.expression : null;
    if (call && ['describe', 'suite'].includes(rootName(call.expression))) {
      const how = tokens(call.expression);
      if (how !== 'describe') add('group', how);
      const body = call.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a))?.body;
      if (body && ts.isBlock(body)) return body.statements.forEach(visit);
    }
    const kind = call && ['it', 'test'].includes(rootName(call.expression)) ? 'test' : isMock(code) ? 'mock' : 'setup';
    // A missing semicolon isn't a change.
    add(kind, code.replace(/ ;$/, ''));
  };
  parse(file, text).statements.forEach(visit);
  return found;
}

const short = (code) => (code.length > 110 ? `${code.slice(0, 110)}…` : code);

// What existing tests lost between two versions. before/after: { path: text } of the changed test
// files. Moving a test between changed files is fine; editing or removing one is not.
export function weakened(before, after) {
  const old = Object.entries(before).flatMap(([file, text]) => pieces(file, text));
  const now = Object.entries(after).flatMap(([file, text]) => pieces(file, text));
  const key = (piece) => `${piece.kind}|${piece.code}`;
  const take = (from, list) => {
    const left = new Map();
    for (const piece of from) left.set(key(piece), (left.get(key(piece)) ?? 0) + 1);
    return list.filter((piece) => {
      const count = left.get(key(piece)) ?? 0;
      left.set(key(piece), count - 1);
      return count <= 0;
    });
  };
  const lost = take(now, old).map((p) => `${p.file}: ${p.kind} changed or removed: ${short(p.code)}`);
  const mocks = take(old, now)
    .filter((p) => p.kind === 'mock' && p.file in before)
    .map((p) => `${p.file}: new mock in an existing test file: ${short(p.code)}`);
  return [...lost, ...mocks];
}

// Tests that failed (or couldn't load) on the old code and pass on the new code.
// Results: [{ file, status, tests: [{ name, status }] }].
export function judgeRed(onOldCode, onNewCode) {
  const passing = new Map(onNewCode.map((r) => [r.file, r.tests.filter((t) => t.status === 'passed').map((t) => t.name)]));
  return onOldCode.flatMap((r) => {
    const names = passing.get(r.file) ?? [];
    const failed = r.tests.filter((t) => t.status === 'failed').map((t) => t.name);
    const loadError = r.status === 'failed' && r.tests.length === 0;
    return names.filter((name) => loadError || failed.includes(name)).map((name) => `${r.file} > ${name}`);
  });
}

// Problems with tests on the new code: each expected file must run, and every test must pass.
export function judgeGreen(results, files) {
  return files.flatMap((file) => {
    const r = results.find((x) => x.file === file);
    if (!r || r.tests.length === 0) return [`${file}: did not run (it may not load, or has no tests)`];
    const bad = r.tests.filter((t) => t.status !== 'passed').map((t) => `${file} > ${t.name}: ${t.status}`);
    return bad.length || r.status !== 'failed' ? bad : [`${file}: failed outside a test`];
  });
}
