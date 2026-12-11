/**
 * The colour tokens keep text readable in both themes: WCAG AA (4.5:1) for every pair the app draws
 * as text, read from tokens.css itself, so a new value that drifts under the line fails here.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

const css = readFileSync(join(__dirname, "..", "tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")

/** The variables of each innermost `selector { ... }` block, merged per selector. */
function blocks(): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>()
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const key = selector.trim()
    const vars = out.get(key) ?? {}
    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[name] = value.trim()
    out.set(key, vars)
  }
  return out
}

const all = blocks()
const light = all.get(":root") ?? {}
const dark = { ...light, ...all.get(".dark") }

function rgb(token: string): [number, number, number] {
  const m = /^(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)% (\d+(?:\.\d+)?)%$/.exec(token)
  if (!m) throw new Error(`not an "H S% L%" triple: ${token}`)
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100]
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [f(0), f(8), f(4)]
}
const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const luminance = (token: string) => {
  const [r, g, b] = rgb(token).map(channel)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const AREAS = ["finance", "consulting", "accounting", "rent"]
const pairs: [string, string, string][] = [
  ["foreground", "background", "foreground on background"],
  ["foreground", "card", "foreground on card"],
  ["muted-foreground", "background", "muted text on background"],
  ["muted-foreground", "card", "muted text on card"],
  ["primary-foreground", "primary", "primary button text"],
  ["primary", "card", "primary on card"],
  ["money-in", "card", "money in on card"],
  ["money-out", "card", "money out on card"],
  ["money-in", "background", "money in on background"],
  ["money-out", "background", "money out on background"],
  ["money-in", "muted", "money in on a selected row"],
  ["money-out", "muted", "money out on a selected row"],
  ["destructive-text", "background", "error text on background"],
  ["destructive-text", "card", "error text on card"],
  ["destructive-text", "muted", "error text on muted"],
  ["sidebar-foreground", "sidebar", "sidebar text"],
  ["sidebar-accent-foreground", "sidebar-accent", "current link in the sidebar"],
  ...AREAS.flatMap((a): [string, string, string][] => [
    [`area-${a}`, "card", `${a} colour on card`],
    [`area-${a}`, "sidebar", `${a} heading on sidebar`],
    [`area-${a}-ink`, `area-${a}-soft`, `${a} current link`],
    [`area-foreground`, `area-${a}`, `${a} primary button text`],
  ]),
]

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme keeps AA text", (_theme, vars) => {
  it.each(pairs)("%s on %s: %s", (fg, bg) => {
    const [f, b] = [vars[`--${fg}`], vars[`--${bg}`]]
    expect(f, `--${fg} is defined`).toBeDefined()
    expect(b, `--${bg} is defined`).toBeDefined()
    expect(contrast(f, b)).toBeGreaterThanOrEqual(4.5)
  })
})

it("measures contrast the WCAG way", () => {
  expect(contrast("0 0% 0%", "0 0% 100%")).toBeCloseTo(21, 5)
  expect(contrast("0 0% 46.7%", "0 0% 100%")).toBeCloseTo(4.48, 1) // #777 on white
})
