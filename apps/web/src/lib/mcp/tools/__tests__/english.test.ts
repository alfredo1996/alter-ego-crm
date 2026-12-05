import { setAppLanguage } from "@alter-ego/kernel/locale"
import { afterEach, expect, it } from "vitest"

import { eurShort, formatYearMonth } from "../english"

afterEach(() => setAppLanguage("en"))

it("formats in English while the app is Italian", () => {
  setAppLanguage("it")
  expect(eurShort(2509.15)).toBe("€2,509.15")
  expect(formatYearMonth("2026-08")).toBe("August 2026")
  expect(formatYearMonth("2026-08", "MMM yyyy")).toBe("Aug 2026")
})
