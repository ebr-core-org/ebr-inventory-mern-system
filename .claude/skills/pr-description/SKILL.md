---
name: pr-description
description: Write a pull request description for the current branch that briefly explains each changed file in simple English a beginner developer can follow. Use when the user asks for a PR description, PR summary or PR body.
disable-model-invocation: true
---

# Pull request description

Write a pull request description for the current branch, with a one-line explanation for every changed file.

Base branch: `$ARGUMENTS` if given, otherwise `staging` (feature branches in this repo start from staging).

## 1. Gather the changes

1. `git fetch origin <base>` so the comparison is against the latest base. Compare against `origin/<base>`.
2. `git log --oneline origin/<base>..HEAD`: the commits on this branch.
3. `git diff --stat origin/<base>...HEAD`: the changed files.
4. `git status --short`: uncommitted and untracked files. Include them, but say they are not committed yet.
5. For any file whose change isn't clear from its name and the commit messages, read its diff:
   `git diff origin/<base>...HEAD -- <file>` (or `git diff -- <file>` if uncommitted).

If the branch has no changes against the base, say so and stop.

## 2. Write the description

Write for a beginner developer who is new to this project. They should understand the PR after one read,
without opening the code.

Use this format:

```markdown
## What this PR does
1–3 short sentences in simple words: what changed, and why we needed it.

## What users will notice
- What looks or works differently in the app. Write "Nothing, this only changes code behind the scenes." if so.

## Files changed

### Backend (server)
- `backend/src/...`: what changed in this file, and why, in one short sentence.

### Frontend (what users see)
- `frontend/src/...` (new): ...

### Tests
- `backend/test/...`: what the tests check.

### Docs
- ...

## How to test it
1. Steps anyone can follow in the app, one action per step.
2. Commands to run, e.g. `cd backend && npm test`, `cd frontend && npm test && npm run typecheck && npm run lint`.
```

Writing rules:
- Use simple, everyday English. Short sentences (about 20 words or fewer). One idea per sentence.
- Use common words: "shows" not "renders", "saves" not "persists", "checks" not "validates",
  "list" not "array", "settings in the link" not "query parameters".
- If a technical word is needed, explain it the first time in a few words,
  e.g. "`?hide=` (a setting in the page link)".
- Describe what the code does for the user or the app, not how it is written.
  Good: "Lets users hide columns in the report." Not: "Refactors table rendering to map over a column config."
- Use active voice: "This file adds…", "The page now shows…".
- No jargon, abbreviations or slang a beginner might not know. Spell out short forms the first time.
- Don't add file sizes, line counts or commit hashes.

File rules:
- One line per file. Say what changed in it, not just its name restated.
- Mark new files with "(new)" and deleted ones with "(deleted)". Give renamed files as `old` → `new`.
- Leave out empty groups. Put files outside backend/frontend under the closest group, or "Other".
- Put lockfiles and generated files together on one line instead of listing them.
- Don't claim tests passed unless they were run in this session; otherwise list the commands to run.

Before handing it over, reread it as a beginner would. Replace any word or sentence that would make them stop and think.

## 3. Hand it over

Show the description to the user in a single markdown block so it can be copied.

Only create or update the PR when the user asks. Write the body to a temporary file, then use
`gh pr create --base <base> --body-file <file>` or `gh pr edit --body-file <file>`.
