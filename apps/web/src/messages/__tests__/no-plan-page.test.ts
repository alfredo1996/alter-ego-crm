import { describe, expect, it } from "vitest"

import { catalogs } from ".."

type Catalog = { [k: string]: string | Catalog }
const strings = (c: Catalog, prefix = ""): [string, string][] =>
  Object.entries(c).flatMap(([k, v]) => (typeof v === "string" ? [[`${prefix}${k}`, v] as [string, string]] : strings(v, `${prefix}${k}.`)))

// The Plan page is gone (Projections and Hours replaced it): no string may send a user to it.
// "The Plan" as the idea (costs counted in the plan) is fine; a place to click, type or read is not.
const sendsToPlan: Record<"en" | "it", RegExp> = {
  en: /\bon (the )?Plan\b|Open Plan\b|Plan (page|grid)\b|\/plan\b|\bset\b.*\bin the Plan\b|Confirm them in the Plan|The Runway/,
  it: /Apri Piano|griglia del Piano|\/piano\b|(registrale|cancellale|Confermali prima|a 0) (nel|dal) Piano|\} nel Piano\.|ore nel Piano|L'autonomia segna/,
}

describe.each(["en", "it"] as const)("%s catalog", (lang) => {
  it("sends nobody to the removed Plan page", () => {
    const hits = strings(catalogs[lang] as Catalog).filter(([, v]) => sendsToPlan[lang].test(v))
    expect(hits.map(([k]) => k)).toEqual([])
  })
})
