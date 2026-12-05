import { afterEach, describe, expect, it } from "vitest"

import { useSettingsStore } from "../settings-store"

afterEach(() => {
  localStorage.clear()
  useSettingsStore.setState({ language: "browser" })
})

describe("the stored language", () => {
  it.each([
    ["it", "it"],
    ["en", "en"],
    ["browser", "browser"],
    ["xx", "browser"],
    ["", "browser"],
    [null, "browser"],
  ])("%j reads back as %s", async (stored, expected) => {
    localStorage.setItem("alter-ego-settings", JSON.stringify({ state: { theme: "dark", language: stored }, version: 0 }))
    await useSettingsStore.persist.rehydrate()
    expect(useSettingsStore.getState().language).toBe(expected)
    expect(useSettingsStore.getState().theme).toBe("dark")
  })
})
