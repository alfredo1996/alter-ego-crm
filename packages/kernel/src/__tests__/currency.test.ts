import { describe, it, expect } from "vitest"

import { eurCents, eurCompact, formatCurrency, money, parseCurrencyInput, percent, wholeNumber } from "../currency"

describe("formatCurrency", () => {
  it("formats USD correctly", () => {
    const result = formatCurrency(1234.56, "USD")
    expect(result).toContain("1,234.56")
  })

  it("formats zero amount", () => {
    const result = formatCurrency(0, "USD")
    expect(result).toContain("0.00")
  })

  it("formats negative amount", () => {
    const result = formatCurrency(-500, "USD")
    expect(result).toContain("500.00")
  })

  it("formats JPY without decimals", () => {
    const result = formatCurrency(1000, "JPY")
    expect(result).not.toContain(".")
  })

  it("formats EUR correctly", () => {
    const result = formatCurrency(99.99, "EUR")
    expect(result).toContain("99")
  })

  it.each([
    ["it-IT", "3.392,54\u00a0€"],
    ["en-IE", "€3,392.54"],
  ])("separates the thousands of a four-digit amount (%s)", (locale, expected) => {
    expect(formatCurrency(3392.54, "EUR", locale)).toBe(expected)
  })

  it("respects custom locale", () => {
    const result = formatCurrency(1234.56, "USD", "en-US")
    expect(result).toBe("$1,234.56")
  })
})

describe("parseCurrencyInput", () => {
  it("parses simple number", () => {
    expect(parseCurrencyInput("123.45")).toBe(123.45)
  })

  it("parses number with currency symbol", () => {
    expect(parseCurrencyInput("$123.45")).toBe(123.45)
  })

  it("parses number with commas", () => {
    expect(parseCurrencyInput("1,234.56")).toBe(1234.56)
  })

  it("returns null for empty string", () => {
    expect(parseCurrencyInput("")).toBeNull()
  })

  it("returns null for non-numeric string", () => {
    expect(parseCurrencyInput("abc")).toBeNull()
  })

  it("rounds to 2 decimal places", () => {
    expect(parseCurrencyInput("123.456")).toBe(123.46)
  })

  it("parses negative numbers", () => {
    expect(parseCurrencyInput("-50.00")).toBe(-50)
  })
})

describe("the company's money follows the language", () => {
  const nb = (s: string) => s.replace(/ /g, " ")
  it.each([
    ["eurCents", (l: "en" | "it") => eurCents(2509.15, l), "€2,509.15", "2.509,15 €"],
    ["eurCents zero", (l: "en" | "it") => eurCents(0, l), "€0.00", "0,00 €"],
    ["eurCompact", (l: "en" | "it") => eurCompact(10580, l), "€11K", "11K €"],
    ["eurCompact one decimal", (l: "en" | "it") => eurCompact(14500, l, 1), "€14.5K", "14,5K €"],
    ["wholeNumber", (l: "en" | "it") => wholeNumber(5000, l), "5,000", "5.000"],
    ["percent", (l: "en" | "it") => percent(0.25, l), "25%", "25%"],
    ["money in USD", (l: "en" | "it") => money(1234.5, "USD", l), "US$1,234.50", "1.234,50 USD"],
    ["money, unknown code", (l: "en" | "it") => money(1234.5, "??", l), "€1,234.50", "1.234,50 €"],
  ])("%s", (_n, f, en, it_) => {
    expect(nb(f("en"))).toBe(en)
    expect(nb(f("it"))).toBe(it_)
  })
})
