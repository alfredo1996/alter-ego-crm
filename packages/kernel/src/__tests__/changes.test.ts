import { describe, expect, it } from "vitest"

import { onlyChanged } from "../changes"

describe("onlyChanged", () => {
  const opened = {
    name: "Acme",
    notes: "old" as string | null,
    amount: 100,
    vat: 22,
    date: new Date("2026-03-01T00:00:00"),
    tags: ["a"],
    fee: { amount: 1, changes: [] as number[] },
  }

  it.each([
    ["an unchanged form gives nothing to write", {}, {}],
    ["an unchanged field is left out", { name: "Beta" }, { name: "Beta" }],
    ["a cleared field is sent as null", { notes: null }, { notes: null }],
    ["two equal dates are not a change", { date: new Date("2026-03-01T00:00:00") }, {}],
    ["another date is one", { date: new Date("2026-03-02T00:00:00") }, { date: new Date("2026-03-02T00:00:00") }],
    ["lists and objects compare by content", { tags: ["a"], fee: { amount: 1, changes: [] } }, {}],
    ["a changed list is sent whole", { tags: ["a", "b"] }, { tags: ["a", "b"] }],
    ["a changed object is sent whole", { fee: { amount: 2, changes: [] } }, { fee: { amount: 2, changes: [] } }],
  ])("%s", (_, edit, expected) => {
    expect(onlyChanged(opened, { ...opened, ...edit })).toStrictEqual(expected)
  })

  it("treats undefined and a missing key as the same thing", () => {
    expect(onlyChanged<{ a?: number; b?: number }>({ a: undefined }, { b: undefined })).toStrictEqual({})
  })

  it("brings a whole group along with one changed key, and only the keys the new input has", () => {
    const groups: (keyof typeof opened | "gone")[][] = [["amount", "vat", "gone"], ["vat", "name"]]
    expect(onlyChanged<typeof opened & { gone?: number }>(opened, { ...opened, amount: 200 }, groups)).toStrictEqual({ amount: 200, vat: 22 })
  })
})
