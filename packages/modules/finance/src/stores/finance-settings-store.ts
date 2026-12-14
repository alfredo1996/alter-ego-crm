"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

import type { Currency } from "../types"

interface FinanceSettingsState {
  defaultCurrency: Currency

  setDefaultCurrency: (currency: Currency) => void
}

const KEY = "alter-ego-finance-settings"
// Before this store, currency and locale were saved with the app's theme under this key. A stored locale is
// ignored now: the app-wide language sets the formats (#95), so nothing here reads or writes one.
const LEGACY_KEY = "alter-ego-settings"

// Reads the legacy value once, the first time this store has no value of its own, so nobody's currency
// resets to the default. After that the store reads and writes only its own key; the legacy one is left alone.
const storage = createJSONStorage<Pick<FinanceSettingsState, "defaultCurrency">>(() => ({
  getItem: (name) => {
    const own = localStorage.getItem(name)
    if (own !== null) return own
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy === null) return null
    const { state } = JSON.parse(legacy) as { state?: Partial<FinanceSettingsState> }
    const copy = JSON.stringify({ state: { defaultCurrency: state?.defaultCurrency }, version: 0 })
    // persist writes nothing until a setter runs, so copy it now: this is the only time the legacy key is read
    localStorage.setItem(name, copy)
    return copy
  },
  setItem: (name, value) => localStorage.setItem(name, value),
  removeItem: (name) => localStorage.removeItem(name),
}))

export const useFinanceSettingsStore = create<FinanceSettingsState>()(
  persist(
    (set) => ({
      defaultCurrency: "USD",

      setDefaultCurrency: (defaultCurrency) => set({ defaultCurrency }),
    }),
    {
      name: KEY,
      storage,
      // Only the currency comes back from storage: an old value that still carries a locale leaves it behind.
      merge: (persisted, current) => ({ ...current, defaultCurrency: (persisted as { defaultCurrency?: Currency } | undefined)?.defaultCurrency ?? current.defaultCurrency }),
      partialize: ({ defaultCurrency }) => ({ defaultCurrency }),
    },
  ),
)
