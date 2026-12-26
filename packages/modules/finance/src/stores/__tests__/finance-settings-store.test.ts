import { beforeEach, describe, expect, it, vi } from "vitest"

const LEGACY = "alter-ego-settings"
const OWN = "alter-ego-finance-settings"

// A fresh module per test: the store reads localStorage once, when it is created.
async function freshStore() {
  vi.resetModules()
  return (await import("../finance-settings-store")).useFinanceSettingsStore
}

beforeEach(() => localStorage.clear())

describe("the finance settings store", () => {
  it("starts at EUR when no currency was ever chosen, and keeps no locale: the app-wide language sets the formats", async () => {
    const state = (await freshStore()).getState()
    expect(state.defaultCurrency).toBe("EUR")
    expect(Object.keys(state).sort()).toEqual(["defaultCurrency", "setDefaultCurrency"])
  })

  it.each([OWN, LEGACY])("keeps a stored USD choice (%s)", async (key) => {
    localStorage.setItem(key, JSON.stringify({ state: { defaultCurrency: "USD" }, version: 0 }))
    expect((await freshStore()).getState().defaultCurrency).toBe("USD")
  })

  it("reads the currency from an existing alter-ego-settings value and ignores its locale", async () => {
    localStorage.setItem(
      LEGACY,
      JSON.stringify({ state: { aiMode: "off", defaultCurrency: "EUR", locale: "it-IT", theme: "dark" }, version: 0 }),
    )
    const state = (await freshStore()).getState()
    expect(state.defaultCurrency).toBe("EUR")
    expect(state).not.toHaveProperty("locale")
  })

  it("copies the legacy value to its own key on that first read, so it never reads the old one again", async () => {
    localStorage.setItem(LEGACY, JSON.stringify({ state: { defaultCurrency: "EUR", locale: "it-IT" }, version: 0 }))
    await freshStore()
    expect(JSON.parse(localStorage.getItem(OWN) as string).state).toEqual({ defaultCurrency: "EUR" })
  })

  it("prefers its own key once it exists, and writes there, leaving the old value alone", async () => {
    const legacy = JSON.stringify({ state: { defaultCurrency: "EUR", locale: "it-IT" }, version: 0 })
    localStorage.setItem(LEGACY, legacy)
    localStorage.setItem(OWN, JSON.stringify({ state: { defaultCurrency: "GBP", locale: "en-GB" }, version: 0 }))
    const store = await freshStore()
    expect(store.getState().defaultCurrency).toBe("GBP")
    store.getState().setDefaultCurrency("USD")
    expect(store.getState()).not.toHaveProperty("locale")
    expect(JSON.parse(localStorage.getItem(OWN) as string).state).toEqual({ defaultCurrency: "USD" })
    expect(localStorage.getItem(LEGACY)).toBe(legacy)
  })
})
