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
