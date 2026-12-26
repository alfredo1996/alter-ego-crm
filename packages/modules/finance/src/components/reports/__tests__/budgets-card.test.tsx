import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { BudgetsCard } from "../budgets-card"

import type { BudgetWithSpending } from "../../../types"

const budget = { id: "b", name: "Groceries", currency: "EUR", spent: 40, effectiveAmount: 100, percentage: 40 } as BudgetWithSpending

describe("BudgetsCard", () => {
  it.each([
    ["EUR", ["€40 of €100 spent"]],
    ["USD", []],
  ] as const)("totals in %s only the budgets in it, and nothing when there are none", (currency, totals) => {
    render(<BudgetsCard budgets={[budget]} currency={currency} format={(n, c) => `${c === "EUR" ? "€" : "$"}${n}`} />)
    expect(screen.queryAllByText(/ spent$/).map((n) => n.textContent)).toEqual(totals)
  })
})
