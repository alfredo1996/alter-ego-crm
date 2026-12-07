import { describe, expect, it } from "vitest"

import { enabledDataPhrase } from "@/lib/app-description"
import en from "@/messages/en.json"
import { isModuleOn, MODULES } from "@/modules"

describe("enabledDataPhrase", () => {
  it("is the English catalog's consent phrases for the plugins that are on, in order", () => {
    const expected = MODULES.filter((m) => isModuleOn(m.id)).map((m) => en.consent.data[m.id])
    expect(expected.length).toBeGreaterThan(0)
    expect(enabledDataPhrase()).toBe(expected.join("; "))
  })
})
