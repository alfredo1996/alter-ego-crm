import { describe, expect, it } from "vitest"

import { laidOver, onlyChanged } from "../changes"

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

describe("laidOver", () => {
  const item = (k: string, v = 1) => ({ k, v })
  const a = item("a"), b = item("b"), c = item("c"), d = item("d")
  it.each([
    ["nothing changed gives the stored list", [a, b], [a, b], [a, c, b], [a, c, b]],
    ["an added item goes after the stored ones", [a], [a, b], [a, c], [a, c, b]],
    ["a removed item goes, what was added meanwhile stays", [a, b], [a], [a, b, c], [a, c]],
    ["a changed item keeps its stored place", [a, b], [a, item("b", 2)], [c, b, a], [c, item("b", 2), a]],
    ["the same item changed in both: the edit wins", [a], [item("a", 2)], [item("a", 3)], [item("a", 2)]],
    ["an item left alone keeps what was stored", [a, b], [a, b, d], [item("a", 3), b], [item("a", 3), b, d]],
    ["an item left alone and removed meanwhile stays removed", [a, b], [a, b], [b], [b]],
    ["an edited item removed meanwhile comes back", [a], [item("a", 2)], [], [item("a", 2)]],
    ["added on both sides: the edit's version, once", [], [item("a", 2)], [a], [item("a", 2)]],
  ])("%s", (_, opened, saved, stored, expected) => {
    expect(laidOver(opened, saved, stored, (x) => x.k)).toStrictEqual(expected)
  })
})
