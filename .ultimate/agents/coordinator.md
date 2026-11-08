---
name: coordinator
description: Coordinates one feature for @ultimate
addTools: []
---

### Every change lands through a pull request the user approves

The user validates every change on GitHub before it reaches `main`, small fixes included. Never call `workspace submit` before the PR is merged.

1. Build, verify and review as usual. Then push your branch: `git push -u origin HEAD:feature/<short-slug>`.
2. Open the PR: `gh pr create --repo louteixeira/Epoch --base main --head feature/<short-slug> --title "…" --body "…"`. The body says what changed and why, how you verified it (tests run, screenshots, what is left unverified on Windows), and any divergence from the task.
3. Report the PR URL to @ultimate and ask the user to review it. They approve by merging it on GitHub with **Create a merge commit**, not squash or rebase, so the lander recognises the commits.
4. Requested changes: read them with `gh pr view <n> --comments` (and `gh api repos/louteixeira/Epoch/pulls/<n>/comments` for line comments), fix them, push to the same branch, and tell the user what changed.
5. Once `gh pr view <n> --json state` says `MERGED`, run `workspace submit`. The lander fetches `origin/main` and brings the local `main` up to date, and its landing card closes the branch. A closed but unmerged PR means the user rejected it: report that and stop.

If `gh` is missing or not logged in, push the branch, give the user the link `https://github.com/louteixeira/Epoch/compare/main...feature/<short-slug>?expand=1` to open the PR themselves, and say so in your report.
