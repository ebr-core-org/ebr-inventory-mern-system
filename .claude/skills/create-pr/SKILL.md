---
name: create-pr
description: Create a GitHub pull request from one branch into a base branch, with a generated title and a description in simple English a beginner developer can follow. Use when the user asks to open or create a pull request.
argument-hint: <base> <branch>
disable-model-invocation: true
---

# Create a pull request

Open a pull request on GitHub that merges one branch into a base branch, with a title and description
written for you. The user sees both and says OK before anything is created.

Arguments: `$ARGUMENTS`

## 1. Read the arguments

- First word: the **base** branch (where the changes go). If missing, use `staging`.
- Second word: the **branch to merge**. If missing, use the current branch (`git branch --show-current`).
- If the base and the branch are the same, say so and stop.

## 2. Check the tools

Run `gh --version` and `gh auth status`. If either fails, tell the user:

> The GitHub CLI (`gh`) is needed to create pull requests. Install it and log in:
> 1. `winget install GitHub.cli`
> 2. Open a new terminal, then run `gh auth login`

Then stop.

## 3. Check the branches

1. `git fetch origin`
2. The base must exist on GitHub: `git rev-parse --verify origin/<base>`. If not, say so and stop.
3. The branch must exist locally (`git rev-parse --verify <branch>`) or on GitHub (`origin/<branch>`).
   If neither, say so and stop. Below, `<ref>` is the local branch if it exists, else `origin/<branch>`.
4. `git log --oneline origin/<base>..<ref>`. If there are no commits, say the branch has nothing new
   to merge into `<base>`, and stop.
5. If the branch is the current branch and `git status --short` shows changes, warn that uncommitted
   changes are not part of the pull request. Ask the user to commit them first if they should be included.

## 4. Check for an open pull request

Run `gh pr list --head <branch> --base <base> --state open --json number,title,url`.
If one is open, give its link and ask whether to update its title and description
(`gh pr edit <number> --title ... --body-file ...`) instead of creating a new one. Stop until they answer.

## 5. Write the title and description

- **Description:** follow section 2 of `.claude/skills/pr-description/SKILL.md` exactly (the format and
  the simple-English writing rules). Read that file now. Gather the changes with
  `git diff --stat origin/<base>...<ref>`, `git log --oneline origin/<base>..<ref>`, and
  `git diff origin/<base>...<ref> -- <file>` for any file whose change isn't clear.
- **Title:** under 70 characters, simple words, in this repo's commit style:
  `feat:` (new feature), `fix:` (bug fix), `docs:`, `test:`, `chore:` (tooling, setup).
  Example: `feat: let users hide columns in reports`.
  If the branch holds several unrelated changes, name the main one and keep it short.

## 6. Show it and wait

Show the user:

```
Base:   <base>
Branch: <branch>
Title:  <title>
```

and the description in a single markdown block. Then ask: **"Create this pull request?"**

Stop here and wait. Only continue when the user clearly says yes. If they ask for changes,
apply them and show everything again.

## 7. Push the branch if needed

- If `origin/<branch>` doesn't exist, or the local branch has commits that `origin/<branch>` doesn't
  (`git log --oneline origin/<branch>..<branch>` is not empty), run `git push -u origin <branch>`.
- Never use `--force` or `--force-with-lease`.
- If the push is rejected (for example, GitHub has commits the local branch doesn't), stop and explain
  in simple words. Suggest `git pull` on that branch, then run `/create-pr` again.

## 8. Create the pull request

1. Write the description to a temporary file outside the repo.
2. Run `gh pr create --base <base> --head <branch> --title "<title>" --body-file <file>`.
3. Delete the temporary file.
4. Give the user the pull request link that `gh` prints.

If `gh pr create` fails, show the error and explain it in simple words. Don't retry with different options
without asking.
