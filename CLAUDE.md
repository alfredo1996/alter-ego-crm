# Alter Ego CRM — Project Conventions

## One product

This repo ships the company app of an Italian SRL: pipeline, contracts, time and
the plan, invoices and their files, the cash book, month-end close, solutions and
rent, plus Personal Finance as an opt-in plugin (`finance`, off unless listed in
`NEXT_PUBLIC_PLUGINS`). It was cut from the larger Alter Ego repository; there is
no build mode.

Some tests guard the structure, and working around one of them defeats the point:

| Test                                                       | Enforces                                                                                                                                                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web/src/lib/__tests__/firestore-rules-build.test.ts` | `firestore.rules` matches its sources                                                                                                                    |
| `apps/web/src/lib/mcp/__tests__/adapter-boundary.test.ts`  | The MCP layer never imports Firebase directly                                                                                                            |
| `apps/web/src/modules/__tests__/registry.test.ts`          | Every MCP tool belongs to one module; a plugin can be left out; a plugin is wired end to end (one nav group, its pages, tools, rules and indexes)        |
| `apps/web/src/modules/__tests__/plugin-boundary.test.ts`   | No new import from one plugin into another; a listed one that is gone must leave `known-edges.ts`; no file outside the host imports `@alter-ego/finance` |
| `packages/kernel/src/__tests__/boundary.test.ts`           | The kernel imports nothing app-side                                                                                                                      |
| `packages/ui/src/__tests__/boundary.test.ts`               | The UI kit imports only the kernel and its own dependencies                                                                                              |
| `packages/modules/finance/src/__tests__/boundary.test.ts`  | Finance imports only the kernel, the UI kit and its own dependencies                                                                                     |
| `packages/modules/rent/src/__tests__/boundary.test.ts`     | A module package imports only the kernel, the UI kit and its own dependencies                                                                            |

**`firestore.rules` is generated.** Edit `firestore/base.rules` (the shared part:
users, API keys, OAuth, `mcp_audit`), `firestore/crm.rules` or a module's
`src/<name>.rules`, and run `pnpm rules:build`. Editing the output directly loses
the change on the next build.

**The owner uid is a placeholder in the committed code** (`OWNER_UID_NOT_SET`, refused
outright, so a copy nobody set up admits nobody). `pnpm setup:owner <uid>` is the only
thing that writes it: into `apps/web/src/lib/owner-uid.ts`, `firestore/base.rules` and
`storage.rules`, then it rebuilds `firestore.rules`. Never commit a real uid to this repository (a fork commits its own to the branch it deploys); tests use a
made-up one (`setup-owner.test.ts` checks the three agree).

**The test gate is one run**: `pnpm test --run`.

## Core Principle

**AI is optional.** The app must be fully functional without any AI features. The app ships no AI layer of its own; the MCP connector lets an assistant read and write the same data, and nothing is gated behind it.

The app never computes taxes: it keeps the cash flow, and the tax return stays with the accountant.

## Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack)
- **Language**: TypeScript (strict mode)
- **Styling**: Tailwind CSS v4, shadcn/ui components
- **State**: Zustand (client settings), TanStack Query (server state)
- **Forms**: React Hook Form + Zod validation
- **Backend**: Adapter pattern — swap Firebase/Mock without touching feature code
- **Testing**: Vitest (unit/integration), Playwright (E2E)
- **Package Manager**: pnpm

## Architecture

The repo is a pnpm workspace. **Every path in this file and in `.claude/` is written from the repo
root** (`apps/web/src/...`, `packages/ui/src/...`). Run the familiar commands from the
repo root: they forward to `apps/web`, which is where tests, the Playwright config and
`.env.local` live.

```
apps/web/                 # the Next.js app (@alter-ego/web); its own .env.local lives here
├── src/
│   ├── app/
│   │   ├── (auth)/       # Sign-in (unauthenticated)
│   │   ├── (app)/        # pipeline, clients, tasks, plan, deadlines, costs, invoices, cash book…
│   │   ├── api/          # MCP server, OAuth endpoints, API keys
│   │   └── [lang]/docs/  # Fumadocs
│   ├── components/       # crm, plan, deadlines, company-expenses, cash-book, month-end, rent…
│   ├── hooks/            # React hooks (use-clients, use-invoices, etc.)
│   ├── lib/
│   │   ├── backend/      # Adapter (types, mock, firebase, firebase-admin, server-db)
│   │   ├── mcp/          # MCP tools: crm-*, rent, context.ts, helpers.ts
│   │   ├── oauth/        # OAuth 2.1 server for the remote MCP endpoint
│   │   └── italian-tax.ts, projection.ts, engagement-burndown.ts   # the engine
│   ├── modules/          # the module registry (manifests are data)
│   ├── stores/           # Zustand stores
│   └── types/            # index.ts + crm.ts, schemas.ts
├── apphosting.yaml       # App Hosting reads this from the backend's root directory
│                         #   (set to apps/web in the console); demo values, see docs/DEPLOYMENT.md
└── e2e/, scripts/, vitest*.ts, playwright*.ts
packages/
├── kernel/               # @alter-ego/kernel: money (currency), dates, the module contract.
│                         # Imports nothing app-side
├── modules/finance/      # @alter-ego/finance, Personal Finance, wired as the `finance` plugin; only the host imports it
├── modules/rent/         # @alter-ego/rent, the first module package: types, zod, pure lease logic, its
│                         # adapter slice (mock + Firebase), its rules fragment, hooks, the page and dialogs.
│                         # The app only composes it. See "The Module Registry" below
└── ui/                   # @alter-ego/ui: ui/ (shadcn primitives; keep their APIs: add a
                          # variant, never rename one), page/ (the page kit: every page's h1
                          # is a PageHeader), FiltersSheet, use-toast, cn(), tokens.css.
                          # Imports only the kernel and its own dependencies
firestore/, firestore.rules, storage.rules, firebase.json, docker/   # stay at the root
skills/                   # Claude Code skills shipped with the repo (file-work)
```

Import the packages as `@alter-ego/ui/ui/button`, `@alter-ego/ui/page/page-header`,
`@alter-ego/ui/utils` (`cn`), `@alter-ego/kernel/currency`, `@alter-ego/kernel/dates`.
Each package has a boundary test (`packages/*/src/__tests__/boundary.test.ts`) that
fails on a forbidden import. Type-check everything with `pnpm typecheck`.

## The Module Registry

**One tool list, one import ratchet.** `apps/web/src/lib/mcp/plugins.ts` lists each plugin's register functions;
the MCP route, `scripts/mcp-stdio.ts` and the tests read it, so a new tool module is added there and nowhere
else (the tool names are in the manifests, and `registry.test.ts` fails when the two disagree). No plugin gains a
new import of another: `plugin-boundary.test.ts` maps every file under `apps/web/src` to a plugin or to the host
(`modules/__tests__/plugin-graph.ts`) and compares each import across plugins with `known-edges.ts`, seeded once
from the source. A new edge fails, and so does a listed edge that is gone: delete it from the list, which only
shrinks. A new file is host, and so unchecked, until a rule in `PATH_MAP` (`plugin-graph.ts`) places it: place
it when you add it. Test files are not scanned. A file that serves two plugins (`crm-read.ts`, `crm-write.ts`) is host until
it splits. A module package keeps its indexes in a `src/*.indexes.json` file (finance's is `src/firestore.indexes.json`); the registry test checks they are in
the root `firestore.indexes.json`. `packages/modules/finance` is checked like every plugin (rules, indexes, Tailwind `@source`).

The areas of the app are plugins (`finance`, `consulting`, `accounting`, `rent`; the code says module), declared as data in
`apps/web/src/modules`, and each sidebar group is one plugin. `NEXT_PUBLIC_PLUGINS` (comma-separated ids, opt-in,
consulting,accounting,rent when unset; a plugin added later is never on until listed) lists the ones a deployment runs: the others' nav group, routes and MCP tools go, their
data is not touched. An unknown id, a plugin whose requirement is not listed (accounting needs consulting, rent
needs accounting; finance needs none and is off unless listed) and the retired variable that this one replaced fail the build, the retired one even when defined empty: `resolveModules`
(`modules/resolve.ts`, called by `next.config.ts` and by the registry) is the one place that decides;
`isModuleOn` is what pages and tools ask. Anything that works with every plugin on has to keep working with
one off.

A module may also be a package under `packages/modules/<name>` (`@alter-ego/<name>`), TypeScript source with
`exports` pointing at `src` and no build step, like the kernel and the UI kit. It imports only the
kernel, the UI kit and its own declared dependencies, never `@/`: the app hands its page `db` and
`userId` as props, and the Firebase slice takes the app's Firestore helpers as arguments. Its slice of
the database is an interface the app's `DatabaseAdapter` extends (the mock and `firebase.ts` spread the
implementation in), its tests are called from `adapter-contract.ts`, and its rules are a third fragment
(`src/<name>.rules`) that `scripts/build-firestore-rules.mjs` splices after `crm.rules`. A new package needs:
`packages/modules/*` in `pnpm-workspace.yaml` (already there), the vitest include (and its coverage
include/exclude globs, already `packages/modules/*`), the Tailwind v4 syntax scan (already reads `packages/modules`), `pnpm typecheck`,
`transpilePackages`, a Tailwind `@source` in `globals.css`, the `firebase-emulator.yml` paths, and a
manifest in the registry.

## Backend Adapter Pattern

**NEVER import Firebase directly in feature code.**

All data access goes through `@/lib/backend`:

```typescript
import { getBackend } from "@/lib/backend";
const backend = getBackend();
await backend.db.getClients(userId);
```

The adapter is selected by `NEXT_PUBLIC_BACKEND` env var (`mock` | `firebase`).

Interfaces in `lib/backend/types.ts`:

- `CrmAdapter` — the company side; `RentAdapter` — the Rent module's slice; `ApiKeysAdapter`
- `DatabaseAdapter` — all three, what every adapter implements
- `AuthAdapter`, `FilesAdapter`, `BackendAdapter`
- `AuditAdapter`, `CrmServerAdapter` — **server-only**, deliberately off
  `DatabaseAdapter`: `mcp_audit` is `allow read, write: if false`, so the
  client SDK could never implement it. Reached via `getServerDb()`.

This rule is enforced, not just stated: the MCP tools once imported
`firebase-admin` directly, which silently made the whole MCP server Firebase-only.
`apps/web/src/lib/mcp/__tests__/adapter-boundary.test.ts` fails if that returns.

## Coding Conventions

- **File naming**: kebab-case (`use-clients.ts`, `client-card.tsx`)
- **Exports**: Named exports only (no default exports except pages)
- **Imports**: Use `@/*` path alias
- **Styling**: Use `cn()` utility for conditional Tailwind classes
- **Validation**: Zod schemas for all external data boundaries
- **Components**: forwardRef pattern, displayName for all UI components
- **Types**: Colocate with usage or in `apps/web/src/types/` for shared types
- **Language**: the app speaks Italian and English, chosen in Settings (Browser follows
  the browser; stored on the device; no locale in any URL). Every string in the UI
  (copy, zod messages, errors, toasts, dialogs) is a **key** in
  `apps/web/src/messages/en.json` and `it.json`, read with next-intl's
  `useTranslations()` (`t("settings.profile.title")`, the full key, no namespace). A plugin
  package owns its own catalogs, `packages/modules/<id>/src/messages/{en,it}.json`, under one
  top-level namespace named for it (`finance.*`, read with `useTranslations("finance.settings")`);
  it declares `next-intl` as a peer dependency, and `apps/web/src/messages/index.ts` is the one
  place that merges the packages' catalogs into what the app hands next-intl. Pages not yet
  translated (#92 to #96) keep their literals until their sub-issue: a change on such a page is
  not asked to move them.
  Never a literal, and never a key in one catalog only: `messages/__tests__/catalogs.test.ts`
  fails on a key missing from either language and on a key no source uses. Title Case for
  buttons, dialog titles and headings ("New Task", "Delete Client"; "Nuova attività" in
  Italian: first word only), sentence case for body text, hints, toasts and errors, in both
  languages. A kit component (`packages/ui`) never imports next-intl: the words it owns (a close
  button's name, "Filters", a loader's, the date presets) are `defaultLabels` in
  `packages/ui/src/labels.tsx`, English by default, and `LocaleProvider` fills them once from
  the catalog's `kit` section, so they read in the app's language on every page, translated
  or not. A prop on a component still wins over its label. A word a page passes in (a title, a
  confirm label) belongs to that page, not the kit. Money and dates go through `@alter-ego/kernel/currency` and `dates`, which read the
  language the app sets (`@alter-ego/kernel/locale`): `eur` is en-IE or it-IT. A bare date-fns
  `format()` stays English until its page is translated. Italian only, in both languages:
  tax acronyms (IRPEF, IRES, IRAP, INPS, F24, SRL; IVA is written VAT in English),
  user data, the prima nota import parser (`lib/prima-nota.ts`: the workbook's sheet names,
  headers and keywords, such as Maggio, Saldo, Incasso fattura, deposito cauzionale), the prima
  nota workbook the accountant gets (`lib/prima-nota-workbook*.ts`: a fixed Italian document,
  its every word in `prima-nota-workbook-labels.ts`, whatever the app's language), and the
  `/it/docs` locale. The MCP layer stays English: every title, description and reply, with
  owner-phrasing routing hints inside «…» (at most 3 per tool) and fiscal-term glosses.
  Stored data is never translated. The language names always read "English" and "Italiano".

## Testing Strategy

- **Vitest**: Unit tests for utilities, hooks, and business logic
  - File pattern: `*.test.ts` colocated in `__tests__/` directories
  - Run: `pnpm test`
- **Playwright**: E2E tests for critical user flows
  - Directory: `apps/web/e2e/`
  - Run: `pnpm test:e2e` (`pnpm test:e2e:modules` for a build that lists only Consulting)

## Commands

```bash
pnpm dev                   # Dev server, mock backend (Turbopack, port 3000)
pnpm dev:emulator          # Dev server against the local emulator (port 3003)
pnpm build                 # Production build
pnpm lint                  # ESLint
pnpm test                  # Vitest (watch mode)
pnpm test --run            # Vitest (single run)
pnpm test:e2e              # Playwright E2E tests
pnpm test:e2e:modules      # E2E against a build that lists only Consulting
pnpm shots                 # Every page and tab, sign-in, empty pipeline; desktop + phone, light + dark (mock server; --base, --out, --prefix, paths)
pnpm seed:demo             # Demo user with sample data in the local emulator; credentials in scripts/seed-demo.mjs
pnpm test:firebase:docker  # Emulator suite (Docker)
pnpm rules:build           # Regenerate firestore.rules from its fragments
pnpm setup:owner <uid>     # Write the owner's Firebase uid into the three places that hold it (run before deploying)
pnpm local:start           # Persistent emulator (docs/SELF-HOSTING.md)
pnpm mcp:stdio             # MCP server over stdio (needs ALTER_EGO_USER_ID)
```

Changes under `apps/web/src/lib/backend/`, `apps/web/src/lib/mcp/` or the rules need the emulator
suite as well as the unit tests — CI runs it on those paths.

A write path needs a case in `apps/web/src/lib/backend/__tests__/adapter-contract.ts`, so
it runs against the emulator: a bug in the Firebase adapter once slipped past tests that only ran
the mock.

## Git Conventions

- Conventional Commits: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`
- Branch naming: `feat/`, `fix/`, `refactor/`, `docs/`, `chore/` prefixes
- PR titles match commit convention
- PRs target `main`
