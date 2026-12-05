"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"

import type { LanguageSetting } from "@alter-ego/kernel/locale"

interface SettingsState {
  theme: "light" | "dark" | "system"
  /** Browser follows the browser's language (Italian, else English). Stored on the device, like the theme. */
  language: LanguageSetting

  setTheme: (theme: "light" | "dark" | "system") => void
  setLanguage: (language: LanguageSetting) => void
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      theme: "system",
      language: "browser",

      setTheme: (theme) => set({ theme }),
      setLanguage: (language) => set({ language }),
    }),
    {
      name: "alter-ego-settings",
      // A stored language outside en/it/browser (an old build, a hand-edited store) reads as Browser.
      merge: (persisted, current) => {
        const stored = persisted as Partial<SettingsState> | undefined
        const language = stored?.language === "en" || stored?.language === "it" ? stored.language : "browser"
        return { ...current, ...stored, language }
      },
    }
  )
)
