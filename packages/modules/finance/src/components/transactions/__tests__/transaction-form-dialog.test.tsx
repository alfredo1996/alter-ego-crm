import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { TransactionFormDialog } from "../transaction-form-dialog"

import type { Account, Category, Transaction } from "../../../types"


vi.mock("../../../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1" } }),
}))
vi.mock("../../../hooks/use-category-suggestion", () => ({
  useCategorySuggestion: () => ({ suggestedCategoryId: null, clearSuggestion: () => {} }),
}))
vi.mock("../../../hooks/use-merchant-normalization", () => ({ useMerchantNormalization: () => ({ normalize: (s: string) => s }) }))
vi.mock("../../../hooks/use-transactions", () => ({ useDescriptionSuggestions: () => ({ data: [] }) }))

const at = new Date(2026, 9, 1)
const account = { id: "a1", name: "Main Checking", currency: "EUR", isArchived: false } as Account
const tx: Transaction = {
  id: "t1", userId: "u1", accountId: "a1", type: "expense", amount: 60, currency: "EUR", categoryId: null,
  description: "Lumen Srl market", rawDescription: null, date: at, notes: null, tagIds: [],
  transferToAccountId: null, linkedTransactionId: null, isRecurring: false, splits: [],
  attachments: [], status: "cleared", importHash: null, excludeFromReports: false, createdAt: at, updatedAt: at,
}

function renderDialog(props: Partial<React.ComponentProps<typeof TransactionFormDialog>>) {
  render(
    <TransactionFormDialog open onOpenChange={() => {}} accounts={[account]} categories={[]} onSubmit={() => {}} isPending={false} {...props} />,
  )
}

describe("TransactionFormDialog's Delete", () => {
  it("is in the footer of an edit, and hands over the transaction being edited", () => {
    const onDelete = vi.fn()
    renderDialog({ transaction: tx, onDelete })
    fireEvent.click(screen.getByRole("button", { name: "Delete" }))
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(tx)
  })

  it.each([
    ["adding", { transaction: null, onDelete: () => {} }],
    ["the caller cannot delete", { transaction: tx }],
  ])("is not there when %s", (_, props) => {
    renderDialog(props)
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull()
  })
})

describe("TransactionFormDialog's opening account", () => {
  const savings = { id: "a2", name: "Rainy Day Savings", currency: "EUR", isArchived: false } as Account
  const closed = { id: "a3", name: "Closed Card", currency: "EUR", isArchived: true } as Account
  const opensOn = (defaultAccountId: string | undefined) => {
    renderDialog({ accounts: [account, savings, closed], defaultAccountId })
    return screen.getAllByRole("combobox").map((c) => c.textContent).join("|")
  }

  it("is the first open account without a default", () => {
    expect(opensOn(undefined)).toContain("Main Checking")
  })

  it("is the account whose page it was opened from", () => {
    const text = opensOn("a2")
    expect(text).toContain("Rainy Day Savings")
    expect(text).not.toContain("Main Checking")
  })

  it("is not an archived account, which cannot take a transaction", () => {
    expect(opensOn("a3")).toContain("Main Checking")
  })
})

describe("TransactionFormDialog's split check", () => {
  const categories = [{ id: "c1", userId: null, name: "Groceries", icon: "x", color: "#000", group: "food" }] as unknown as Category[]
  const TOTAL = "The splits must add up to the amount."
  const ROW = "Each row needs a category and an amount above zero."
  const row = (id: string, amount: number, categoryId = "c1") => ({ id, categoryId, amount })
  const submit = () => fireEvent.submit(screen.getByRole("button", { name: /Save Changes|Add Transaction/ }).closest("form")!)

  it.each([
    ["90 split as 30", 90, [row("s1", 30)], TOTAL],
    ["80 split on 50", 50, [row("s1", 80)], TOTAL],
    ["a row with no category", 90, [row("s1", 30), row("s2", 60, "")], ROW],
    ["a row of zero", 90, [row("s1", 90), row("s2", 0)], ROW],
  ])("refuses an edit: %s", async (_, amount, splits, message) => {
    const onSubmit = vi.fn()
    renderDialog({ transaction: { ...tx, amount, splits }, categories, onSubmit })
    submit()
    expect(await screen.findByRole("alert")).toHaveTextContent(message)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it.each([
    ["30 + 60", [row("s1", 30), row("s2", 60)]],
    ["a 0.004 rounding difference", [row("s1", 30), row("s2", 59.996)]],
  ])("saves an edit: %s", async (_, splits) => {
    const onSubmit = vi.fn()
    renderDialog({ transaction: { ...tx, amount: 90, splits }, categories, onSubmit })
    submit()
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    expect(onSubmit.mock.calls[0][0].splits).toEqual(splits)
  })

  it("refuses a new one until the row has a category and adds up, then saves it", async () => {
    const onSubmit = vi.fn()
    renderDialog({ categories, onSubmit })
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "90" } })
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Lumen Srl market" } })
    fireEvent.click(screen.getByRole("button", { name: "Split" }))
    fireEvent.click(screen.getByRole("button", { name: "Add Split" }))
    const rowAmount = () => screen.getAllByPlaceholderText("0.00")[1]
    submit()
    expect(await screen.findByRole("alert")).toHaveTextContent(ROW)

    fireEvent.click(screen.getByText("Select category..."))
    fireEvent.click(screen.getByRole("option", { name: /Groceries/ }))
    fireEvent.change(rowAmount(), { target: { value: "30" } })
    submit()
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(TOTAL))
    expect(onSubmit).not.toHaveBeenCalled()

    fireEvent.change(rowAmount(), { target: { value: "90" } })
    expect(screen.queryByRole("alert")).toBeNull()
    submit()
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    expect(onSubmit.mock.calls[0][0].splits).toMatchObject([{ categoryId: "c1", amount: 90 }])
  })

  it("saves no splits on a transfer, and does not check the ones left behind", async () => {
    const onSubmit = vi.fn()
    const savings = { ...account, id: "a2", name: "Rainy Day Savings" }
    renderDialog({ accounts: [account, savings], transaction: { ...tx, type: "transfer", transferToAccountId: "a2", splits: [row("s1", 30)] }, onSubmit })
    submit()
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
    expect(onSubmit.mock.calls[0][0].splits).toEqual([])
  })
})
