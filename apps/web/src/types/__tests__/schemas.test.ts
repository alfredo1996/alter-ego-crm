import { describe, it, expect } from "vitest"

import { createEngagementSchema, updateEngagementSchema, yearMonthSchema } from "../schemas"

describe("yearMonthSchema", () => {
  it.each([
    ["2026-01", true],
    ["2026-12", true],
    ["2026-00", false],
    ["2026-13", false],
    ["2026-1", false],
  ])("%s -> %s", (v, ok) => {
    expect(yearMonthSchema.safeParse(v).success).toBe(ok)
  })
})

describe("a contract's summary", () => {
  it.each([
    ["create", createEngagementSchema],
    ["update", updateEngagementSchema],
  ])("takes 20,000 characters on %s and refuses 20,001", (_, schema) => {
    const terms = { clientId: "c1", dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5 }
    expect(schema.safeParse({ ...terms, notes: "x".repeat(20_000) }).success).toBe(true)
    expect(schema.safeParse({ ...terms, notes: "x".repeat(20_001) }).error?.issues[0].message).toBe("At most 20000 characters")
  })
})
