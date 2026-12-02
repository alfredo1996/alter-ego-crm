---
name: release
description: Cut an Alter Ego release (version bump PR into main, squash merge, tag and notes). Run on purpose, because the merge and the tag publish.
disable-model-invocation: true
allowed-tools: Read, Edit, Bash(gh *), Bash(git *), Bash(pnpm *), Bash(node *)
---

# Release — Alter Ego

Every step that publishes (the merge into `main`, the tag) needs the owner's explicit go in this session, one go per step. $ARGUMENTS = the version, e.g. `0.13.0`. Act as `alfredo1996` (`gh auth switch --user alfredo1996`).

Nothing deploys from this repository: a release is the merge into `main` and the tag, and each deployment updates itself from there (`docs/DEPLOYMENT.md`). Actions runs again since 2026-11-02 (#433 was the first green run), so the gate is CI's checks on the release PR, at `pr`'s merge bar. If Actions cannot start (a check that fails in about 2 seconds with a billing annotation, as `pr` describes), the gate is the local one from `test`, plus each PR's own.

## State

- Base: `main`. There are no `release/*` branches.
- Last tag: !`git fetch -q origin; git describe --tags --abbrev=0 origin/main`

## 1. Ready?

- **Milestone:** the release's milestone has no open issue, and each PR in it merged on the owner's ok.
- **Gate:** the last PR merged into `main` passed its CI checks (`gh pr list --repo alfredo1996/alter-ego-crm --base main --state merged --limit 1 --json number,statusCheckRollup`). If Actions cannot start, the `test` gate passes on `origin/main`'s head instead (tsc, lint, unit, builds, and the emulator suite and E2E if the release touched them).
- **Rules:** did `firestore.rules`, `storage.rules` or `firestore.indexes.json` change since the last tag? `git fetch origin` first, then `git diff <last-tag>..origin/main --stat -- firestore.rules storage.rules firestore.indexes.json`. If yes, say so in the bump PR's upgrade notes: each deployment redeploys its own rules (`docs/DEPLOYMENT.md`).

## 2. Bump (one PR into `main`)

Cut `chore/release-X.Y.Z` from `origin/main`, set `version` in `package.json` to X.Y.Z, commit `chore(release): X.Y.Z`, and open a PR with `--base main` and the release's milestone (`pr` shows how). `.github/dependabot.yml` already targets `main`. There is no CHANGELOG file.

## 3. Merge the bump (owner's go)

1. The PR body follows `pr`'s shape: the issues and PRs it ships by number, grouped as Highlights / CRM / reliability / upgrade notes (MCP version, renamed output keys), then Merge danger and Tests.
2. Gate the head that actually merges: read `headRefOid` (`gh pr view <N> --json headRefOid`); CI's checks must have run on exactly that commit and passed, at `pr`'s merge bar. If Actions cannot start, run the `test` gate on that commit instead.
3. Merge only on the owner's ok, pinned to it, as `pr` says (the owner's own PR needs `--admin` for the missing approval): `gh pr merge <N> --squash --delete-branch --match-head-commit <headRefOid>`. Auto-merge is off in repo settings.
4. Read the squash sha with `gh pr view <N> --json mergeCommit`, then `git fetch origin` (`gh pr merge` does not update local refs).

## 4. Tag and notes (owner's go)

```bash
gh release create vX.Y.Z --repo alfredo1996/alter-ego-crm --target <squash sha> --title "vX.Y.Z" --notes-file notes.md
```

`notes.md` is the PR body minus Tests and Merge danger. Check the release page afterwards. There is no image tag.

## 5. After

1. Close the milestone: `gh api -X PATCH repos/alfredo1996/alter-ego-crm/milestones/<n> -f state=closed`; leftovers move to the next one first.
2. Update the memory `project_release_process.md` with the version, PR and squash sha.
