import { afterEach, describe, expect, it } from "vitest"

import { eur, eurShort } from "../currency"
import { formatDate, formatMonthYear, formatNumericDate, formatShortDate, formatYearMonth } from "../dates"
import { getAppLanguage, resolveLanguage, setAppLanguage } from "../locale"

afterEach(() => setAppLanguage("en"))

describe("resolveLanguage", () => {
  it.each([
    ["browser", "it-IT", "it"],
    ["browser", "it", "it"],
    ["browser", "IT-ch", "it"],
    ["browser", "en-US", "en"],
    ["browser", "de-DE", "en"],
    ["browser", undefined, "en"],
    ["en", "it-IT", "en"],
    ["it", "en-US", "it"],
  ] as const)("%s on a %s browser is %s", (setting, browser, expected) => {
    expect(resolveLanguage(setting, browser)).toBe(expected)
  })
})

describe("the company euro follows the language", () => {
  const nbsp = " "
  it.each([
    ["en", 5000, "€5,000", "€5,000", "€787.50"],
    ["it", 5000, `5.000${nbsp}€`, `5.000${nbsp}€`, `787,50${nbsp}€`],
  ] as const)("%s", (lang, amount, whole, short, cents) => {
    setAppLanguage(lang)
    expect(getAppLanguage()).toBe(lang)
    expect(eur(amount)).toBe(whole)
    expect(eurShort(amount)).toBe(short)
    expect(eurShort(787.5)).toBe(cents)
  })

  it("groups four digits in Italian, which Intl's own it-IT would not", () => {
    setAppLanguage("it")
    expect(eur(2509)).toBe(`2.509${nbsp}€`)
    expect(eurShort(2509.15)).toBe(`2.509,15${nbsp}€`)
  })
})

describe("dates follow the language", () => {
  const d = new Date(2026, 11, 4)
  it("English keeps its patterns", () => {
    expect(formatDate(d)).toBe("Dec 4, 2026")
    expect(formatMonthYear(d)).toBe("December 2026")
    expect(formatShortDate(d, new Date(2026, 0, 1))).toBe("4 Dec")
    expect(formatYearMonth("2026-08")).toBe("August 2026")
    expect(formatNumericDate(d)).toBe("04/12/2026")
  })

  it("Italian has its month names and order", () => {
    setAppLanguage("it")
    expect(formatDate(d)).toBe("4 dic 2026")
    expect(formatMonthYear(d)).toBe("dicembre 2026")
    expect(formatShortDate(d, new Date(2026, 0, 1))).toBe("4 dic")
    expect(formatShortDate(d, new Date(2027, 0, 1))).toBe("4 dic 2026")
    expect(formatYearMonth("2026-08")).toBe("agosto 2026")
    expect(formatNumericDate(d)).toBe("04/12/2026")
  })
})
