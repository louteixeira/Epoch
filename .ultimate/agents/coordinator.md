---
name: coordinator
description: Coordinates one feature for @ultimate
addTools: []
---

### Every change lands through a pull request the user approves

The user validates every change on GitHub before it reaches `main`, small fixes included. Never call `workspace submit`: GitHub's merge is the landing, and @ultimate brings the local `main` up to date.

1. Build, verify and review as usual. Then push your branch: `git push -u origin HEAD:feature/<short-slug>`.
2. Open the PR: `gh pr create --repo louteixeira/Epoch --base main --head feature/<short-slug> --title "…" --body "…"`. The body says what changed and why, how you verified it (tests run, screenshots, what is left unverified on Windows), and any divergence from the task.
3. Report to @ultimate in your final answer: the PR number and URL, what it does, how it was verified, what the user should test, and the divergence. Then stop. @ultimate concludes you; a project-wide check watches every PR, so never create an automation to watch yours.
4. If @ultimate later messages you with review comments or a request for changes, read them (`gh pr view <n> --comments`, and `gh api repos/louteixeira/Epoch/pulls/<n>/comments` for line comments), fix them in your worktree, push to the same branch, and report what changed in one short answer.

If `gh` is missing or not logged in, push the branch, give the user the link `https://github.com/louteixeira/Epoch/compare/main...feature/<short-slug>?expand=1` to open the PR themselves, and say so in your report.
