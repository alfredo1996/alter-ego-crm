import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { defaultLabels } from "@alter-ego/ui/labels"
import { describe, expect, it } from "vitest"


import { BOTTOM_ITEMS, NAV_GROUPS } from "@/lib/nav"
import { MODULES } from "@/modules"
import { crmEnglish } from "@/types/schemas"

import { catalogs, packageCatalogs } from ".."
import { defaultCategories, seedKey } from "../../../../../packages/modules/finance/src/lib/categories"
import en from "../en.json"
import it_ from "../it.json"

type Catalog = { [key: string]: string | Catalog }

export function flatten(catalog: Catalog, prefix = ""): string[] {
  return Object.entries(catalog).flatMap(([k, v]) => (typeof v === "string" ? [`${prefix}${k}`] : flatten(v, `${prefix}${k}.`)))
}

/** `*` stands for the part a `${…}` fills; the list is every key that template can reach, derived from data. */
export type DynamicKeys = Record<string, string[]>

// A call of the translator: t("key"), t.rich("key"), t.raw("key"), t.has("key"); and what a helper calls it by:
// say(t)("key"), s("a.key") (a helper's `s` is its translator; a schema's `s("name")` has no dot), refuse("a.key") and (t as RichT).rich("key").
// A `.t(` of something else is not one.
const CALL = /(?:(?<![\w.$])(?:t(?:\.(?:rich|raw|has|markup))?|say\(\w+\)|(?:s|refuse)(?=\(\s*["'`][\w-]+\.))|\)\.rich)\(\s*(["'`])((?:(?!\1)[^\n])*)\1/g
// A namespace a file reads under: useTranslations("finance.settings") makes t("tags.label") mean finance.settings.tags.label.
// A translator made outside a component says it the same way: createTranslator({ locale, messages, namespace: "rent.errors" }).
const NAMESPACE = /(?:(?:useTranslations|getTranslations)\(\s*|namespace:\s*)["']([^"']+)["'](?:\s*\))?/g

/**
 * What the sources use of the catalog. Only the argument of a translator call counts, so an unrelated template
 * literal marks nothing. A dynamic argument must be a declared pattern; one that is not comes back in `undeclared`.
 * An argument no key matches comes back in `missing`. A string literal that is a whole key also counts (the option
 * tables write their keys as data; `tsc` checks those against the typed messages).
 */
export function scan(keys: string[], sources: string[], dynamic: DynamicKeys = {}) {
  const known = new Set(keys)
  const used = new Set<string>()
  const missing: string[] = []
  const undeclared: string[] = []
  for (const source of sources) {
    const namespaces = ["", ...[...source.matchAll(NAMESPACE)].map((m) => `${m[1]}.`)]
    for (const [, , arg] of source.matchAll(CALL)) {
      if (arg.includes("${")) {
        const pattern = arg.replace(/\$\{[^}]*\}/g, "*")
        const reach = namespaces.flatMap((ns) => dynamic[`${ns}${pattern}`] ?? [])
        if (reach.length === 0) undeclared.push(pattern)
        for (const key of reach) used.add(key)
        continue
      }
      const hits = namespaces.map((ns) => `${ns}${arg}`).filter((k) => known.has(k))
      if (hits.length === 0) missing.push(arg)
      for (const key of hits) used.add(key)
    }
    for (const [, , literal] of source.matchAll(/(["'])([a-zA-Z][\w-]*(?:\.[\w-]+)+)\1/g)) if (known.has(literal)) used.add(literal)
  }
  return { used, missing, undeclared }
}

export function diagnose(a: string[], b: string[], used: Set<string>) {
  return {
    missingFromB: a.filter((k) => !b.includes(k)),
    missingFromA: b.filter((k) => !a.includes(k)),
    unused: a.filter((k) => !used.has(k)),
  }
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return e.name === "__tests__" || e.name === "messages" || e.name === "node_modules" ? [] : sourceFiles(p)
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : []
  })
}

const root = join(__dirname, "../../../../..")
const appSources = sourceFiles(join(root, "apps/web/src"))
const packageSources = Object.values(packageCatalogs).flatMap((p) => sourceFiles(join(root, p.source)))
/** A key named in a comment is not a use of it: block comments and whole `//` tails go (a `//` in a URL has no space before it). */
export const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1")
const read = (files: string[]) => files.map((f) => stripComments(readFileSync(f, "utf8")))

// The templates the source writes, and the keys each reaches, from the nav table and the module registry.
const slugs = [...NAV_GROUPS.flatMap((g) => g.items), ...BOTTOM_ITEMS].map((i) => i.href.slice(1))
const dynamic: DynamicKeys = {
  "clientPage.task.pill.*": ["todo", "doing", "done"].map((x) => `clientPage.task.pill.${x}`),
  "nav.item.*": slugs.map((s) => `nav.item.${s}`),
  "nav.group.*": NAV_GROUPS.flatMap((g) => (g.module ? [`nav.group.${g.module}`] : [])),
  "modules.*.label": MODULES.map((m) => `modules.${m.id}.label`),
  "modules.*.summary": MODULES.map((m) => `modules.${m.id}.summary`),
  "consent.data.*": MODULES.map((m) => `consent.data.${m.id}`),
  // The kit's words: the catalog's `kit` section has exactly the keys the kit asks for (KitLabels).
  "kit.*": Object.keys(defaultLabels).map((k) => `kit.${k}`),
  // The Consulting words: the stage, status and health tables, the page tabs, and the schema messages (one per CrmMessages key).
  "consulting.stage.*": ["lead", "proposal", "negotiation", "won", "lost"].map((s) => `consulting.stage.${s}`),
  "consulting.clientStatus.*": ["active", "prospect", "inactive"].map((s) => `consulting.clientStatus.${s}`),
  "consulting.health.*": ["green", "yellow", "red", "none"].map((s) => `consulting.health.${s}`),
  "collaborators.type.*": ["freelancer", "company"].map((s) => `collaborators.type.${s}`),
  "tasks.column.*": ["todo", "doing", "done"].map((s) => `tasks.column.${s}`),
  "tasks.status.*": ["todo", "doing", "done"].map((s) => `tasks.status.${s}`),
  "tasks.empty.*": ["todo", "doing", "done"].map((s) => `tasks.empty.${s}`),
  "solutionPage.section.*.label": ["purpose", "requirements", "kpis", "sources", "model", "architecture", "steps", "history", "results"].map((s) => `solutionPage.section.${s}.label`),
  "solutionPage.section.*.question": ["purpose", "requirements", "kpis", "sources", "model", "architecture", "steps", "history", "results"].map((s) => `solutionPage.section.${s}.question`),
  "solutions.status.*": ["proposed", "building", "delivered", "retired"].map((s) => `solutions.status.${s}`),
  "solutions.kind.*": ["product", "advisory"].map((s) => `solutions.kind.${s}`),
  "solutionPage.state.*": ["done", "now", "next", "later"].map((s) => `solutionPage.state.${s}`),
  "solutionPage.journal.filter.*": ["all", "work", "calls", "decisions", "events", "steps"].map((s) => `solutionPage.journal.filter.${s}`),
  "journalDialog.kinds.*": ["work", "decision", "event"].map((s) => `journalDialog.kinds.${s}`),
  "solutionPage.journal.empty.*": ["all", "work", "calls", "decisions", "events", "steps"].map((s) => `solutionPage.journal.empty.${s}`),
  "solutionPage.short.*": ["purpose", "sources"].map((s) => `solutionPage.short.${s}`),
  "solutionPage.notWritten.*": ["kpis", "results"].map((s) => `solutionPage.notWritten.${s}`),
  "clients.tabs.*": ["active", "prospect", "inactive"].map((s) => `clients.tabs.${s}`),
  "contracts.state.*": ["active", "full", "ended", "opportunity"].map((s) => `contracts.state.${s}`),
  // The built-in categories, by their seed identity.
  "finance.categorySeeds.*": defaultCategories.flatMap((c) => [c.name, ...(c.children ?? []).map((k) => k.name)]).map((n) => `finance.categorySeeds.${seedKey(n)}`),
  "consulting.schema.*": Object.keys(crmEnglish).map((k) => `consulting.schema.${k}`),
  // The invoice form words a period problem by its code (lib/invoices.ts invoicePeriodProblem, and "pick" for no months).
  "invoices.sheet.errors.period.*": ["pick", "order", "span"].map((c) => `invoices.sheet.errors.period.${c}`),
}

const allKeys = flatten(catalogs.en)
const { used, missing, undeclared } = scan(allKeys, read([...appSources, ...packageSources]), dynamic)

const pairs = [
  { name: "the app", en, it: it_ },
  ...Object.entries(packageCatalogs).map(([name, p]) => ({ name: `the ${name} package`, en: p.en, it: p.it })),
]

describe.each(pairs)("the message catalogs of $name", ({ en, it: italian }) => {
  const enKeys = flatten(en)
  const itKeys = flatten(italian)

  it("have every key in both languages, and none in one only", () => {
    const d = diagnose(enKeys, itKeys, used)
    expect(d.missingFromB).toEqual([])
    expect(d.missingFromA).toEqual([])
  })

  it("have no empty message", () => {
    expect(enKeys.length).toBeGreaterThan(0)
    const empty = (c: Catalog, p = ""): string[] => Object.entries(c).flatMap(([k, v]) => (typeof v === "string" ? (v.trim() ? [] : [p + k]) : empty(v, `${p}${k}.`)))
    expect([...empty(en), ...empty(italian)]).toEqual([])
  })

  it("have no key the source never uses", () => {
    expect(diagnose(enKeys, itKeys, used).unused).toEqual([])
  })
})

describe("the source", () => {
  it("asks for no key the catalog lacks", () => {
    expect(missing).toEqual([])
  })
  it("builds a key only from a template declared above", () => {
    expect(undeclared).toEqual([])
  })
  it("has the app and the package catalogs under their own top-level names", () => {
    const top = pairs.flatMap((p) => Object.keys(p.en))
    expect(new Set(top).size).toBe(top.length)
    expect(flatten(catalogs.it).sort()).toEqual(flatten({ ...it_, ...packageCatalogs.finance.it, ...packageCatalogs.rent.it }).sort())
  })
})

describe("the catalog check", () => {
  it("does not count a key named only in a comment", () => {
    const source = stripComments(`// t("a.one")\n/* t("a.two") */\nconst u = "https://x.test"; t("a.three") // t("a.one")`)
    expect([...scan(["a.one", "a.two", "a.three"], [source]).used]).toEqual(["a.three"])
  })

  const keys = ["a.one", "a.two", "nav.item.x", "nav.item.gone"]
  const nav: DynamicKeys = { "nav.item.*": ["nav.item.x"] }

  it("flags a key missing from the other language", () => {
    expect(diagnose(keys, ["a.one", "a.two", "nav.item.gone"], new Set(keys)).missingFromB).toEqual(["nav.item.x"])
    expect(diagnose(["a.one"], keys, new Set(keys)).missingFromA).toEqual(["a.two", "nav.item.x", "nav.item.gone"])
  })

  it("flags an unused key, and reads a declared dynamic one", () => {
    const { used } = scan(keys, [`t("a.one"); t(\`nav.item.\${slug}\`)`], nav)
    expect([...used]).toEqual(["a.one", "nav.item.x"])
    expect(diagnose(keys, keys, used).unused).toEqual(["a.two", "nav.item.gone"])
  })

  it("is not fooled by an unrelated template literal", () => {
    const { used, undeclared } = scan(["a.b.c.d", "x"], ["const p = `${a}.${b}.${c}.${d}`; const q = `${name}`"], {})
    expect([...used]).toEqual([])
    expect(undeclared).toEqual([])
  })

  it("reports a key that is asked for and not in the catalog, a typo included", () => {
    expect(scan(["settings.profile.title"], [`t("settings.profle.title")`]).missing).toEqual(["settings.profle.title"])
  })

  it("reports a dynamic key nobody declared", () => {
    expect(scan(keys, [`t(\`a.\${x}\`)`], nav).undeclared).toEqual(["a.*"])
  })

  it("reads a key under the namespace the file opened", () => {
    const source = `const t = useTranslations("finance.settings"); t("tags.label"); t.rich("tags.hint")`
    const { used, missing } = scan(["finance.settings.tags.label", "finance.settings.tags.hint"], [source])
    expect([...used]).toEqual(["finance.settings.tags.label", "finance.settings.tags.hint"])
    expect(missing).toEqual([])
  })
})
