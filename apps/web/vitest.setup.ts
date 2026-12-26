import "@testing-library/jest-dom/vitest"
import { afterAll, afterEach, vi } from "vitest"

import { cancelWindowTimers, trackTimers } from "./vitest.teardown"

import type * as NextIntl from "next-intl"


// Radix Toast arms a timer and never clears it on unmount; when the worker tears the file's
// happy-dom down first, the timer fires into a missing `document` and fails the run (#454).
trackTimers()
afterAll(cancelWindowTimers)

// The address a page keeps its view in: live in every test, and back to "/" after each.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // It reads `window` as it loads: a node-environment test gets the real module.
  ...(typeof window === "undefined" ? {} : await import("./src/test-utils/next-address")),
}))
afterEach(() => {
  if (typeof window !== "undefined") window.history.replaceState(null, "", "/")
})

// A component that calls useTranslations renders in English without a provider, so a test of a page needs no
// wrapper; one that wraps in LocaleProvider gets the real hook. The only throw is "no intl context", raised
// before the real hook touches a second hook, so the call order stays the same on every render.
vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof NextIntl>()
  const { catalogs } = await import("./src/messages")
  return {
    ...actual,
    useTranslations: (namespace?: string) => {
      try {
        return actual.useTranslations(namespace as never)
      } catch {
        return actual.createTranslator({ locale: "en", messages: catalogs.en, namespace: namespace as never })
      }
    },
    // The same for the language a component reads to word what it saves.
    useLocale: () => {
      try {
        return actual.useLocale()
      } catch {
        return "en"
      }
    },
  }
})
