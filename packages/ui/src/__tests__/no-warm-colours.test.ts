/**
 * No yellow or orange anywhere (owner, 2026-12-10): a state that needed a warm colour is sky, and the
 * `warning` tone of the kit is painted with the info tone. Colour classes and the --warning token only:
 * a meeting's stored health value "yellow" is data, and a state is also said in words.
 */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "..", "..", "..", "..")
const ROOTS = ["apps/web/src", "packages/ui/src", "packages/kernel/src", "packages/modules"]

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(p)
    return /\.(tsx?|css)$/.test(e.name) && p !== __filename ? [p] : []
  })
}

const UTILITY = "(?:bg|text|border|ring|fill|stroke|outline|from|to|via|divide|decoration|accent|shadow|caret)"
const WARM = new RegExp(`\\b${UTILITY}-(?:amber|orange|yellow)-\\d|--warning|\\b${UTILITY}-warning\\b`)

describe("no yellow or orange", () => {
  const files = ROOTS.flatMap((r) => sources(join(ROOT, r)))

  it("has files to check", () => {
    expect(files.length).toBeGreaterThan(300)
  })

  it("leaves no amber, orange or yellow class and no --warning", () => {
    const hits = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((line, i) => (WARM.test(line) ? [`${f.slice(ROOT.length + 1)}:${i + 1}`] : [])),
    )
    expect(hits).toEqual([])
  })
})
