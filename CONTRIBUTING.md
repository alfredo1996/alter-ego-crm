# Contributing

Short guide for a collaborator with write access. Code conventions live in the
[docs](content/docs/en/contributing/conventions.mdx) and testing in
[Testing](content/docs/en/contributing/testing.mdx); this page does not copy them.

## Access

The owner invites you to the repository. Commit with your own identity. In a public
repository, the GitHub noreply address (`<id>+<user>@users.noreply.github.com`) keeps your
real email out of history: `git config user.email` it before your first commit.

## Local setup

```bash
nvm use                       # Node 24, from .nvmrc
corepack enable               # pnpm, pinned by packageManager
pnpm install --frozen-lockfile
pnpm dev                      # mock backend, no services needed
```

For data that persists, run the emulator and the app against it
([docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)):

```bash
pnpm local:start              # Firestore + Auth emulator (Docker)
pnpm dev:emulator             # the app on http://localhost:3003
pnpm local:stop               # stops it and exports the data
```

The emulator test suite (`pnpm test:firebase`) clears the emulators it connects to, and refuses one that already
holds data. Run it on its own container and alternate ports (`pnpm test:firebase:alt` uses
18080, 19099 and 19299), as `.claude/skills/test/SKILL.md` describes.

Before a PR: `pnpm lint`, `pnpm typecheck`, `pnpm test --run`.

## Pull requests

1. Branch from `main`: `feat/`, `fix/`, `refactor/`, `docs/`, `chore/` prefixes.
2. Commit as [Conventional Commits](https://www.conventionalcommits.org): `type(scope): what now happens`.
3. Open the PR into `main`. There are no `release/*` branches. Put `Closes #<issue>` in the body; the PR title follows the commit convention and carries no number.
4. `main` is protected by two rulesets:
   - PRs only. No direct push, force-push or deletion, for anyone, the owner included. Squash merge only. `Vitest Unit Tests` and `Playwright E2E` must pass.
   - A PR needs one approving review, dismissed when you push again: the owner's, since a PR's author cannot approve their own. The owner merges it. The owner's own PRs merge on passing checks alone.
5. `Firebase Adapter Contract Tests` and the docs build (`Build static site`) run only when the paths in `.github/workflows/firebase-emulator.yml` and `docs.yml` change. They are not required checks, but if one runs it must pass.
6. The owner squash-merges. A release is a bump PR into `main`, then a tag; no app deploys from this repository, and the docs site publishes to GitHub Pages from `main`.

## Labels

Use `bug`, `enhancement` or `documentation` on an issue. Dependabot adds `dependencies`, `github_actions` and `javascript` itself; leave the other labels alone.

## Claude Code

The house skills in `.claude/skills` assume the flow above:

- `code`: implement an issue test-first in a worktree.
- `pr`: open a PR into `main`, and the merge bar.
- `test`: the gate for what changed (unit, emulator, E2E, screenshots).
- `review`: review a diff against the repository's rules.

## No secrets, no personal data

Nothing in a diff, commit message, issue or PR body: no keys, tokens, `.env` files, personal
email addresses, real customer data, or the details of your own deployment.
