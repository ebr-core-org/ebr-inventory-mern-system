---
name: pr-description
description: Write a pull request description for the current branch that briefly explains each changed file. Use when the user asks for a PR description, PR summary or PR body.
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

Use this format:

```markdown
## Summary
1–3 sentences: what changed and why, in plain words.

## Changes

### Backend
- `backend/src/...`: what changed in this file and why, in one short sentence.

### Frontend
- `frontend/src/...` (new): ...

### Tests
- `backend/test/...`: what the new or changed tests cover.

### Docs
- ...

## How to test
1. Steps a reviewer can follow in the app.
2. Test commands that were run, e.g. `cd backend && npm test`, `cd frontend && npm test && npm run typecheck && npm run lint`.
```

Rules:
- One line per file. Say what changed in it, not just its name restated. Keep each line short.
- Mark new files with "(new)" and deleted ones with "(deleted)". Give renamed files as `old` → `new`.
- Leave out empty groups. Put files outside backend/frontend under the closest group, or "Other".
- Put lockfiles and generated files together on one line instead of listing them.
- Don't claim tests passed unless they were run in this session; otherwise list the commands to run.

## 3. Hand it over

Show the description to the user in a single markdown block so it can be copied.

Only create or update the PR when the user asks. Write the body to a temporary file, then use
`gh pr create --base <base> --body-file <file>` or `gh pr edit --body-file <file>`.
