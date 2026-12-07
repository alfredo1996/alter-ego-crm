---
name: code
description: Implement features, fix bugs and refactor in Alter Ego. An issue or a planned PR goes through the implementer, adversarial-reviewer and test-runner agents; a small change with no issue is done directly, test-first, in a worktree.
allowed-tools: Read, Write, Edit, MultiEdit, Agent, SendMessage, Bash(pnpm *), Bash(git *), Bash(gh *), Bash(cat *), Bash(ls *), Bash(find *), Bash(grep *), Bash(head *), Bash(tail *), Bash(mkdir *)
---

# Code — Alter Ego

## State

- Branch: !`git branch --show-current`
- Status: !`git status --short`
- Base: `main`.

## Before coding

1. **Issue:** read it with `gh issue view <N> --repo alfredo1996/alter-ego-crm --json title,body,labels,comments`. Owner decisions live in the comments, each opening `**Decision (owner, YYYY-MM-DD, where):**`. See `github-workflow` for the read forms that work here; act as `alfredo1996` (`gh auth switch --user alfredo1996`).
2. **Drill (minimal):** does it need to exist; is the helper, type or pattern already in the codebase; root cause or symptom (grep every caller and fix once, where they all route). Offer extras in one line instead of building them.
3. **Existing PR:** read its conversation with `gh pr view <N> --repo alfredo1996/alter-ego-crm --json comments,reviews`, plus its inline comments with `gh api repos/alfredo1996/alter-ego-crm/pulls/<N>/comments`.
4. **The split:** before touching `apps/web/src/lib`, `apps/web/src/types` or the MCP layer, read "The Module Registry" in CLAUDE.md. The registry tests and `firestore-rules-build` enforce it, and `firestore.rules` is generated from `firestore/*.rules` by `pnpm rules:build`.
5. **A planned PR** (a redesign step, say) means the owner approved its design and said go. Build what the plan section and its boards show; a decision the plan did not take goes to the owner as a question, not into the diff.

## Who implements

- **An issue or a planned PR:** delegate it, in sequence, never in parallel. Several PRs at once means several agents: confirm the budget with the owner first.

  **Calling the agents.** Every step is an `Agent` call by `subagent_type` (`implementer`, `adversarial-reviewer`, `test-runner`), so the model, effort and tools come from `.claude/agents/*.md`. An issue never becomes an inline `Workflow` script, and never a generic agent told to "read implementer.md". The `Workflow` tool is only for the owner asking for several issues at once, and then every `agent()` passes `agentType`.
  1. `implementer` works in its own worktree (`isolation: "worktree"`) and commits without pushing. Its prompt gives the issue number or the plan section, the base branch, a free test port (3400 or above) and any notes.
  2. `adversarial-reviewer` (Opus, read-only) reviews the commit.
  3. **Fixer:** every finding, minors included, goes to a FRESH `implementer`, spawned without isolation. Its prompt gives the issue number or plan section, the base branch, a free test port (3400 or above), the worktree path, the branch, every finding and the diff (`git -C <worktree> diff origin/<base>...HEAD`). It fixes each finding test-first, or dismisses it with evidence. Do not resume the first implementer through `SendMessage`, unless a finding needs its reasoning. Before asking for the merge, read the fixed and dismissed lists: a dismissed finding is a decision, and some are the owner's.
  4. `test-runner` (Haiku) runs the whole local gate on the final head: tsc, lint, the unit tests, the builds, the emulator suite and E2E where the change touches them. Brief it: which suites this diff does not need (they count as a pass without running), and that its own emulator container on 18080/19099/19299 (Firestore, Auth, Storage: all three hosts set, per the Emulator suite recipe in `test`, from an image built after Storage was added) needs no approval.
  5. `pr` opens the PR. It never merges without the owner's ok.

  Visual evidence comes from `pnpm shots` before and after (see `test`), not throwaway Playwright specs. `settings.json` sets `CLAUDE_CODE_SUBAGENT_MODEL=sonnet`; the reviewer and the runner pin their own models in their definitions.

- **A small change with no issue:** do it yourself in a worktree, never on the main checkout, because other sessions work there:

  ```bash
  BASE=main
  git fetch -q origin "$BASE"
  git worktree add .claude/worktrees/<name> -b <type>/<slug> "origin/$BASE"
  ```

  A fresh worktree needs `pnpm install --frozen-lockfile`. Never symlink `node_modules`.

## TDD (mandatory)

1. **Red:** write a failing test for the behaviour, run it, and see it fail for the right reason.
2. **Green:** write the minimum code that passes.
3. **Refactor:** tidy up with the tests still green.

A test that still passes with the change reverted doesn't count; ask of every assertion what wrong implementation would still pass it. UI changes include the affected E2E spec.

## Standards

- Backend adapter pattern: all data access through `getBackend()` from `@/lib/backend`; never import Firebase in feature code. Server-only adapters (`mcp_audit`, `capacity`) go through `getServerDb()`.
- AI is optional: never gate functionality behind it.
- The app never computes taxes (cash flow only).
- The plugins (`NEXT_PUBLIC_PLUGINS`): a plugin left out leaves the rest building and running.
- The app speaks Italian and English: every UI string is a key in `apps/web/src/messages/en.json` and `it.json`, never a literal (a plugin package keeps its own catalogs under `packages/modules/<id>/src/messages/`, merged in `apps/web/src/messages/index.ts`); a page not yet translated (#92 to #96) keeps its literals, and a change there is not asked to move them; sentence case for buttons, dialog titles and headings in Italian (first word only: "Nuova attività", "Elimina cliente", "Accedi con Google"); Title Case in English ("New Task", "Delete Client"); sentence case for body text, hints, toasts and errors in both. The MCP layer stays English.
- TypeScript strict. Any `any` gets a comment explaining why, because lint runs with `--max-warnings 0`.
- kebab-case file names, named exports (pages excepted), `@/*` imports, zod at every external boundary, `cn()` for conditional classes, forwardRef and displayName on UI components.
- Money is `eur` (en-IE or it-IT, by the app's language), formatted through `@alter-ego/kernel/currency`, never a hardcoded `Intl.NumberFormat`. The MCP layer formats in English: `lib/mcp/tools/english.ts`.

## After coding

Run what you touched (see `test`): the specific test files, `pnpm typecheck`, `pnpm exec eslint --max-warnings 0 <files>`, and the affected E2E spec. Work done directly, with no issue, also runs the whole gate from `test` before `pr`.

## Base branch

The base is `main`. Branch from `origin/main`, never commit on it. Every PR, the collaborator's and the owner's, goes into `main`; there are no `release/*` branches. A release is a bump PR into `main`, then the tag (`release`).

$ARGUMENTS = an issue number, a planned PR, or a task description.
