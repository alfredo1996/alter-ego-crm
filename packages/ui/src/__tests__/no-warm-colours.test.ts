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

  // Hex colours the app draws or seeds (label dots, presets, default categories, the demo): none in the orange,
  // amber, yellow or lime band (hue 10 to 100 degrees).
  it("draws no warm hex colour", () => {
    const hueOf = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      const max = Math.max(r, g, b)
      const d = max - Math.min(r, g, b)
      if (d < 0.1) return -1 // grey
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      return (h * 60 + 360) % 360
    }
    const hits = [...files, join(ROOT, "apps/web/e2e/helpers/demo.ts")]
      .filter((f) => !f.includes("__tests__") && !/\.test\./.test(f))
      .flatMap((f) =>
        readFileSync(f, "utf8")
          .split("\n")
          .flatMap((line, i) =>
            [...line.matchAll(/#[0-9a-fA-F]{6}\b/g)]
              .filter((m) => {
                const h = hueOf(m[0])
                return h >= 10 && h < 100
              })
              .map((m) => `${f.slice(ROOT.length + 1)}:${i + 1} ${m[0]}`),
          ),
      )
    expect(hits).toEqual([])
  })
})
