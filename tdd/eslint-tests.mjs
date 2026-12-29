// Lint rules that refuse fake tests. Used by backend/eslint.config.mjs and frontend/eslint.config.js,
// which pass in their own copy of @vitest/eslint-plugin.

// it.fails documents a known bug (docs/TESTING.md), so it must say which: a comment just above it.
const failsNeedsReason = {
  meta: { type: 'problem', schema: [], messages: { reason: 'Explain the known bug in a comment just above it.fails.' } },
  create: (context) => ({
    'MemberExpression[object.name=/^(it|test)$/][property.name="fails"]'(node) {
      const statement = context.sourceCode.getAncestors(node).findLast((a) => a.type === 'ExpressionStatement');
      if (!context.sourceCode.getCommentsBefore(statement ?? node).length) context.report({ node, messageId: 'reason' });
    },
  }),
};

export default (vitest, files) => ({
  files,
  plugins: { vitest, tdd: { rules: { 'fails-needs-reason': failsNeedsReason } } },
  // No "eslint-disable" comments in tests.
  linterOptions: { noInlineConfig: true },
  rules: {
    'vitest/no-focused-tests': 'error',
    'vitest/no-disabled-tests': 'error',
    'vitest/expect-expect': 'error',
    // The second argument is the message shown when it fails.
    'vitest/valid-expect': ['error', { maxArgs: 2 }],
    'vitest/no-commented-out-tests': 'error',
    'vitest/no-identical-title': 'error',
    'tdd/fails-needs-reason': 'error',
    'no-restricted-syntax': [
      'error',
      { selector: 'CallExpression[callee.name="expect"] > Literal.arguments:first-child', message: 'expect() of a fixed value tests nothing.' },
      { selector: 'MemberExpression[object.name=/^(it|test|describe)$/][property.name=/^(skipIf|runIf|todo)$/]', message: 'Tests must always run.' },
    ],
  },
});
