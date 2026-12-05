import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import en from "../en.json"
import it_ from "../it.json"

type Catalog = { [key: string]: string | Catalog }

export function flatten(catalog: Catalog, prefix = ""): string[] {
  return Object.entries(catalog).flatMap(([k, v]) => (typeof v === "string" ? [`${prefix}${k}`] : flatten(v, `${prefix}${k}.`)))
}

/** The keys a source text uses: a string literal that is a whole key, or a template literal whose `${…}` stand for one segment ("nav.item.${slug}"). */
export function usedKeys(keys: string[], sources: string[]): Set<string> {
  const patterns = sources.flatMap((s) => [...s.matchAll(/["'`]([^"'`\n]+)["'`]/g)].map((m) => m[1]))
  const exact = new Set(patterns)
  const dynamic = patterns
    .filter((p) => p.includes("${"))
    .map((p) => new RegExp(`^${p.split(/\$\{[^}]*\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^.]+")}$`))
  return new Set(keys.filter((k) => exact.has(k) || dynamic.some((re) => re.test(k))))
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
    if (e.isDirectory()) return e.name === "__tests__" || e.name === "messages" ? [] : sourceFiles(p)
    return /\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : []
  })
}

const src = join(__dirname, "../..")

describe("the message catalogs", () => {
  const enKeys = flatten(en)
  const itKeys = flatten(it_)
  const used = usedKeys(enKeys, sourceFiles(src).map((f) => readFileSync(f, "utf8")))

  it("have every key in both languages, and none in one only", () => {
    const d = diagnose(enKeys, itKeys, used)
    expect(d.missingFromB).toEqual([])
    expect(d.missingFromA).toEqual([])
  })

  it("have no empty message", () => {
    for (const keys of [enKeys, itKeys]) expect(keys.length).toBeGreaterThan(0)
    const empty = (c: Catalog, p = ""): string[] => Object.entries(c).flatMap(([k, v]) => (typeof v === "string" ? (v.trim() ? [] : [p + k]) : empty(v, `${p}${k}.`)))
    expect([...empty(en), ...empty(it_)]).toEqual([])
  })

  it("have no key the source never uses", () => {
    expect(diagnose(enKeys, itKeys, used).unused).toEqual([])
  })
})

describe("the catalog check", () => {
  const keys = ["a.one", "a.two", "nav.item.x"]
  it("flags a key missing from the other language", () => {
    expect(diagnose(keys, ["a.one", "a.two"], new Set(keys)).missingFromB).toEqual(["nav.item.x"])
    expect(diagnose(["a.one"], keys, new Set(keys)).missingFromA).toEqual(["a.two", "nav.item.x"])
  })
  it("flags an unused key and reads a dynamic one", () => {
    const used = usedKeys(keys, [`t("a.one"); t(\`nav.item.\${slug}\`)`])
    expect([...used]).toEqual(["a.one", "nav.item.x"])
    expect(diagnose(keys, keys, used).unused).toEqual(["a.two"])
  })
})
