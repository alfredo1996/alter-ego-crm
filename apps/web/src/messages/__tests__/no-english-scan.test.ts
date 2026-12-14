import { describe, expect, it } from "vitest"

import { isClean } from "../../../e2e/helpers/no-english"

// The E2E no-English scan is only as good as its patterns: a message with a placeholder ("Da {month}") must not let
// English that merely starts or ends with the same letters through.
describe("the no-English scan", () => {
  it.each([
    "Daily rate",
    "Days",
    // "Date" is also Italian (the plural of data), and the finance catalog has it: "Dates" is English only.
    "Dates",
    "Usage",
    "April 2026",
    "Show more",
    "Load more",
    "Restore",
    "Profile",
    "summary",
    "display",
    "deleted",
    "€2,509.15",
    "7.5",
    "Mar 2026",
    "7.5 h",
    "€3k",
    "€0",
  ])("rejects %s", (run) => {
    expect(isClean(run)).toBe(false)
  })

  it.each(["2.509,15 €", "7,5", "12 mar 2026", "10.12.2026", "40 ore", "Alter Ego", "3k €", "0 €"])("accepts %s", (run) => {
    expect(isClean(run)).toBe(true)
  })
})
