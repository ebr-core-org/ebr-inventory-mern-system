---
name: create-pr
description: Create a GitHub pull request from one branch into a base branch right away, with a generated title and a description written by the pr-description skill's rules. Use when the user asks to open or create a pull request.
argument-hint: <base> <branch>
disable-model-invocation: true
---

# Create a pull request

Open a pull request on GitHub that merges one branch into a base branch, with a title and a description
written by the `pr-description` skill's rules. Typing the command is the go-ahead: don't stop to ask for
approval. Create the pull request, then show the user what was created.

Arguments: `$ARGUMENTS`

## 1. Read the arguments

- First word: the **base** branch (where the changes go). If missing, use `staging`.
- Second word: the **branch to merge**. If missing, use the current branch (`git branch --show-current`).
- If the base and the branch are the same, say so and stop.

## 2. Check the tools

Run `gh --version` and `gh auth status`. On Windows, if `gh` is not found, try again with
`C:\Program Files\GitHub CLI` added to the PATH (in Git Bash: `export PATH="$PATH:/c/Program Files/GitHub CLI"`),
because a terminal opened before installing won't see it yet. If it still fails, tell the user:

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
5. If the branch is the current branch and `git status --short` shows changes, go on, but remember them:
   the final message must say that uncommitted changes are not part of the pull request.

## 4. Check for an open pull request

Run `gh pr list --head <branch> --base <base> --state open --json number,title,url`.
If one is open, don't create a second one. Give its link and ask whether to replace its title and
description (`gh pr edit <number> --title ... --body-file ...`); someone may have edited them by hand.
Stop until they answer.

## 5. Write the title and description

- **Description:** read `.claude/skills/pr-description/SKILL.md` now and follow its section 2 exactly
  (the format and the simple-English writing rules). Gather the changes with
  `git diff --stat origin/<base>...<ref>`, `git log --oneline origin/<base>..<ref>`, and
  `git diff origin/<base>...<ref> -- <file>` for any file whose change isn't clear.
- **Title:** under 70 characters, simple words, in this repo's commit style:
  `feat:` (new feature), `fix:` (bug fix), `docs:`, `test:`, `chore:` (tooling, setup).
  Example: `feat: let users hide columns in reports`.
  If the branch holds several unrelated changes, name the main one and keep it short.

Don't show the draft or ask for approval; go straight on.

## 6. Push the branch if needed

- If `origin/<branch>` doesn't exist, or the local branch has commits that `origin/<branch>` doesn't
  (`git log --oneline origin/<branch>..<branch>` is not empty), run `git push -u origin <branch>`.
- Never use `--force` or `--force-with-lease`.
- If the push is rejected (for example, GitHub has commits the local branch doesn't), stop and explain
  in simple words. Suggest `git pull` on that branch, then run `/create-pr` again.

## 7. Create the pull request

1. Write the description to a temporary file outside the repo. Use the description exactly as written in
   step 5. Don't add a "Generated with Claude Code" line, or any other footer, signature or attribution.
2. Run `gh pr create --base <base> --head <branch> --title "<title>" --body-file <file>`.
3. Delete the temporary file.

If `gh pr create` fails, show the error and explain it in simple words. Don't retry with different options
without asking.

## 8. Tell the user

Show:

```
Pull request: <link that gh printed>
Base:   <base>
Branch: <branch>
Title:  <title>
```

then the description in a single markdown block, so they can check it. Mention whether the branch was
pushed, and any uncommitted changes that were left out. They can change the title or description
on GitHub, or ask you to update it with `gh pr edit`.
