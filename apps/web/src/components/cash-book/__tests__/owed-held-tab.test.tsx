import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { OwedHeldTab } from "../owed-held-tab"

describe("the Owed & Held totals", () => {
  // A total of nothing is not money in or out: it keeps the text colour.
  it.each(["Clients Owe You", "Deposits to Give Back"])("leaves the empty %s total uncoloured", (title) => {
    render(<OwedHeldTab invoices={[]} engagements={[]} clients={[]} expenses={[]} loans={[]} movements={[]} onPay={() => {}} />)
    const total = within(screen.getByRole("region", { name: title })).getByText("€0.00")
    expect(total).not.toHaveClass("text-money-in")
    expect(total).not.toHaveClass("text-money-out")
  })
})

it("names a client who owes as a link to its page", () => {
  const at = new Date(2026, 0, 1)
  const owed = { id: "i1", userId: "u1", clientId: "c1", engagementId: null, number: "1/2026", yearMonth: "2026-01", amount: 100, vat: 22, dueDate: null, paidDate: null, fromMonth: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at }
  render(<OwedHeldTab invoices={[owed]} engagements={[]} clients={[{ id: "c1", name: "Acme" }]} expenses={[]} loans={[]} movements={[]} onPay={() => {}} />)
  expect(screen.getByRole("link", { name: "Acme" })).toHaveAttribute("href", "/clients/c1")
})
