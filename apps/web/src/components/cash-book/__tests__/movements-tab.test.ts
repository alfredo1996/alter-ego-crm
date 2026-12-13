import { describe, expect, it } from "vitest"

import { chipTone } from "../movements-tab"

import type { CashRow } from "@/lib/cash-book"

const row = (kind: CashRow["kind"], delta: number) => ({ kind, delta }) as CashRow

describe("a movement's type chip", () => {
  it.each([
    ["income", 500, "success"],
    ["client_income", 500, "success"],
    ["supplier_payment", -500, "danger"],
    ["cost", -500, "danger"],
    ["cost", 500, "success"],
    ["invoice", 500, "success"],
    ["invoice", -500, "danger"],
    ["loan", -500, "info"],
    ["transfer", -500, undefined],
    ["deposit_held", 500, undefined],
    ["deposit_paid", -500, undefined],
    ["capital", 500, undefined],
    ["vat", -500, undefined],
    ["tax", -500, undefined],
    ["compensation", -500, undefined],
  ] as const)("%s of %i is %s", (kind, delta, tone) => {
    expect(chipTone(row(kind, delta))).toBe(tone)
  })
})
