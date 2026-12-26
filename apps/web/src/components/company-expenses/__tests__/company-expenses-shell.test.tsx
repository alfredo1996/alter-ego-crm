/**
 * The Costs page over a fixed clock (8 Oct 2026) and made-up data: Main Bank, a
 * Google estimate paid in October, a supplier invoice half paid, a fridge on the
 * owner's card and a loan. The maths is lib/__tests__/cash-book.test.ts; this
 * checks the figures are labelled and each dialog writes what it says.
 */
import { readFileSync } from "node:fs"

import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { strToU8, zipSync } from "fflate"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { clearHandover, handOver, newFill, takeHandover } from "@/hooks/use-company-files"
import { parseFatturaPA } from "@/lib/fattura-pa"


import { CompanyExpensesShell } from "../company-expenses-shell"

import type * as Modules from "@/modules"
import type { Assignment, Client, Collaborator, CompanyAccount, CompanyExpense, CompanyLoan, CompanyMovement, Engagement } from "@/types"

const at = new Date(2026, 4, 1)
const d = (day: string) => new Date(`${day}T00:00:00`)

const MAIN: CompanyAccount = {
  id: "main", userId: "u1", name: "Main Bank", openingBalance: 1000, openingDate: d("2026-09-01"), statementBalance: null,
  statementDate: null, importRef: null, createdAt: at, updatedAt: at,
}
const cost = (o: Partial<CompanyExpense> & Pick<CompanyExpense, "id" | "description" | "amount">): CompanyExpense => ({
  userId: "u1", category: "other", date: d("2026-10-05"), isRecurring: false, recurrenceMonths: null, notes: null,
  accountId: null, paidByOwner: false, vat: 0, documentRef: null, project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const GOOGLE = cost({ id: "google", description: "Google Workspace", category: "software", amount: 12, vat: null, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-01") })
const PAID = cost({ id: "oct", description: "Google, October", category: "software", amount: 12, vat: 2.64, accountId: "main", recurringExpenseId: "google" })
const BILL = cost({ id: "bill", description: "Renovation", amount: 12000, documentRef: "FPR 40/26", project: "Flat Rental", date: d("2026-10-03") })
const FRIDGE = cost({ id: "fridge", description: "Fridge", category: "office_supplies", amount: 480, paidByOwner: true })
const LOAN: CompanyLoan = {
  id: "l1", userId: "u1", description: "Shareholder loan", direction: "to_company", amount: 5000, date: d("2026-10-02"),
  notes: null, accountId: "main", dateEstimated: false, importRef: null, createdAt: at, updatedAt: at,
}
const PAYMENT: CompanyMovement = {
  id: "m1", userId: "u1", kind: "supplier_payment", direction: "out", amount: 5000, date: d("2026-10-07"), accountId: "main",
  toAccountId: null, expenseId: "bill", description: "Payment", documentRef: null, project: null, counterparty: null, notes: null,
  dateEstimated: false, importRef: null, createdAt: at, updatedAt: at,
}

const collaborator = (o: Partial<Collaborator> & Pick<Collaborator, "id" | "name">): Collaborator => ({
  userId: "u1", type: "company", notes: null, isActive: true, fee: { amount: 2400, from: "2026-01", until: null, changes: [] },
  createdAt: at, updatedAt: at, ...o,
})
const VERDI = collaborator({ id: "verdi", name: "Studio Verdi" })
const GIULIA = collaborator({ id: "giulia", name: "Giulia Neri", type: "freelancer", fee: null })
const OLD = collaborator({ id: "old", name: "Old Co", isActive: false })
const CONTRACT = { id: "e1", userId: "u1", clientId: "nw", name: "Product Graph", dailyRate: 520 } as Engagement
const NORDWIND = { id: "nw", userId: "u1", name: "Nordwind" } as Client
const GIULIA_ON_E1 = {
  id: "a1", userId: "u1", collaboratorId: "giulia", engagementId: "e1", dailyRate: 320, from: "2026-09", until: null,
  defaultDays: 4, monthDays: {}, createdAt: at, updatedAt: at,
} as Assignment

const DATA: Record<string, unknown> = {}
const createCompanyExpense = vi.fn()
const createClient = vi.fn()
const createCompanyLoan = vi.fn()
const updateCompanyExpense = vi.fn()
// The row's files change as the row is: the change function runs on the files of the stored row.
const changeFiles = vi.fn(async (_u: string, _target: string, id: string, change: (f: unknown[]) => unknown[]) => {
  const before = ((DATA.getCompanyExpenses as { id: string; files: unknown[] }[]).find((e) => e.id === id)?.files ?? []) as unknown[]
  return { before, after: change(before) }
})
const WRITES: Record<string, unknown> = { createCompanyExpense, createCompanyLoan, updateCompanyExpense, changeFiles, createClient }
const upload = vi.fn()
const removeFile = vi.fn()
const download = vi.fn()
vi.mock("@/modules", async (actual) => {
  const real = await actual<typeof Modules>()
  return { ...real, isModuleOn: (id: Parameters<typeof real.isModuleOn>[0]) => id === "rent" || id === "consulting" || real.isModuleOn(id) }
})
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy({}, { get: (_db, method) => WRITES[String(method)] ?? (() => Promise.resolve(DATA[String(method)] ?? [])) }),
    files: { upload, remove: removeFile, download },
  }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 9, 8, 12)))
afterAll(() => vi.useRealTimers())
beforeEach(() => {
  Object.assign(DATA, {
    getCompanyAccounts: [MAIN],
    getCompanyExpenses: [GOOGLE, PAID, BILL, FRIDGE],
    getCompanyLoans: [LOAN],
    getCompanyMovements: [PAYMENT],
    getCollaborators: [VERDI, GIULIA, OLD],
    getAssignments: [GIULIA_ON_E1],
    getEngagements: [CONTRACT],
    getClients: [NORDWIND],
    getTenants: [{ id: "t1", firstName: "Marco", surname: "Gallo" }],
    getLeases: [{ id: "l1", tenantId: "t1", property: "Via Aurora 7", room: "Room 4", startDate: "2026-09-01", endDate: "2027-08-31" }],
  })
  localStorage.clear()
  createCompanyExpense.mockReset().mockResolvedValue({ id: "new" })
  createClient.mockReset()
  delete WRITES.getClients
  createCompanyLoan.mockReset().mockResolvedValue({ id: "new" })
  updateCompanyExpense.mockReset().mockResolvedValue({ id: "edited" })
  changeFiles.mockClear()
  upload.mockReset()
  removeFile.mockReset().mockResolvedValue(undefined)
  download.mockReset()
})

async function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CompanyExpensesShell />
      <Toaster />
    </QueryClientProvider>,
  )
  await screen.findByRole("heading", { name: "Costs", level: 1, hidden: true })
}

/** Radix Select by keyboard: jsdom has no pointer capture. */
async function pick(scope: HTMLElement, label: string, option: string) {
  fireEvent.keyDown(within(scope).getByRole("combobox", { name: label }), { key: "Enter" })
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
}

// A StatCard: its label, value and detail are siblings under one parent.
const tile = (label: string) => within(screen.getByRole("region", { name: "Summary" })).getByText(label).parentElement!

describe("CompanyExpensesShell", () => {
  it("labels each figure and says how each cost was paid", async () => {
    await show()
    // 12 + 12,000 + 480: the estimate is no cost paid.
    expect(tile("One-Off Costs")).toHaveTextContent("€12,492.00")
    // 12 × 12 + the bill and the fridge; October's Google payment is inside its estimate.
    expect(tile("Annualized")).toHaveTextContent("€12,624.00")
    expect(tile("You Owe Suppliers")).toHaveTextContent("€7,000.00")
    expect(tile("SRL Owes You")).toHaveTextContent("€5,480.00")
    // jsdom has both layouts: the table is the wide one, the cards the phone's.
    const row = (name: string) => within(screen.getByRole("table")).getByText(name, { selector: "span.font-medium" }).closest("tr")!
    // The estimate is a card above the table, no row in it.
    expect(within(screen.getByRole("table")).queryByText("Google Workspace")).not.toBeInTheDocument()
    const recurring = within(screen.getByRole("region", { name: "Recurring" }))
    expect(recurring.getAllByRole("heading", { name: "Google Workspace" })[0]).toBeInTheDocument()
    expect(recurring.getByText("Every month · since Jan 2026")).toBeInTheDocument()
    // October's payment is on file: paid for the month, next one in November.
    expect(recurring.getByText("Paid for Oct")).toBeInTheDocument()
    expect(recurring.getByText("Next payment").nextSibling).toHaveTextContent("5 Nov 2026")
    expect(row("Google, October")).toHaveTextContent("Pays: Google Workspace")
    expect(row("Google, October")).toHaveTextContent("Main Bank")
    expect(row("Google, October")).toHaveTextContent("+ VAT €2.64")
    expect(row("Renovation")).toHaveTextContent("Owed €7,000.00")
    expect(row("Renovation")).toHaveTextContent("FPR 40/26")
    expect(row("Renovation")).toHaveTextContent("€5,000.00 paid on 07/10")
    expect(row("Fridge")).toHaveTextContent("Your card")
    // A month is a row group with its subtotal: 12 + 12,000 + 480 net.
    expect(within(screen.getByRole("table")).getByRole("rowgroup", { name: /October 2026/ })).toBeInTheDocument()
    expect(within(screen.getByRole("table")).getByText(/October 2026/).closest("tr")).toHaveTextContent("€12,492.00")
    // On a phone each cost is a card that still says how it was paid.
    const card = screen.getAllByText("Renovation", { selector: "span.font-medium" }).map((el) => el.closest("li")).find(Boolean)!
    expect(card).toHaveTextContent("Owed €7,000.00")
  })

  it("filters the costs by search and by how they were paid, and clears the filters", async () => {
    await show()
    const table = within(screen.getByRole("table"))
    fireEvent.change(screen.getAllByRole("searchbox", { name: "Search costs" })[0], { target: { value: "fpr 40" } })
    expect(table.getByText("Renovation")).toBeInTheDocument()
    expect(table.queryByText("Fridge")).not.toBeInTheDocument()
    fireEvent.change(screen.getAllByRole("searchbox", { name: "Search costs" })[0], { target: { value: "zzz" } })
    fireEvent.click(await screen.findByRole("button", { name: "Show All" }))
    expect(within(screen.getByRole("table")).getByText("Fridge")).toBeInTheDocument()
    await pick(screen.getAllByRole("combobox", { name: "Paid From" })[0].parentElement!, "Paid From", "Your card")
    expect(within(screen.getByRole("table")).queryByText("Renovation")).not.toBeInTheDocument()
    expect(within(screen.getByRole("table")).getByText("Fridge")).toBeInTheDocument()
  })

  it("keeps its filters in the address, the defaults out of it, so Back finds the same list", async () => {
    await show()
    const combo = (label: string) => screen.getAllByRole("combobox", { name: label })[0]
    const choose = (label: string, option: string) => pick(combo(label).parentElement!, label, option)
    await choose("Category", "Other")
    await choose("Cost Centre", "Flat Rental")
    await choose("Paid From", "Your card")
    expect(window.location.search).toBe("?category=other&centre=Flat+Rental&paid=owner")
    cleanup()
    await show()
    expect(combo("Category")).toHaveTextContent("Other")
    expect(combo("Cost Centre")).toHaveTextContent("Flat Rental")
    expect(combo("Paid From")).toHaveTextContent("Your card")
    fireEvent.change(screen.getAllByRole("searchbox", { name: "Search costs" })[0], { target: { value: "zzz" } })
    fireEvent.click(await screen.findByRole("button", { name: "Show All" }))
    expect(window.location.search).toBe("")
    expect(combo("Category")).toHaveTextContent("Category: All")
  })

  it("reads a filter it does not know as none", async () => {
    window.history.replaceState(null, "", "/costs?category=nope&centre=nope&paid=nope")
    await show()
    expect(screen.getAllByRole("combobox", { name: "Category" })[0]).toHaveTextContent("Category: All")
    expect(screen.getAllByRole("combobox", { name: "Paid From" })[0]).toHaveTextContent("Paid From: All")
    expect(within(screen.getByRole("table")).getByText("Fridge")).toBeInTheDocument()
  })

  it("drops a filter from the address once its last cost is gone, so the next such cost does not filter by itself", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const page = () => render(
      <QueryClientProvider client={qc}>
        <CompanyExpensesShell />
      </QueryClientProvider>,
    )
    window.history.replaceState(null, "", "/costs?category=office_supplies&centre=Flat+Rental&paid=owner")
    page()
    await waitFor(() => expect(screen.getByRole("heading", { name: "Costs", level: 1 })).toBeInTheDocument())
    DATA.getCompanyExpenses = [GOOGLE, PAID]
    await act(() => qc.invalidateQueries())
    await waitFor(() => expect(window.location.search).toBe(""))
    // A cached list from before the cost was added must not drop the filter a link brings, before the refetch lands.
    cleanup()
    DATA.getCompanyExpenses = [GOOGLE, PAID, FRIDGE]
    window.history.replaceState(null, "", "/costs?category=office_supplies")
    page()
    await waitFor(() => expect(screen.getAllByRole("combobox", { name: "Category" })[0]).toHaveTextContent("Office Supplies"))
    expect(window.location.search).toBe("?category=office_supplies")
  })

  it("adds a cost paid with the owner's card, with its VAT and cost centre", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    const dialog = await screen.findByRole("dialog", { name: "New Cost" })
    // The amount and its VAT straight after the description: Amount was the sixth field, off a phone's screen.
    const fields = [...dialog.querySelectorAll("label")].map((l) => l.textContent)
    expect(fields.slice(0, 4)).toEqual(["Description", "Amount Before VAT", "VAT (€)", "Category"])
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Printer" } })
    await pick(dialog, "Paid From", "Owner's Personal Card")
    expect(within(dialog).getByText(/^Paid with your own card: the SRL owes it to you/)).toBeInTheDocument()
    // Recurring is for an estimate, never for a cost paid.
    expect(within(dialog).queryByText("Recurring Estimate")).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText("Amount Before VAT"), { target: { value: "100" } })
    fireEvent.change(within(dialog).getByLabelText("VAT (€)"), { target: { value: "22" } })
    expect(within(dialog).getByText("Total paid:")).toHaveTextContent("€122.00")
    fireEvent.change(within(dialog).getByLabelText("Cost Centre (optional)"), { target: { value: "Flat Rental" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", {
        description: "Printer", category: "other", amount: 100, vat: 22, date: d("2026-10-08"), isRecurring: false,
        recurrenceMonths: null, accountId: null, paidByOwner: true, recurringExpenseId: null, documentRef: null,
        project: "Flat Rental", notes: null, collaboratorId: null, engagementId: null, forMonth: null,
      }),
    )
    expect(await screen.findByText("Added: Printer, €122.00 on your card: the SRL owes it to you.")).toBeInTheDocument()
  })

  it("records a payment of an estimate, and a refund into an account", async () => {
    await show()
    fireEvent.click(screen.getAllByRole("button", { name: "Record Payment of Google Workspace" })[0])
    let dialog = await screen.findByRole("dialog", { name: "Record Payment" })
    expect(within(dialog).getByLabelText("Description")).toHaveValue("Google Workspace")
    expect(within(dialog).getByRole("combobox", { name: "Pays Recurring Cost" })).toHaveTextContent("Google Workspace")
    expect(within(dialog).getByText('The Plan counts this cost instead of "Google Workspace" in October 2026.')).toBeInTheDocument()
    // The one account is the default.
    expect(within(dialog).getByRole("combobox", { name: "Paid From" })).toHaveTextContent("Main Bank")
    fireEvent.click(within(dialog).getByRole("button", { name: "Record Payment" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({
        description: "Google Workspace", amount: 12, vat: 0, accountId: "main", recurringExpenseId: "google", isRecurring: false,
      })),
    )
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())

    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    dialog = await screen.findByRole("dialog", { name: "New Cost" })
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Returned chair" } })
    fireEvent.click(within(dialog).getByRole("switch", { name: /Refund/ }))
    fireEvent.change(within(dialog).getByLabelText("Amount Refunded"), { target: { value: "50" } })
    fireEvent.change(within(dialog).getByLabelText("VAT (€)"), { target: { value: "11" } })
    expect(within(dialog).getByText("Total refunded:")).toHaveTextContent("€61.00")
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenLastCalledWith("u1", expect.objectContaining({ amount: -50, vat: -11, accountId: "main" })),
    )
  })

  it("saves a rent offset with its lease and month", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    const dialog = await screen.findByRole("dialog", { name: "New Cost" })
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Room during the works" } })
    fireEvent.change(within(dialog).getByLabelText("Amount Before VAT"), { target: { value: "520" } })
    expect(within(dialog).queryByRole("heading", { name: "Rent Offset" })).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText("Cost Centre (optional)"), { target: { value: "Via Aurora 7" } })
    expect(await within(dialog).findByRole("heading", { name: "Rent Offset" })).toBeInTheDocument()
    await pick(dialog, "Lease (optional)", "Marco Gallo · Room 4 · Sep 2026 – Aug 2027")
    await waitFor(() => expect(within(dialog).getByRole("combobox", { name: "For Month" })).toHaveTextContent("October 2026"))
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ amount: 520, project: "Via Aurora 7", leaseId: "l1", forMonth: "2026-10", collaboratorId: null })),
    )
  })

  it("adds a recurring cost as an estimate, paid by nothing", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Recurring Cost" }))
    const dialog = await screen.findByRole("dialog", { name: "New Recurring Cost" })
    expect(within(dialog).queryByRole("combobox", { name: "Paid From" })).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Accountant" } })
    fireEvent.change(within(dialog).getByLabelText("Amount Each Time"), { target: { value: "300" } })
    fireEvent.change(within(dialog).getByLabelText("Every (Months)"), { target: { value: "3" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Recurring Cost" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({
        description: "Accountant", amount: 300, isRecurring: true, recurrenceMonths: 3, accountId: null, paidByOwner: false,
        recurringExpenseId: null,
      })),
    )
  })

  it("dates a shareholder loan on an account, and warns when a repayment exceeds what is owed", async () => {
    await show()
    const panel = within(screen.getByRole("region", { name: "Shareholder Loan" }))
    expect(screen.queryByText(/withdraw/i)).not.toBeInTheDocument()
    expect(panel.getByText("Lent to the SRL").nextSibling).toHaveTextContent("€5,000.00")
    expect(panel.getByText("Paid With Your Card").nextSibling).toHaveTextContent("€480.00")
    expect(panel.getByText("Paid Back to You").nextSibling).toHaveTextContent("€0.00")

    // The history: the loan and the fridge on the card, each with what the SRL owed you after it.
    expect(panel.getByText("Fridge").closest("li")).toHaveTextContent("Owes you €5,480.00")
    expect(panel.getByText("Shareholder loan").closest("li")).toHaveTextContent("Owes you €5,000.00")
    fireEvent.click(panel.getByRole("button", { name: "Repay Shareholder Loan" }))
    const dialog = await screen.findByRole("dialog", { name: "Repay Shareholder Loan" })
    expect(within(dialog).getByRole("combobox", { name: "From Account" })).toHaveTextContent("Main Bank")
    fireEvent.change(within(dialog).getByLabelText("Amount"), { target: { value: "6000" } })
    expect(within(dialog).getByRole("status")).toHaveTextContent(/^More than the SRL owes you \(€5,480.00\)/)
    fireEvent.change(within(dialog).getByLabelText("Amount"), { target: { value: "480" } })
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-10-06" } })
    expect(within(dialog).getByRole("status")).toHaveTextContent("The SRL owes you €5,480.00 now, €5,000.00 after this.")
    fireEvent.click(within(dialog).getByRole("button", { name: "Record Repayment" }))
    await waitFor(() =>
      expect(createCompanyLoan).toHaveBeenCalledWith("u1", {
        direction: "from_company", amount: 480, date: d("2026-10-06"), accountId: "main",
        description: "Shareholder loan repayment", notes: null,
      }),
    )
  })

  it("keeps a supplier invoice with payments Not Paid Yet, with its document", async () => {
    await show()
    fireEvent.click(screen.getAllByRole("button", { name: "Edit Renovation" })[0])
    const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
    const paidFrom = within(dialog).getByRole("combobox", { name: "Paid From" })
    expect(paidFrom).toHaveTextContent("Not Paid Yet")
    expect(paidFrom).toBeDisabled()
    expect(within(dialog).getByText(/^Paid in the Cash Book by Supplier Invoice Payments: delete those payments/)).toBeInTheDocument()
    expect(within(dialog).queryByText("Recurring Estimate")).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText("Document"), { target: { value: "" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
    expect(await within(dialog).findByText("Its payments in the Cash Book name this number: keep it.")).toBeInTheDocument()
    expect(updateCompanyExpense).not.toHaveBeenCalled()
  })

  it("asks for the document number on a one-off cost not paid yet, and only there", async () => {
    const needed = "Enter the document number, so the cost shows in You Owe Suppliers. Paid already? Change Paid From."
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    const dialog = await screen.findByRole("dialog", { name: "New Cost" })
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Plumbing" } })
    fireEvent.change(within(dialog).getByLabelText("Amount Before VAT"), { target: { value: "50" } })
    expect(within(dialog).getByLabelText("Document (optional)")).toBeInTheDocument()
    await pick(dialog, "Paid From", "Not Paid Yet")
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
    expect(await within(dialog).findByText(needed)).toBeInTheDocument()
    expect(createCompanyExpense).not.toHaveBeenCalled()
    fireEvent.change(within(dialog).getByLabelText("Document"), { target: { value: "PL 7" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ accountId: null, documentRef: "PL 7" })))
  })

  it.each([
    ["paid with the owner's card", async (dialog: HTMLElement) => pick(dialog, "Paid From", "Owner's Personal Card")],
    ["recurring", async (dialog: HTMLElement) => void fireEvent.click(within(dialog).getByRole("switch"))],
  ])("asks no document number on a cost %s", async (_, choose) => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    const dialog = await screen.findByRole("dialog", { name: "New Cost" })
    await choose(dialog)
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Hosting" } })
    fireEvent.change(within(dialog).getByLabelText(/^Amount/), { target: { value: "50" } })
    fireEvent.click(within(dialog).getByRole("button", { name: /^Add (Recurring )?Cost$/ }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ documentRef: null })))
  })

  it("asks no document number while there is no company account to have paid it", async () => {
    DATA.getCompanyAccounts = []
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    const dialog = await screen.findByRole("dialog", { name: "New Cost" })
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Bank stamp duty" } })
    fireEvent.change(within(dialog).getByLabelText("Amount Before VAT"), { target: { value: "50" } })
    expect(within(dialog).getByLabelText("Document (optional)")).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ accountId: null, documentRef: null })))
    expect(await screen.findByText("Added: Bank stamp duty, €50.00 in the Plan.")).toBeInTheDocument()
  })

  it("saves an edit of a cost stored as not paid with no document, without asking for one", async () => {
    DATA.getCompanyExpenses = [cost({ id: "duty", description: "Bank stamp duty", amount: 50 })]
    await show()
    fireEvent.click(screen.getAllByRole("button", { name: "Edit Bank stamp duty" })[0])
    const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
    expect(within(dialog).getByLabelText("Document (optional)")).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText("Notes (optional)"), { target: { value: "2025" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
    await waitFor(() => expect(updateCompanyExpense).toHaveBeenCalledWith("u1", "duty", expect.objectContaining({ notes: "2025", documentRef: null })))
  })

  it("asks for the document number when an edit turns a paid cost into Not Paid Yet", async () => {
    DATA.getCompanyExpenses = [cost({ id: "chair", description: "Chair", amount: 50, accountId: "main" })]
    await show()
    fireEvent.click(screen.getAllByRole("button", { name: "Edit Chair" })[0])
    const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
    await pick(dialog, "Paid From", "Not Paid Yet")
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
    expect(await within(dialog).findByText(/^Enter the document number/)).toBeInTheDocument()
    expect(updateCompanyExpense).not.toHaveBeenCalled()
  })

  it.each([
    ["cost", "Delete Fridge", "deleteCompanyExpense", "Deleted: Fridge."],
    ["loan", /^Delete .*Shareholder loan/, "deleteCompanyLoan", "Deleted: Shareholder loan."],
  ])("says so after deleting a %s", async (_, button, method, said) => {
    WRITES[method] = vi.fn().mockResolvedValue(undefined)
    await show()
    fireEvent.click(screen.getAllByRole("button", { name: button })[0])
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }))
    expect(await screen.findByText(said)).toBeInTheDocument()
    delete WRITES[method]
  })

  it("opens a cost from its table row, and not from the row's bin", async () => {
    await show()
    const row = within(screen.getByRole("table")).getByText("Fridge").closest("tr")!
    fireEvent.click(within(row).getByRole("button", { name: "Delete Fridge" }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("dialog", { name: "Edit Cost" })).not.toBeInTheDocument()
    fireEvent.click(within(row).getByText("Fridge"))
    const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
    expect(within(dialog).getByLabelText("Description")).toHaveValue("Fridge")
  })

  it("never links a refund to a recurring cost", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    const dialog = await screen.findByRole("dialog", { name: "New Cost" })
    await pick(dialog, "Category", "Software & Tools")
    fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Google refund" } })
    // A payment would take the Google estimate...
    expect(within(dialog).getByRole("combobox", { name: "Pays Recurring Cost" })).toHaveTextContent("Google Workspace")
    // ...a refund pays nothing.
    fireEvent.click(within(dialog).getByRole("switch", { name: /Refund/ }))
    expect(within(dialog).queryByRole("combobox", { name: "Pays Recurring Cost" })).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText("Amount Refunded"), { target: { value: "20" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ amount: -20, accountId: "main", recurringExpenseId: null })),
    )
  })

  it("annualizes an estimate at the price in force, and not one that has ended", async () => {
    const accountant = cost({
      id: "acc", description: "Accountant", amount: 1200, isRecurring: true, recurrenceMonths: 3, date: d("2026-01-15"),
      countedWhenPaid: true, priceChanges: [{ from: "2026-07", amount: 1350 }],
    })
    const desk = cost({ id: "desk", description: "Coworking Desk", amount: 350, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-03"), endMonth: "2026-06" })
    DATA.getCompanyExpenses = [accountant, desk]
    await show()
    expect(tile("Annualized")).toHaveTextContent("€5,400.00")
  })

  it("draws the recurring cards: what is paid each time, when, the price change and the end; a stored yearly one as a share", async () => {
    const accountant = cost({
      id: "acc", description: "Accountant", amount: 1200, isRecurring: true, recurrenceMonths: 3, date: d("2026-01-15"),
      countedWhenPaid: true, priceChanges: [{ from: "2026-07", amount: 1350 }], endMonth: "2027-12",
    })
    const hosting = cost({ id: "host", description: "Hosting", amount: 480, isRecurring: true, recurrenceMonths: 12, date: d("2026-02-20") })
    const desk = cost({ id: "desk", description: "Coworking Desk", amount: 350, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-03"), endMonth: "2026-06" })
    DATA.getCompanyExpenses = [accountant, hosting, desk]
    await show()
    const card = (name: string) => screen.getAllByRole("article", { name }).at(-1)!
    expect(within(card("Accountant")).getByText("€1,350.00")).toBeInTheDocument()
    expect(within(card("Accountant")).getByText("every 3 months · about €450.00 a month")).toBeInTheDocument()
    expect(within(card("Accountant")).getByText("Pays in Jan, Apr, Jul, Oct")).toBeInTheDocument()
    expect(within(card("Accountant")).getByText("Price €1,350.00 since Jul 2026")).toBeInTheDocument()
    expect(within(card("Accountant")).getByText("Ends after Dec 2027")).toBeInTheDocument()
    expect(within(card("Hosting")).getByText("€40.00")).toBeInTheDocument()
    expect(within(card("Hosting")).getByText(/Counted as a share every month\. Edit it to count the full €480\.00/)).toBeInTheDocument()
    expect(within(card("Coworking Desk")).getByText("Ended")).toBeInTheDocument()
    expect(within(card("Coworking Desk")).getByText("Ended after Jun 2026")).toBeInTheDocument()
  })

  it("heads the recurring costs with the ones still running and an average, and says the last payment is made", async () => {
    const accountant = cost({
      id: "acc", description: "Accountant", amount: 1200, isRecurring: true, recurrenceMonths: 3, date: d("2026-02-10"),
      countedWhenPaid: true, endMonth: "2026-10",
    })
    const desk = cost({ id: "desk", description: "Coworking Desk", amount: 350, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-03"), endMonth: "2026-06" })
    DATA.getCompanyExpenses = [accountant, desk]
    await show()
    const recurring = within(screen.getByRole("region", { name: "Recurring" }))
    expect(recurring.getByText("1 cost · About €400.00 a month, net of VAT")).toBeInTheDocument()
    const card = (name: string) => screen.getAllByRole("article", { name }).at(-1)!
    // October is its end month: not ended, and the next payment (November) would fall after it.
    expect(within(card("Accountant")).getByText("Ends after Oct 2026")).toBeInTheDocument()
    expect(within(card("Accountant")).getByText("No more payments")).toBeInTheDocument()
    expect(within(card("Accountant")).queryByText("Ended")).not.toBeInTheDocument()
    expect(within(card("Accountant")).queryByText("Next payment")).not.toBeInTheDocument()
    // Ended: said once.
    expect(within(card("Coworking Desk")).getAllByText(/Ended after Jun 2026|Ends after Jun 2026/)).toHaveLength(1)
  })

  it("counts a payment whose estimate was deleted, and drops the link on save", async () => {
    DATA.getCompanyExpenses = [PAID, BILL, FRIDGE]
    await show()
    // 12 + 12,000 + 480: no estimate holds October's Google payment any more.
    expect(tile("Annualized")).toHaveTextContent("€12,492.00")
    fireEvent.click(screen.getAllByRole("button", { name: "Edit Google, October" })[0])
    const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
    await waitFor(() =>
      expect(updateCompanyExpense).toHaveBeenCalledWith("u1", "oct", expect.objectContaining({ recurringExpenseId: null, accountId: "main" })),
    )
  })

  it("warns when the SRL has paid the owner more than it owed", async () => {
    DATA.getCompanyLoans = [{ ...LOAN, direction: "from_company", amount: 600 }]
    await show()
    expect(screen.getAllByText("The SRL has paid you €120.00 more than it owed. Check the repayments.")[0]).toBeInTheDocument()
  })

  it("folds months beyond three until Show is clicked, and labels the old payment a recurring cost is due from", async () => {
    const months = ["2026-09-10", "2026-08-10", "2026-07-10", "2026-06-10"]
    DATA.getCompanyExpenses = [
      GOOGLE,
      BILL,
      ...months.map((day) => cost({ id: `c${day}`, description: `Cost ${day}`, amount: 10, date: d(day) })),
    ]
    await show()
    const table = () => within(screen.getByRole("table"))
    expect(table().getByText("Cost 2026-08-10")).toBeInTheDocument()
    expect(table().queryByText("Cost 2026-06-10")).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole("button", { name: "Show Jun 2026 to Jul 2026 · 2 costs" })[0])
    expect(table().getByText("Cost 2026-06-10")).toBeInTheDocument()
    // Never paid, started in January: the estimate says it was due, not that it is next.
    expect(within(screen.getByRole("region", { name: "Recurring" })).getAllByText("Was due").length).toBeGreaterThan(0)
  })

  describe("a collaborator's invoice", () => {
    const openNewCost = async () => {
      await show()
      fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
      return screen.findByRole("dialog", { name: "New Cost" })
    }

    it("picking a collaborator sets the category and reveals Contract and For Month", async () => {
      const dialog = await openNewCost()
      expect(within(dialog).queryByRole("combobox", { name: "Contract" })).not.toBeInTheDocument()
      await pick(dialog, "Collaborator", "Studio Verdi")
      expect(within(dialog).getByRole("combobox", { name: "Category" })).toHaveTextContent("Collaborators")
      // No contract of theirs: a fixed fee.
      expect(within(dialog).getByRole("combobox", { name: "Contract" })).toHaveTextContent("None, fixed fee")
      expect(within(dialog).getByLabelText("For Month")).toHaveValue("2026-10")
      expect(within(dialog).getByText("The month of work it pays: Quarters and the Collaborators page compare it with October's plan, €2,400.")).toBeInTheDocument()
    })

    it("picks the contract for a collaborator on exactly one, and offers only theirs", async () => {
      const dialog = await openNewCost()
      await pick(dialog, "Collaborator", "Giulia Neri")
      expect(within(dialog).getByRole("combobox", { name: "Contract" })).toHaveTextContent("Nordwind · Product Graph")
      fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Contract" }), { key: "Enter" })
      expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["None, fixed fee", "Nordwind · Product Graph"])
    })

    it("opens New Cost filled in from a Collaborators page link to a missing month", async () => {
      window.history.replaceState(null, "", "/costs?collaborator=verdi&month=2026-09&amount=2400")
      await show()
      const dialog = await screen.findByRole("dialog", { name: "New Cost" })
      await waitFor(() => expect(within(dialog).getByRole("combobox", { name: "Collaborator" })).toHaveTextContent("Studio Verdi"))
      expect(within(dialog).getByRole("combobox", { name: "Category" })).toHaveTextContent("Collaborators")
      // Not the date's month (October): the link's.
      expect(within(dialog).getByLabelText("For Month")).toHaveValue("2026-09")
      expect(within(dialog).getByLabelText("Amount Before VAT")).toHaveValue(2400)
      expect(window.location.search).toBe("")
    })

    it("fills the contract of a linked collaborator who is on exactly one", async () => {
      window.history.replaceState(null, "", "/costs?collaborator=giulia&month=2026-09&amount=1280")
      await show()
      const dialog = await screen.findByRole("dialog", { name: "New Cost" })
      await waitFor(() => expect(within(dialog).getByRole("combobox", { name: "Contract" })).toHaveTextContent("Nordwind · Product Graph"))
    })

    it("leaves a collaborator picked before the assignments arrive without the linked one's contract", async () => {
      let arrive = (_: Assignment[]) => {}
      DATA.getAssignments = new Promise<Assignment[]>((resolve) => (arrive = resolve))
      window.history.replaceState(null, "", "/costs?collaborator=giulia&month=2026-09&amount=1280")
      await show()
      const dialog = await screen.findByRole("dialog", { name: "New Cost" })
      await pick(dialog, "Collaborator", "Studio Verdi")
      await act(async () => {
        arrive([GIULIA_ON_E1])
        await new Promise((resolve) => setTimeout(resolve, 10))
      })
      expect(within(dialog).getByRole("combobox", { name: "Contract" })).toHaveTextContent("None, fixed fee")
    })

    it.each([
      ["a collaborator who is none", "collaborator=gone&month=2026-09&amount=2400"],
      ["a month that is none", "collaborator=verdi&month=september&amount=2400"],
      ["an amount that is none", "collaborator=verdi&month=2026-09&amount=-1"],
    ])("opens nothing from a link with %s", async (_, query) => {
      window.history.replaceState(null, "", `/costs?${query}`)
      await show()
      await waitFor(() => expect(window.location.search).toBe(""))
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })

    it("offers active collaborators only", async () => {
      const dialog = await openNewCost()
      fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Collaborator" }), { key: "Enter" })
      expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["None", "Giulia Neri", "Studio Verdi"])
    })

    it("For Month follows the Date until it is changed by hand", async () => {
      const dialog = await openNewCost()
      await pick(dialog, "Collaborator", "Studio Verdi")
      fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-11-05" } })
      expect(within(dialog).getByLabelText("For Month")).toHaveValue("2026-11")
      fireEvent.change(within(dialog).getByLabelText("For Month"), { target: { value: "2026-09" } })
      fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-12-01" } })
      expect(within(dialog).getByLabelText("For Month")).toHaveValue("2026-09")
    })

    it("needs the collaborator once the category is Collaborators", async () => {
      const dialog = await openNewCost()
      fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Invoice" } })
      fireEvent.change(within(dialog).getByLabelText("Amount Before VAT"), { target: { value: "100" } })
      await pick(dialog, "Category", "Collaborators")
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
      expect(await within(dialog).findByText("Choose the collaborator this invoice is from.")).toBeInTheDocument()
      expect(createCompanyExpense).not.toHaveBeenCalled()
    })

    it("saves the link, the contract and the month", async () => {
      const dialog = await openNewCost()
      fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Invoice 9/2026" } })
      fireEvent.change(within(dialog).getByLabelText("Amount Before VAT"), { target: { value: "1280" } })
      await pick(dialog, "Collaborator", "Giulia Neri")
      fireEvent.change(within(dialog).getByLabelText("For Month"), { target: { value: "2026-09" } })
      await pick(dialog, "Paid From", "Owner's Personal Card")
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
      await waitFor(() =>
        expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({
          category: "collaborators", amount: 1280, collaboratorId: "giulia", engagementId: "e1", forMonth: "2026-09",
        })),
      )
    })

    it.each([
      ["matches its date", "2026-10", "2026-11"],
      ["was set apart from its date", "2026-09", "2026-09"],
    ])("editing the date of a cost whose For Month %s", async (_, stored, expected) => {
      DATA.getCompanyExpenses = [cost({ id: "inv", description: "Invoice 14/2026", amount: 2400, category: "collaborators", collaboratorId: "verdi", forMonth: stored })]
      await show()
      fireEvent.click(screen.getAllByRole("button", { name: "Edit Invoice 14/2026" })[0])
      const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
      fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-11-05" } })
      expect(within(dialog).getByLabelText("For Month")).toHaveValue(expected)
    })

    it("offers Collaborators for a one-off cost only: a recurring estimate has no collaborator to name", async () => {
      const dialog = await openNewCost()
      await pick(dialog, "Category", "Collaborators")
      await pick(dialog, "Paid From", "Not Paid Yet")
      fireEvent.click(within(dialog).getByRole("switch"))
      expect(within(dialog).getByRole("combobox", { name: "Category" })).toHaveTextContent("Other")
      fireEvent.click(within(dialog).getByRole("combobox", { name: "Category" }))
      expect(screen.queryByRole("option", { name: "Collaborators" })).not.toBeInTheDocument()
    })

    it("clearing the collaborator clears the link", async () => {
      DATA.getCompanyExpenses = [cost({ id: "inv", description: "Invoice 14/2026", amount: 2400, category: "collaborators", collaboratorId: "old", forMonth: "2026-09", documentRef: "14/2026" })]
      await show()
      fireEvent.click(screen.getAllByRole("button", { name: "Edit Invoice 14/2026" })[0])
      const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
      // An inactive collaborator still shows when it is the cost's current value.
      expect(within(dialog).getByRole("combobox", { name: "Collaborator" })).toHaveTextContent("Old Co")
      await pick(dialog, "Collaborator", "None")
      await pick(dialog, "Category", "Other")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      await waitFor(() =>
        expect(updateCompanyExpense).toHaveBeenCalledWith("u1", "inv", expect.objectContaining({ category: "other", collaboratorId: null, engagementId: null, forMonth: null })),
      )
    })

    it("shows the link on the Costs row", async () => {
      DATA.getCompanyExpenses = [
        cost({ id: "a", description: "Invoice 14/2026", amount: 2400, category: "collaborators", collaboratorId: "verdi", forMonth: "2026-09" }),
        cost({ id: "b", description: "Invoice 9/2026", amount: 1280, category: "collaborators", collaboratorId: "giulia", engagementId: "e1", forMonth: "2026-09" }),
      ]
      await show()
      const row = (name: string) => within(screen.getByRole("table")).getByText(name, { selector: "span.font-medium" }).closest("tr")!
      expect(row("Invoice 14/2026")).toHaveTextContent("Invoice 14/2026Studio Verdi · fixed fee for Sep 2026Collaborators")
      expect(row("Invoice 9/2026")).toHaveTextContent("Giulia Neri · Nordwind · Product Graph for Sep 2026")
      expect(within(row("Invoice 9/2026")).getByRole("link", { name: "Nordwind" })).toHaveAttribute("href", "/clients/nw")
      expect(within(row("Invoice 9/2026")).getByRole("link", { name: "Product Graph" })).toHaveAttribute("href", "/contracts/e1")
    })
  })

  it("edits a recurring cost from its More menu", async () => {
    await show()
    const more = screen.getAllByRole("button", { name: "More for Google Workspace" })[0]
    more.focus()
    fireEvent.keyDown(more, { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: /Edit Recurring Cost/ }))
    const dialog = await screen.findByRole("dialog", { name: "Edit Recurring Cost" })
    expect(within(dialog).getByLabelText("Description")).toHaveValue("Google Workspace")
  })

  describe("a recurring cost's end, price changes and timing", () => {
    const ACCOUNTANT = cost({ id: "acc", description: "Accountant", amount: 1200, isRecurring: true, recurrenceMonths: 3, date: d("2026-01-15"), category: "accountant" })
    const counting = (dialog: HTMLElement) => within(dialog).getByRole("group", { name: "How the Plan Counts It" })

    async function edit(name: string) {
      const more = screen.getAllByRole("button", { name: `More for ${name}` })[0]
      more.focus()
      fireEvent.keyDown(more, { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitem", { name: /Edit Recurring Cost/ }))
      return screen.findByRole("dialog", { name: "Edit Recurring Cost" })
    }

    it("asks how the Plan counts it only when paid less often than monthly, and a new one counts when paid", async () => {
      await show()
      fireEvent.click(screen.getByRole("button", { name: "Add Recurring Cost" }))
      const dialog = await screen.findByRole("dialog", { name: "New Recurring Cost" })
      expect(within(dialog).queryByRole("group", { name: "How the Plan Counts It" })).not.toBeInTheDocument()
      fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Insurance" } })
      fireEvent.change(within(dialog).getByLabelText("Amount Each Time"), { target: { value: "2400" } })
      fireEvent.change(within(dialog).getByLabelText("Every (Months)"), { target: { value: "12" } })
      expect(within(counting(dialog)).getByRole("button", { name: "In the Months It Is Paid" })).toHaveAttribute("aria-pressed", "true")
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Recurring Cost" }))
      await waitFor(() =>
        expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ countedWhenPaid: true, endMonth: null, priceChanges: [] })),
      )
    })

    it("keeps a stored quarterly estimate spread through a plain edit, and switches it only when chosen", async () => {
      DATA.getCompanyExpenses = [ACCOUNTANT]
      await show()
      let dialog = await edit("Accountant")
      expect(within(counting(dialog)).getByRole("button", { name: "A Share Every Month" })).toHaveAttribute("aria-pressed", "true")
      fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Accountant fee" } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      await waitFor(() =>
        expect(updateCompanyExpense).toHaveBeenLastCalledWith("u1", "acc", expect.objectContaining({ description: "Accountant fee", countedWhenPaid: false })),
      )
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit Recurring Cost" })).not.toBeInTheDocument())

      dialog = await edit("Accountant")
      fireEvent.click(within(counting(dialog)).getByRole("button", { name: "In the Months It Is Paid" }))
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(updateCompanyExpense).toHaveBeenLastCalledWith("u1", "acc", expect.objectContaining({ countedWhenPaid: true })))
    })

    it("sets an end month and a list of dated price changes, and refuses a change that cannot apply", async () => {
      DATA.getCompanyExpenses = [ACCOUNTANT]
      await show()
      const dialog = await edit("Accountant")
      fireEvent.change(within(dialog).getByLabelText("Ends After (optional)"), { target: { value: "2027-12" } })
      const add = async (from: string, amount: string) => {
        if (!within(dialog).queryByLabelText("Change From")) fireEvent.click(within(dialog).getByRole("button", { name: "Add Change" }))
        fireEvent.change(within(dialog).getByLabelText("Change From"), { target: { value: from } })
        fireEvent.change(within(dialog).getByLabelText("New Amount Each Time"), { target: { value: amount } })
        fireEvent.click(within(dialog).getByRole("button", { name: "Save Change" }))
      }
      // In the start month (Jan 2026), and after the end (Dec 2027): neither is kept.
      await add("2026-01", "1300")
      expect(within(dialog).getByText("A change starts after the cost does.")).toBeInTheDocument()
      // Both fields point at the error, for a screen reader.
      expect(within(dialog).getByLabelText("Change From")).toHaveAccessibleDescription("A change starts after the cost does.")
      expect(within(dialog).getByLabelText("New Amount Each Time")).toHaveAccessibleDescription("A change starts after the cost does.")
      await add("2028-02", "1300")
      expect(within(dialog).getByText("A change falls after the end.")).toBeInTheDocument()
      await add("2027-07", "1400")
      await add("2026-07", "1350")
      expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "From Jul 2026€1,350.00 each timeRemove",
        "From Jul 2027€1,400.00 each timeRemove",
      ])
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove the change from Jul 2027" }))
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      await waitFor(() =>
        expect(updateCompanyExpense).toHaveBeenLastCalledWith(
          "u1", "acc", expect.objectContaining({ endMonth: "2027-12", priceChanges: [{ from: "2026-07", amount: 1350 }] }),
        ),
      )
    })

    it("records a payment at the price in force, and says which payment month it stands in for", async () => {
      DATA.getCompanyExpenses = [{ ...ACCOUNTANT, countedWhenPaid: true, priceChanges: [{ from: "2026-07", amount: 1350 }] }]
      await show()
      fireEvent.click(screen.getAllByRole("button", { name: "Record Payment of Accountant" })[0])
      const dialog = await screen.findByRole("dialog", { name: "Record Payment" })
      expect(within(dialog).getByLabelText("Amount Before VAT")).toHaveValue(1350)
      expect(within(dialog).getByRole("combobox", { name: "Pays Recurring Cost" })).toHaveTextContent("Accountant · €1,350.00 every 3 months")
      // 8 Oct 2026 is a payment month of a quarterly cost from January.
      expect(within(dialog).getByText('The Plan counts this cost instead of "Accountant" in October 2026, the payment month nearest this date.')).toBeInTheDocument()
      fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2026-05-20" } })
      expect(within(dialog).getByText(/in April 2026, the payment month nearest/)).toBeInTheDocument()
      expect(within(dialog).getByRole("combobox", { name: "Pays Recurring Cost" })).toHaveTextContent("Accountant · €1,200.00 every 3 months")
    })

    it("previews the next payments as the end and the price changes are typed", async () => {
      DATA.getCompanyExpenses = [{ ...ACCOUNTANT, countedWhenPaid: true }]
      await show()
      const dialog = await edit("Accountant")
      // From October 2026: Oct, Jan, Apr, Jul at €1,200.
      expect(within(dialog).getByText(/^Next payments: Oct 2026, Jan 2027, Apr 2027, Jul 2027 · €4,800.00 in all · Plan other costs in Oct 2026 €.*\(was €/)).toBeInTheDocument()
      fireEvent.change(within(dialog).getByLabelText("Ends After (optional)"), { target: { value: "2027-02" } })
      expect(within(dialog).getByText(/^Next payments: Oct 2026, Jan 2027 · €2,400.00 in all/)).toBeInTheDocument()
      fireEvent.change(within(dialog).getByLabelText("Ends After (optional)"), { target: { value: "" } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Change" }))
      fireEvent.change(within(dialog).getByLabelText("Change From"), { target: { value: "2027-04" } })
      fireEvent.change(within(dialog).getByLabelText("New Amount Each Time"), { target: { value: "1500" } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Change" }))
      expect(within(dialog).getByText(/^Next payments: Oct 2026, Jan 2027, Apr 2027, Jul 2027 · €5,400.00 in all/)).toBeInTheDocument()
      fireEvent.click(within(counting(dialog)).getByRole("button", { name: "A Share Every Month" }))
      expect(within(dialog).queryByText(/^Next payments/)).not.toBeInTheDocument()
    })

    it("does not save while a change is typed and not kept, and clears the end when emptied", async () => {
      DATA.getCompanyExpenses = [{ ...ACCOUNTANT, endMonth: "2027-12" }]
      await show()
      const dialog = await edit("Accountant")
      expect(within(dialog).getByLabelText("Ends After (optional)")).toHaveValue("2027-12")
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Change" }))
      fireEvent.change(within(dialog).getByLabelText("Change From"), { target: { value: "2026-07" } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      expect(await within(dialog).findByText("Save or cancel the change first.")).toBeInTheDocument()
      expect(updateCompanyExpense).not.toHaveBeenCalled()
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel Change" }))
      fireEvent.change(within(dialog).getByLabelText("Ends After (optional)"), { target: { value: "" } })
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(updateCompanyExpense).toHaveBeenLastCalledWith("u1", "acc", expect.objectContaining({ endMonth: null })))
    })
  })

  describe("the invoice file", () => {
    const stored = (name: string, path = `users/u1/company-files/${name}`) => ({
      path, name, kind: "xml" as const, size: 14 * 1024, uploadedAt: new Date(2026, 9, 1),
    })
    const xml = () => new File(["<a/>"], "IT01_00001.xml", { type: "application/xml" })
    const chooser = (dialog: HTMLElement) => within(dialog).getByLabelText("Choose invoice file")
    const choose = (dialog: HTMLElement, file: File) => fireEvent.change(chooser(dialog), { target: { files: [file] } })

    async function newCost() {
      await show()
      fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
      const dialog = await screen.findByRole("dialog", { name: "New Cost" })
      fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Accountant, October" } })
      fireEvent.change(within(dialog).getByLabelText("Amount Before VAT"), { target: { value: "900" } })
      return dialog
    }

    it("sits under Document, empty, saying what it takes", async () => {
      const dialog = await newCost()
      const slot = within(dialog).getByRole("group", { name: "Invoice Files" })
      expect(within(slot).getByRole("button", { name: "Choose File" })).toBeInTheDocument()
      expect(slot).toHaveTextContent("XML, signed XML (.p7m) or PDF · up to 10 MB")
      const document = within(dialog).getByLabelText("Document (optional)")
      expect(document.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it("uploads a picked file when the cost is saved, and writes the cost pointing at it", async () => {
      const pointer = stored("IT01_00001.xml")
      upload.mockResolvedValue(pointer)
      const dialog = await newCost()
      choose(dialog, xml())
      expect(within(dialog).getByText("IT01_00001.xml")).toBeInTheDocument()
      expect(within(dialog).getByText("FatturaPA XML · 1 KB · saved with the cost")).toBeInTheDocument()
      expect(upload).not.toHaveBeenCalled()
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
      await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ description: "Accountant, October", files: [pointer] })))
      expect(upload).toHaveBeenCalledWith("u1", expect.any(File), "IT01_00001.xml")
      expect(removeFile).not.toHaveBeenCalled()
    })

    it("leaves nothing behind on Cancel", async () => {
      const dialog = await newCost()
      choose(dialog, xml())
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "New Cost" })).not.toBeInTheDocument())
      expect(upload).not.toHaveBeenCalled()
      expect(createCompanyExpense).not.toHaveBeenCalled()
    })

    it("takes a picked file back with Remove, and saves with no file", async () => {
      const dialog = await newCost()
      choose(dialog, xml())
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove IT01_00001.xml" }))
      expect(within(dialog).getByRole("button", { name: "Choose File" })).toBeInTheDocument()
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
      await waitFor(() => expect(createCompanyExpense).toHaveBeenCalled())
      expect(createCompanyExpense.mock.calls[0][1]).not.toHaveProperty("files")
      expect(upload).not.toHaveBeenCalled()
    })

    it.each([
      ["invoice.docx", 100, "invoice.docx can't be attached: use the XML, the signed .p7m, or a PDF."],
      ["scan.pdf", 14 * 1024 * 1024, "scan.pdf is over the 10 MB limit."],
    ])("refuses %s under the slot, and picks nothing", async (name, size, reason) => {
      const dialog = await newCost()
      const refused = new File([""], name)
      Object.defineProperty(refused, "size", { value: size })
      choose(dialog, refused)
      expect(within(dialog).getByRole("alert")).toHaveTextContent(reason)
      expect(within(dialog).getByRole("button", { name: "Choose File" })).toBeInTheDocument()
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
      await waitFor(() => expect(createCompanyExpense).toHaveBeenCalled())
      expect(upload).not.toHaveBeenCalled()
    })

    it("saves nothing when the upload fails, says why, and keeps the form to retry", async () => {
      upload.mockRejectedValue(new Error("Network down"))
      const dialog = await newCost()
      choose(dialog, xml())
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
      expect(await screen.findByText("IT01_00001.xml could not be uploaded: Network down.")).toBeInTheDocument()
      expect(createCompanyExpense).not.toHaveBeenCalled()
      expect(screen.getByRole("dialog", { name: "New Cost" })).toBeInTheDocument()
    })

    it("deletes the object it just uploaded when the cost is refused", async () => {
      const pointer = stored("IT01_00001.xml")
      upload.mockResolvedValue(pointer)
      createCompanyExpense.mockRejectedValue(new Error("Refused"))
      const dialog = await newCost()
      choose(dialog, xml())
      fireEvent.click(within(dialog).getByRole("button", { name: "Add Cost" }))
      await waitFor(() => expect(removeFile).toHaveBeenCalledWith(pointer.path))
      expect(screen.getByRole("dialog", { name: "New Cost" })).toBeInTheDocument()
    })

    const KEPT_FILE = { ...stored("kept-host.xml"), kind: "xml" as const }

    describe("on a cost that keeps one", () => {
      const KEPT = stored("IT09876543210_00014.xml.p7m", "users/u1/company-files/kept.xml.p7m")
      const SECOND = stored("IT09876543210_00015.xml", "users/u1/company-files/second.xml")
      async function edit() {
        DATA.getCompanyExpenses = [{ ...FRIDGE, files: [{ ...KEPT, kind: "p7m" as const }, SECOND] }]
        await show()
        fireEvent.click(screen.getAllByRole("button", { name: "Edit Fridge" })[0])
        return screen.findByRole("dialog", { name: "Edit Cost" })
      }

      it("shows each file's name, kind, size and date with its own Download, and no button View for an XML", async () => {
        const dialog = await edit()
        const slot = within(dialog).getByRole("group", { name: "Invoice Files" })
        expect(within(slot).getByText("IT09876543210_00014.xml.p7m")).toBeInTheDocument()
        expect(within(slot).getByText("Signed FatturaPA XML · 14 KB · added 1 Oct")).toBeInTheDocument()
        expect(within(slot).getByText("IT09876543210_00015.xml")).toBeInTheDocument()
        expect(within(slot).getByRole("button", { name: "Download IT09876543210_00014.xml.p7m" })).toBeInTheDocument()
        expect(within(slot).getByRole("button", { name: "Download IT09876543210_00015.xml" })).toBeInTheDocument()
        expect(within(slot).queryByRole("button", { name: /^View/ })).not.toBeInTheDocument()
      })

      it("replaces one on Save: uploads the new one, changes the row's files, then deletes the old object, keeping the other file", async () => {
        const next = stored("new.xml")
        upload.mockResolvedValue(next)
        const dialog = await edit()
        fireEvent.keyDown(within(dialog).getByRole("button", { name: "More actions for IT09876543210_00014.xml.p7m" }), { key: "Enter" })
        fireEvent.click(await screen.findByRole("menuitem", { name: "Replace File…" }))
        choose(dialog, xml())
        expect(removeFile).not.toHaveBeenCalled()
        fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
        await waitFor(() => expect(changeFiles).toHaveBeenCalledWith("u1", "cost", "fridge", expect.any(Function)))
        expect((await changeFiles.mock.results[0].value).after).toEqual([SECOND, next])
        await waitFor(() => expect(removeFile).toHaveBeenCalledWith(KEPT.path))
        expect(removeFile).toHaveBeenCalledTimes(1)
        // The fields go through the update without any files in it: the row's files changed on their own.
        expect(updateCompanyExpense.mock.calls[0][2]).not.toHaveProperty("files")
      })

      it("cancelling the chooser of Replace File… changes nothing on Save", async () => {
        const dialog = await edit()
        fireEvent.keyDown(within(dialog).getByRole("button", { name: "More actions for IT09876543210_00014.xml.p7m" }), { key: "Enter" })
        fireEvent.click(await screen.findByRole("menuitem", { name: "Replace File…" }))
        expect(within(dialog).queryByText(/is removed when you save/)).not.toBeInTheDocument()
        fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Fridge, grey" } })
        fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
        await waitFor(() => expect(updateCompanyExpense).toHaveBeenCalled())
        expect(changeFiles).not.toHaveBeenCalled()
        expect(removeFile).not.toHaveBeenCalled()
      })

      it("a save with two new files writes both, after the ones it keeps", async () => {
        const [n1, n2] = [stored("n1.xml"), stored("n2.xml")]
        upload.mockResolvedValueOnce(n1).mockResolvedValueOnce(n2)
        const dialog = await edit()
        choose(dialog, new File(["<a/>"], "n1.xml"))
        choose(dialog, new File(["<b/>"], "n2.xml"))
        fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
        await waitFor(() => expect(changeFiles).toHaveBeenCalledTimes(1))
        expect((await changeFiles.mock.results[0].value).after.map((f: { name: string }) => f.name)).toEqual([KEPT.name, SECOND.name, "n1.xml", "n2.xml"])
        expect(removeFile).not.toHaveBeenCalled()
      })

      it("removes one on Save, not before, and Undo keeps it; the other file stays", async () => {
        const dialog = await edit()
        const menu = "More actions for IT09876543210_00014.xml.p7m"
        fireEvent.keyDown(within(dialog).getByRole("button", { name: menu }), { key: "Enter" })
        fireEvent.click(await screen.findByRole("menuitem", { name: "Remove File" }))
        expect(within(dialog).getByText("IT09876543210_00014.xml.p7m is removed when you save.")).toBeInTheDocument()
        expect(removeFile).not.toHaveBeenCalled()
        fireEvent.click(within(dialog).getByRole("button", { name: "Undo removing IT09876543210_00014.xml.p7m" }))
        expect(within(dialog).getByRole("button", { name: "Download IT09876543210_00014.xml.p7m" })).toBeInTheDocument()
        fireEvent.keyDown(within(dialog).getByRole("button", { name: menu }), { key: "Enter" })
        fireEvent.click(await screen.findByRole("menuitem", { name: "Remove File" }))
        fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
        await waitFor(() => expect(changeFiles).toHaveBeenCalledTimes(1))
        expect((await changeFiles.mock.results[0].value).after).toEqual([SECOND])
        await waitFor(() => expect(removeFile).toHaveBeenCalledWith(KEPT.path))
        expect(removeFile).toHaveBeenCalledTimes(1)
      })

      it("leaves the file alone on a save that does not touch it", async () => {
        const dialog = await edit()
        fireEvent.change(within(dialog).getByLabelText("Description"), { target: { value: "Fridge, grey" } })
        fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
        await waitFor(() => expect(updateCompanyExpense).toHaveBeenCalled())
        expect(updateCompanyExpense.mock.calls[0][2]).not.toHaveProperty("files")
        expect(changeFiles).not.toHaveBeenCalled()
        expect(removeFile).not.toHaveBeenCalled()
      })

      it("keeps a PDF viewable: View opens it in a new tab", async () => {
        DATA.getCompanyExpenses = [{ ...FRIDGE, files: [{ ...stored("EU-1.pdf"), kind: "pdf" as const }] }]
        download.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }))
        const tab = { location: { href: "" }, opener: {}, close: vi.fn() }
        const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window)
        URL.createObjectURL = vi.fn(() => "blob:pdf")
        await show()
        fireEvent.click(screen.getAllByRole("button", { name: "Edit Fridge" })[0])
        const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
        fireEvent.click(within(dialog).getByRole("button", { name: "View EU-1.pdf" }))
        expect(open).toHaveBeenCalledWith("about:blank", "_blank")
        await waitFor(() => expect(tab.location.href).toBe("blob:pdf"))
        open.mockRestore()
      })
    })

    it("switching a cost with files to a Recurring Estimate says how many go, and removes every one on Save: an estimate is no document", async () => {
      const second = { ...stored("second-host.xml"), kind: "xml" as const }
      DATA.getCompanyExpenses = [cost({ id: "host", description: "Hosting", amount: 50, files: [{ ...KEPT_FILE }, second] })]
      await show()
      fireEvent.click(screen.getAllByRole("button", { name: "Edit Hosting" })[0])
      const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
      expect(within(dialog).queryByText(/removed when you save/)).not.toBeInTheDocument()
      fireEvent.click(within(dialog).getByRole("switch"))
      expect(within(dialog).queryByRole("group", { name: "Invoice Files" })).not.toBeInTheDocument()
      expect(within(dialog).getByRole("status")).toHaveTextContent("Its 2 invoice files are removed when you save.")
      fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(updateCompanyExpense).toHaveBeenCalledWith("u1", "host", expect.objectContaining({ isRecurring: true })))
      await waitFor(() => expect(changeFiles).toHaveBeenCalledTimes(1))
      expect((await changeFiles.mock.results[0].value).after).toEqual([])
      await waitFor(() => expect(removeFile).toHaveBeenCalledTimes(2))
      expect(removeFile.mock.calls.map((c) => c[0]).sort()).toEqual([KEPT_FILE.path, second.path].sort())
    })

    it("says nothing under the Recurring Estimate switch for a cost with no file", async () => {
      DATA.getCompanyExpenses = [cost({ id: "host", description: "Hosting", amount: 50 })]
      await show()
      fireEvent.click(screen.getAllByRole("button", { name: "Edit Hosting" })[0])
      const dialog = await screen.findByRole("dialog", { name: "Edit Cost" })
      fireEvent.click(within(dialog).getByRole("switch"))
      expect(within(dialog).queryByText(/removed when you save/)).not.toBeInTheDocument()
    })
  })
})

describe("CompanyExpensesShell: filled in from an XML", () => {
  const fixture = (name: string, swap: Record<string, string> = {}, as = name) => {
    const text = Object.entries(swap).reduce((x, [from, to]) => x.replaceAll(from, to), readFileSync(`src/lib/__tests__/fixtures/fattura-pa/${name}`, "utf8"))
    return new File([text], as, { type: "application/xml" })
  }
  const pointer = (name: string) => ({ path: `users/u1/company-files/${name}`, name, kind: "xml" as const, size: 3072, uploadedAt: new Date(2026, 9, 8) })
  const newCost = async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    await screen.findByRole("dialog", { name: "New Cost" })
  }
  const dialog = () => screen.getByRole("dialog")
  const drop = (file: File) => fireEvent.change(within(dialog()).getByLabelText("Choose invoice XML"), { target: { files: [file] } })

  it("fills New Cost from the file on the band: supplier, document, taxable total, VAT, due date in Notes, not paid; nothing written before Add Cost", async () => {
    await newCost()
    drop(fixture("standard.xml"))
    expect(await screen.findByText("Filled in from standard.xml")).toBeInTheDocument()
    const box = within(dialog())
    expect(box.getByLabelText("Description")).toHaveValue("Studio Esempio S.r.l.")
    expect(box.getByLabelText("Amount Before VAT")).toHaveValue(1130)
    expect(box.getByLabelText("VAT (€)")).toHaveValue(224.6)
    expect(box.getByLabelText("Date")).toHaveValue("2026-09-30")
    expect(box.getByLabelText("Document")).toHaveValue("112/2026")
    expect(box.getByLabelText("Notes (optional)")).toHaveValue("Due 30 Oct 2026.")
    expect(box.getAllByText("From the file")).toHaveLength(6)
    expect(box.getByText("Not in the file, and no earlier cost of Studio Esempio S.r.l.: Other.")).toBeInTheDocument()
    expect(upload).not.toHaveBeenCalled()
    expect(createCompanyExpense).not.toHaveBeenCalled()

    upload.mockResolvedValue(pointer("standard.xml"))
    fireEvent.click(box.getByRole("button", { name: "Add Cost" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", {
        description: "Studio Esempio S.r.l.", category: "other", amount: 1130, vat: 224.6, date: d("2026-09-30"), isRecurring: false,
        recurrenceMonths: null, accountId: null, paidByOwner: false, recurringExpenseId: null, documentRef: "112/2026", project: null,
        notes: "Due 30 Oct 2026.", collaboratorId: null, engagementId: null, forMonth: null, files: [pointer("standard.xml")],
      }),
    )
    expect(upload).toHaveBeenCalledWith("u1", expect.any(File), "standard.xml")
  })

  it("keeps a missing month's collaborator and month through an XML and Clear", async () => {
    window.history.replaceState(null, "", "/costs?collaborator=verdi&month=2026-07&amount=2400")
    await show()
    await screen.findByRole("dialog", { name: "New Cost" })
    const kept = () => {
      expect(within(dialog()).getByRole("combobox", { name: "Collaborator" })).toHaveTextContent("Studio Verdi")
      expect(within(dialog()).getByRole("combobox", { name: "Category" })).toHaveTextContent("Collaborators")
      expect(within(dialog()).getByLabelText("For Month")).toHaveValue("2026-07")
    }
    await waitFor(() => expect(within(dialog()).getByRole("button", { name: "Choose File" })).toBeEnabled()).catch(() => {})
    drop(fixture("standard.xml"))
    expect(await screen.findByText("Filled in from standard.xml")).toBeInTheDocument()
    // The file's amount, the link's collaborator and month.
    expect(within(dialog()).getByLabelText("Amount Before VAT")).toHaveValue(1130)
    kept()
    fireEvent.click(within(dialog()).getByRole("button", { name: "Clear" }))
    await waitFor(() => expect(within(dialog()).getByLabelText("Amount Before VAT")).toHaveValue(2400))
    kept()
  })

  it("opens New Cost filled when Record Invoice handed it a received invoice", async () => {
    const file = fixture("standard.xml")
    handOver("cost", newFill(file, parseFatturaPA(await file.text())))
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CompanyExpensesShell />
      </QueryClientProvider>,
    )
    const dialog_ = await screen.findByRole("dialog", { name: "New Cost" })
    expect(within(dialog_).getByLabelText("Description")).toHaveValue("Studio Esempio S.r.l.")
    expect(within(dialog_).getByText("Filled in from standard.xml")).toBeInTheDocument()
  })

  it("fills nothing from a file dropped under Invoice Files", async () => {
    await newCost()
    fireEvent.change(within(dialog()).getByLabelText("Choose invoice file"), { target: { files: [fixture("standard.xml")] } })
    expect(await within(dialog()).findByText(/FatturaPA XML · \d+ KB · saved with the cost/)).toBeInTheDocument()
    expect(within(dialog()).getByLabelText("Description")).toHaveValue("")
    expect(within(dialog()).queryByText("From the file")).toBeNull()
  })

  it("takes the category of the supplier's last cost", async () => {
    DATA.getCompanyExpenses = [...(DATA.getCompanyExpenses as CompanyExpense[]), cost({ id: "es", description: "Studio Esempio S.r.l.", category: "accountant", amount: 50 })]
    await newCost()
    drop(fixture("standard.xml"))
    await screen.findByText("Filled in from standard.xml")
    expect(within(dialog()).getByRole("combobox", { name: "Category" })).toHaveTextContent("Accountant")
    expect(within(dialog()).getByText("Not in the file: Studio Esempio S.r.l.'s last cost was Accountant.")).toBeInTheDocument()
  })

  it.each([
    ["a reverse charge", fixture("reverse-charge.xml"), "N6.3 in the file: VAT starts at 0, since none is paid to the supplier."],
    ["a foreign supplier", fixture("foreign-supplier.xml"), "A supplier outside Italy (IE in the file): VAT starts at 0."],
  ])("starts the VAT at 0 for %s, and says why", async (_, file, why) => {
    await newCost()
    drop(file)
    await screen.findByText(`Filled in from ${file.name}`)
    expect(within(dialog()).getByLabelText("VAT (€)")).toHaveValue(0)
    expect(within(dialog()).getByText(why)).toBeInTheDocument()
  })

  it("quotes withholding and pension fund in Notes, and adds nothing to the amounts", async () => {
    await newCost()
    drop(fixture("withholding.xml", { "01234567890": "05544332211" }))
    await screen.findByText("Filled in from withholding.xml")
    expect(within(dialog()).getByLabelText("Notes (optional)")).toHaveValue(
      "Due 31 Dec 2026. Withholding €160.00 (20%), pension fund €32.00, and stamp duty €2.00, as the file states them. The file asks for €855.04.",
    )
    expect(within(dialog()).getByLabelText("Amount Before VAT")).toHaveValue(832)
    expect(within(dialog()).getByText("Quoted, never added: the amounts above stay as the file states them.")).toBeInTheDocument()
  })

  it("warns about a cost with the same document and amount, with a link to it, and still saves", async () => {
    await newCost()
    drop(fixture("standard.xml", { "<Numero>112/2026": "<Numero>FPR 40/26", "<ImponibileImporto>930.00": "<ImponibileImporto>11800.00" }))
    const status = (await screen.findByText("Looks recorded already")).closest('[role="status"]')!
    expect(status).toHaveTextContent("Looks recorded already")
    expect(status).toHaveTextContent("A cost with document FPR 40/26 and €12,000.00 is already in Costs: Renovation, 3 Oct 2026.")
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add Cost" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ documentRef: "FPR 40/26", amount: 12000 })))
  })

  it("opens the cost it duplicates", async () => {
    await newCost()
    drop(fixture("standard.xml", { "<Numero>112/2026": "<Numero>FPR 40/26", "<ImponibileImporto>930.00": "<ImponibileImporto>11800.00" }))
    fireEvent.click(await screen.findByRole("button", { name: "Open That Cost" }))
    expect(await screen.findByRole("dialog", { name: "Edit Cost" })).toBeInTheDocument()
    expect(within(dialog()).getByLabelText("Description")).toHaveValue("Renovation")
  })

  it("says an invoice the company issued is income, fills nothing, and hands it to Record Invoice", async () => {
    DATA.getClients = [{ ...NORDWIND, vatNumber: "IT09999999991", name: "Cliente Prova S.r.l." }]
    await newCost()
    drop(fixture("standard.xml"))
    expect(await screen.findByText("This is an invoice you issued")).toBeInTheDocument()
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("The company sent it to Cliente Prova S.r.l.: it is income, not a cost. Nothing was filled in.")
    expect(within(dialog()).getByLabelText("Description")).toHaveValue("")
    const link = within(dialog()).getByRole("link", { name: "Record It as an Invoice" })
    expect(link).toHaveAttribute("href", "/invoices")
    fireEvent.click(link)
    expect(takeHandover("invoice")?.invoice.number).toBe("112/2026")
  })

  it("refuses a PDF in the viewer's words", async () => {
    await newCost()
    drop(new File(["%PDF"], "fattura-12.pdf"))
    expect(await screen.findByText("fattura-12.pdf is a PDF, not a FatturaPA XML")).toBeInTheDocument()
    expect(within(dialog()).getByText(/You can still attach the PDF under Invoice Files\./)).toBeInTheDocument()
  })

  /** standard.xml holding its one invoice twice. */
  const twoInvoices = () => {
    const x = readFileSync("src/lib/__tests__/fixtures/fattura-pa/standard.xml", "utf8")
    const body = x.slice(x.indexOf("<FatturaElettronicaBody>"), x.lastIndexOf("</FatturaElettronicaBody>") + "</FatturaElettronicaBody>".length)
    return new File([x.replace(body, body + body.replace("<Numero>112/2026", "<Numero>113/2026"))], "two.xml", { type: "application/xml" })
  }

  it.each([
    ["a file of several invoices", () => twoInvoices(), "This file holds 2 invoices", /Only one invoice per file can fill a form/],
    ["a credit note from a supplier", () => fixture("stated-rows.xml", { "09999999991": "05544332211" }), "This is a credit note from a supplier", /Studio Esempio S\.r\.l\. sent credit note NC-7\. Added as a cost it would raise what you owe/],
    ["an integration document", () => fixture("standard.xml", { "<TipoDocumento>TD01": "<TipoDocumento>TD18" }), "This is an integration document", /would count that purchase twice/],
  ])("refuses %s on the band, fills nothing and adds nothing", async (_, file, title, text) => {
    await newCost()
    drop(file())
    expect(await screen.findByText(title)).toBeInTheDocument()
    expect(within(dialog()).getByRole("alert")).toHaveTextContent(text)
    expect(within(dialog()).getByLabelText("Description")).toHaveValue("")
    expect(within(dialog()).queryByText(/Filled in from/)).toBeNull()
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add Cost" }))
    expect(createCompanyExpense).not.toHaveBeenCalled()
  })

  it("creates no client for a file's customer, whichever way it is read", async () => {
    await newCost()
    drop(fixture("standard.xml", { "09999999991": "05544332211" }))
    await screen.findByText("Filled in from standard.xml")
    expect(createClient).not.toHaveBeenCalled()
  })

  it("opens New Cost on the refusal when the hand-off is a file it cannot fill", async () => {
    const file = fixture("stated-rows.xml", { "09999999991": "05544332211" })
    handOver("cost", newFill(file, parseFatturaPA(await file.text())))
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CompanyExpensesShell />
      </QueryClientProvider>,
    )
    const dialog_ = await screen.findByRole("dialog", { name: "New Cost" })
    expect(within(dialog_).getByText("This is a credit note from a supplier")).toBeInTheDocument()
    expect(within(dialog_).getByLabelText("Description")).toHaveValue("")
  })

  it("keeps the file for a plain click on Record It as an Invoice and not for a click that opens a new tab", async () => {
    DATA.getClients = [{ ...NORDWIND, vatNumber: "IT09999999991", name: "Cliente Prova S.r.l." }]
    await newCost()
    drop(fixture("standard.xml"))
    const link = await within(dialog()).findByRole("link", { name: "Record It as an Invoice" })
    fireEvent.click(link, { ctrlKey: true })
    fireEvent.click(link, { metaKey: true })
    fireEvent.click(link, { button: 1 })
    expect(takeHandover("invoice")).toBeNull()
    clearHandover()
  })

  it("amount says the pension fund is inside the taxable total when the file has one", async () => {
    await newCost()
    drop(fixture("withholding.xml", { "01234567890": "05544332211" }))
    await screen.findByText("Filled in from withholding.xml")
    expect(within(dialog()).getByText("The file's taxable total, pension fund included.")).toBeInTheDocument()
  })

  it("focuses the filled line, which is announced, and puts focus back on the band's button after Clear", async () => {
    await newCost()
    drop(fixture("standard.xml"))
    const status = (await screen.findByText("Filled in from standard.xml")).closest('[role="status"]') as HTMLElement
    await waitFor(() => expect(status).toHaveFocus())
    fireEvent.click(within(dialog()).getByRole("button", { name: "Clear" }))
    await waitFor(() => expect(within(dialog()).getByRole("button", { name: "Select XML File" })).toHaveFocus())
  })

  it("Clear takes the file out and empties what it filled", async () => {
    await newCost()
    drop(fixture("standard.xml"))
    await screen.findByText("Filled in from standard.xml")
    fireEvent.click(within(dialog()).getByRole("button", { name: "Clear" }))
    expect(await screen.findByText("Have the supplier's XML? Drop it here to fill in the cost")).toBeInTheDocument()
    expect(within(dialog()).getByLabelText("Description")).toHaveValue("")
    expect(within(dialog()).queryByText("standard.xml")).toBeNull()
  })
})

describe("CompanyExpensesShell: Import Invoices", () => {
  const read = (name: string, swap: Record<string, string> = {}) => {
    const text = Object.entries(swap).reduce((x, [from, to]) => x.replaceAll(from, to), readFileSync(`src/lib/__tests__/fixtures/fattura-pa/${name}`, "utf8"))
    return strToU8(text)
  }
  const pointer = (name: string) => ({ path: `users/u1/company-files/${name}`, name, kind: "xml" as const, size: 3072, uploadedAt: new Date(2026, 9, 8) })
  // Three received invoices (reverse-charge.xml is recorded already), SdI metadata, a PDF, and one the company issued.
  const zip = () =>
    new File(
      [
        zipSync({
          "IT1_standard.xml": read("standard.xml"),
          "IT2_reverse.xml": read("reverse-charge.xml"),
          "IT3_foreign.xml": read("foreign-supplier.xml"),
          "IT1_standard_metaDato.xml": strToU8("<ns2:FileMetadati/>"),
          "IT4_issued.xml": read("withholding.xml"),
          "scan.pdf": strToU8("%PDF-1.4"),
        }),
      ],
      "fatture-dicembre-2026.zip",
    )
  const open = async (picked: File | File[] = zip()) => {
    DATA.getCompanyExpenses = [...(DATA.getCompanyExpenses as CompanyExpense[]), cost({ id: "mario", description: "Mario Inventato", amount: 1000, documentRef: "7", date: d("2026-08-12"), category: "legal" })]
    DATA.getClients = [{ ...NORDWIND, vatNumber: "IT01234567890", name: "Rossi Consulting Srl" }]
    await show()
    fireEvent.change(screen.getByLabelText("Choose invoices to import"), { target: { files: Array.isArray(picked) ? picked : [picked] } })
    return screen.findByRole("dialog", { name: "Import Invoices" })
  }
  const choice = (name: string) => within(within(screen.getByRole("table")).getByRole("group", { name }))

  it("lists a zip's received invoices with the duplicate on Skip, ignores the SdI metadata, and sets the rest apart", async () => {
    const list = await open()
    expect(within(list).getByText("5 files from fatture-dicembre-2026.zip, read in your browser. Only the costs you add are uploaded, each with its file.")).toBeInTheDocument()
    const table = within(screen.getByRole("table"))
    expect(table.getAllByRole("row")).toHaveLength(1 + 3)
    expect(choice("Add or skip Studio Esempio S.r.l. 112/2026").getByRole("button", { name: "Add" })).toHaveAttribute("aria-pressed", "true")
    expect(choice("Add or skip Acme Cloud Ltd INV-8812").getByRole("button", { name: "Add" })).toHaveAttribute("aria-pressed", "true")
    expect(choice("Add or skip Mario Inventato 7").getByRole("button", { name: "Skip" })).toHaveAttribute("aria-pressed", "true")
    expect(table.getByText("Recorded already: a cost with the same document and amount, 12 Aug.")).toBeInTheDocument()
    expect(within(list).getByText("2 to add")).toBeInTheDocument()
    expect(within(list).getByText("1 skipped")).toBeInTheDocument()
    expect(within(list).getByText("2 can't be added here")).toBeInTheDocument()
    expect(within(list).getByText("€1,179.00 before VAT · €224.60 VAT · added as not paid, so they show in You Owe Suppliers")).toBeInTheDocument()
    const apart = within(within(list).getByRole("region", { name: "Not added here" }))
    expect(apart.getByText("An invoice you issued, 31/2026 to Rossi Consulting Srl: it is income, not a cost.")).toBeInTheDocument()
    expect(apart.getByRole("link", { name: "Record It as an Invoice" })).toHaveAttribute("href", "/invoices")
    expect(apart.getByText("A PDF, not a FatturaPA XML: add it on its own cost with Add Cost.")).toBeInTheDocument()
    expect(within(list).queryByText(/metaDato/)).toBeNull()
    expect(createCompanyExpense).not.toHaveBeenCalled()
  })

  it("adds only the rows set to Add, each with its file, as not paid", async () => {
    upload.mockImplementation(async (_u: string, _f: File, name: string) => pointer(name))
    const list = await open()
    fireEvent.click(within(list).getByRole("button", { name: "Add 2 Costs" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledTimes(2))
    expect(createCompanyExpense.mock.calls.map(([, input]) => [input.description, input.documentRef, input.amount, input.vat, input.accountId, input.paidByOwner, input.files.map((f: { name: string }) => f.name)])).toEqual([
      ["Studio Esempio S.r.l.", "112/2026", 1130, 224.6, null, false, ["IT1_standard.xml"]],
      ["Acme Cloud Ltd", "INV-8812", 49, 0, null, false, ["IT3_foreign.xml"]],
    ])
    expect(await screen.findByText("2 costs added.")).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: "Import Invoices" })).toBeNull()
  })

  it("adds a skipped duplicate once it is set to Add, in the category picked", async () => {
    upload.mockImplementation(async (_u: string, _f: File, name: string) => pointer(name))
    const list = await open()
    fireEvent.click(choice("Add or skip Mario Inventato 7").getByRole("button", { name: "Add" }))
    await pick(within(screen.getByRole("table")).getByRole("row", { name: /Mario Inventato/ }), "Category for Mario Inventato 7", "Marketing")
    fireEvent.click(within(list).getByRole("button", { name: "Add 3 Costs" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledTimes(3))
    expect(createCompanyExpense.mock.calls.map(([, i]) => [i.description, i.category])).toEqual([
      ["Studio Esempio S.r.l.", "other"], ["Mario Inventato", "marketing"], ["Acme Cloud Ltd", "other"],
    ])
  })

  it("stops at the first failure, names its file, and keeps the rows not yet added", async () => {
    upload.mockImplementation(async (_u: string, _f: File, name: string) => pointer(name))
    createCompanyExpense.mockResolvedValueOnce({ id: "one" }).mockRejectedValueOnce(new Error("Permission denied"))
    const list = await open()
    fireEvent.click(within(list).getByRole("button", { name: "Add 2 Costs" }))
    expect(await screen.findByText("IT3_foreign.xml could not be added")).toBeInTheDocument()
    expect(createCompanyExpense).toHaveBeenCalledTimes(2)
    const rows = within(screen.getByRole("table")).getAllByRole("row")
    expect(rows.map((r) => r.textContent).join("|")).not.toMatch(/Studio Esempio/)
    expect(within(screen.getByRole("dialog", { name: "Import Invoices" })).getByRole("button", { name: "Add 1 Cost" })).toBeEnabled()
    expect(removeFile).toHaveBeenCalledWith(pointer("IT3_foreign.xml").path)
  })

  it("opens New Cost filled with a row on Edit, takes the row out once added, and Cancel returns to the list unchanged", async () => {
    upload.mockImplementation(async (_u: string, _f: File, name: string) => pointer(name))
    await open()
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Edit Acme Cloud Ltd INV-8812" }))
    const cost_ = await screen.findByRole("dialog", { name: "New Cost" })
    expect(within(cost_).getByLabelText("Description")).toHaveValue("Acme Cloud Ltd")
    expect(screen.queryByRole("dialog", { name: "Import Invoices" })).toBeNull()
    fireEvent.click(within(cost_).getByRole("button", { name: "Cancel" }))
    await screen.findByRole("dialog", { name: "Import Invoices" })
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(1 + 3)
    expect(createCompanyExpense).not.toHaveBeenCalled()

    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Edit Acme Cloud Ltd INV-8812" }))
    const again = await screen.findByRole("dialog", { name: "New Cost" })
    fireEvent.click(within(again).getByRole("button", { name: "Add Cost" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledTimes(1))
    const list = await screen.findByRole("dialog", { name: "Import Invoices" })
    expect(within(within(list).getByRole("table")).getAllByRole("row")).toHaveLength(1 + 2)
    expect(within(list).getByRole("button", { name: "Add 1 Cost" })).toBeInTheDocument()
  })

  it("keeps the choices through Edit and back: Escape and an outside press leave the list open", async () => {
    await open()
    fireEvent.click(choice("Add or skip Acme Cloud Ltd INV-8812").getByRole("button", { name: "Skip" }))
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Edit Studio Esempio S.r.l. 112/2026" }))
    fireEvent.click(within(await screen.findByRole("dialog", { name: "New Cost" })).getByRole("button", { name: "Cancel" }))
    const list = await screen.findByRole("dialog", { name: "Import Invoices" })
    await new Promise((done) => setTimeout(done, 0))
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    fireEvent.pointerDown(document.querySelector("[data-state=open].fixed.inset-0")!)
    await new Promise((done) => setTimeout(done, 0))
    expect(list).toBeInTheDocument()
    expect(choice("Add or skip Acme Cloud Ltd INV-8812").getByRole("button", { name: "Skip" })).toHaveAttribute("aria-pressed", "true")
  })

  it("lists a file that is no invoice file apart, and opens the list with nothing to add", async () => {
    await show()
    fireEvent.change(screen.getByLabelText("Choose invoices to import"), { target: { files: [new File(["x"], "notes.txt")] } })
    const list = await screen.findByRole("dialog", { name: "Import Invoices" })
    expect(within(list).getByText("notes.txt")).toBeInTheDocument()
    expect(within(list).getByRole("button", { name: "Add 0 Costs" })).toBeDisabled()
  })

  it.each([
    ["an empty zip", () => new File([zipSync({})], "empty.zip")],
    ["a zip with no invoices in it", () => new File([zipSync({ "readme.txt": strToU8("hello") })], "docs.zip")],
  ])("says so when %s holds nothing to read, and opens no list", async (_, file) => {
    await show()
    fireEvent.change(screen.getByLabelText("Choose invoices to import"), { target: { files: [file()] } })
    // The toast store is shared: the one a test before left may be replaced as this one comes in.
    await waitFor(() => expect(screen.getByText("No invoice files in what you chose")).toBeInTheDocument())
    expect(screen.queryByRole("dialog", { name: "Import Invoices" })).toBeNull()
  })

  it("lists a received credit note, a file of several invoices and an integration document under Not added here, with why", async () => {
    const x = readFileSync("src/lib/__tests__/fixtures/fattura-pa/standard.xml", "utf8")
    const body = x.slice(x.indexOf("<FatturaElettronicaBody>"), x.lastIndexOf("</FatturaElettronicaBody>") + "</FatturaElettronicaBody>".length)
    const list = await open(
      new File(
        [
          zipSync({
            "ok.xml": read("foreign-supplier.xml"),
            "credit.xml": read("stated-rows.xml", { "09999999991": "05544332211" }),
            "two.xml": strToU8(x.replace(body, body + body)),
            "td17.xml": read("standard.xml", { "<TipoDocumento>TD01": "<TipoDocumento>TD17" }),
          }),
        ],
        "mixed.zip",
      ),
    )
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(1 + 1)
    expect(within(list).getByText("1 to add")).toBeInTheDocument()
    const apart = within(within(list).getByRole("region", { name: "Not added here" }))
    expect(apart.getByText("A credit note from Studio Esempio S.r.l., NC-7: record it by hand, since as a cost it would raise what you owe.")).toBeInTheDocument()
    expect(apart.getByText("Holds 2 invoices: only one invoice per file can be added, so none was.")).toBeInTheDocument()
    expect(apart.getByText("An integration document, 112/2026: its purchase is recorded already.")).toBeInTheDocument()
    expect(apart.queryByRole("link", { name: "Record It as an Invoice" })).toBeNull()
  })

  it("sets the same invoice twice in one zip to Skip the second time, naming the first", async () => {
    const list = await open(new File([zipSync({ "a/IT1.xml": read("standard.xml"), "b/IT1.xml": read("standard.xml") })], "twice.zip"))
    const table = within(screen.getByRole("table"))
    expect(table.getAllByRole("row")).toHaveLength(1 + 2)
    const [first, second] = table.getAllByRole("group", { name: "Add or skip Studio Esempio S.r.l. 112/2026" })
    expect(within(first!).getByRole("button", { name: "Add" })).toHaveAttribute("aria-pressed", "true")
    expect(within(second!).getByRole("button", { name: "Skip" })).toHaveAttribute("aria-pressed", "true")
    expect(table.getByText("Same document and amount as IT1.xml above.")).toBeInTheDocument()
    expect(within(list).getByText("1 to add")).toBeInTheDocument()
  })

  it("marks a cost recorded already in red and dims a skipped row", async () => {
    await open()
    const note = within(screen.getByRole("table")).getByText("Recorded already: a cost with the same document and amount, 12 Aug.")
    expect(note).toHaveClass("text-destructive")
    expect(within(screen.getByRole("table")).getByRole("row", { name: /Mario Inventato/ })).toHaveClass("opacity-60")
    expect(within(screen.getByRole("table")).getByRole("row", { name: /Studio Esempio/ })).not.toHaveClass("opacity-60")
  })

  it("names what a withholding file puts in Notes, with the amounts it states", async () => {
    await open(new File([zipSync({ "w.xml": read("withholding.xml", { "01234567890": "05544332211" }) })], "w.zip"))
    expect(within(screen.getByRole("table")).getByText("Withholding €160.00 (20%), pension fund €32.00, and stamp duty €2.00 go into Notes.")).toBeInTheDocument()
  })

  it("lists a zip it cannot open apart and still reads the others", async () => {
    const list = await open([new File(["garbage"], "bad.zip"), zip()])
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(1 + 3)
    expect(within(list).getByText("The file could not be opened as a zip.")).toBeInTheDocument()
  })

  it("lists a file over the size cap apart, in the Invoice Files words, and adds the others", async () => {
    const list = await open([new File([new Uint8Array(10 * 1024 * 1024 + 1)], "huge.xml"), new File([read("foreign-supplier.xml") as BlobPart], "ok.xml")])
    expect(within(list).getByText("huge.xml is over the 10 MB limit.")).toBeInTheDocument()
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(1 + 1)
  })

  it("draws two unreadable files of one name without a repeated key", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    await open([new File(["a"], "x.xml"), new File(["b"], "x.xml")])
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key/)
    errors.mockRestore()
  })

  it("keeps Import Invoices off until the clients are known: before then every issued invoice would read as a cost", async () => {
    let release: (v: unknown) => void = () => {}
    WRITES.getClients = () => new Promise((resolve) => (release = resolve))
    await show()
    expect(screen.getByRole("button", { name: "Import Invoices" })).toBeDisabled()
    release([])
    await waitFor(() => expect(screen.getByRole("button", { name: "Import Invoices" })).toBeEnabled())
  })

  it("keeps the band off in New Cost until the clients are known", async () => {
    let release: (v: unknown) => void = () => {}
    WRITES.getClients = () => new Promise((resolve) => (release = resolve))
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Add Cost" }))
    const form = await screen.findByRole("dialog", { name: "New Cost" })
    expect(within(form).getByRole("button", { name: "Select XML File" })).toBeDisabled()
    release([])
    await waitFor(() => expect(within(form).getByRole("button", { name: "Select XML File" })).toBeEnabled())
  })

  it("cannot be cancelled, edited or changed while the costs are being added, and says nothing twice", async () => {
    upload.mockImplementation(async (_u: string, _f: File, name: string) => pointer(name))
    let finish: (v: unknown) => void = () => {}
    createCompanyExpense.mockReset().mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const list = await open()
    fireEvent.click(within(list).getByRole("button", { name: "Add 2 Costs" }))
    await waitFor(() => expect(within(list).getByRole("button", { name: "Adding…" })).toBeDisabled())
    expect(within(list).getByRole("button", { name: "Cancel" })).toBeDisabled()
    expect(within(screen.getByRole("table")).getByRole("button", { name: "Edit Acme Cloud Ltd INV-8812" })).toBeDisabled()
    expect(within(screen.getByRole("table")).getAllByRole("button", { name: "Skip" })[0]).toBeDisabled()
    fireEvent.keyDown(list, { key: "Escape" })
    expect(screen.getByRole("dialog", { name: "Import Invoices" })).toBeInTheDocument()
    createCompanyExpense.mockResolvedValue({ id: "n" })
    finish({ id: "one" })
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledTimes(2))
    await screen.findByText("2 costs added.")
    expect(screen.getAllByText("2 costs added.")).toHaveLength(1)
  })

  it("warns before Record It as an Invoice drops a list that still has costs to add, and hands the file over only on Leave", async () => {
    const list = await open()
    const apart = within(within(list).getByRole("region", { name: "Not added here" }))
    fireEvent.click(apart.getByRole("link", { name: "Record It as an Invoice" }))
    expect(apart.getByText("Leaving drops this list: 2 costs are not added yet.")).toBeInTheDocument()
    expect(takeHandover("invoice")).toBeNull()
    fireEvent.click(apart.getByRole("link", { name: "Leave Without Adding" }))
    expect(takeHandover("invoice")?.file.name).toBe("IT4_issued.xml")
  })

  it("lets Record It as an Invoice go straight through when nothing is left to add", async () => {
    const list = await open(new File([zipSync({ "IT4_issued.xml": read("withholding.xml") })], "issued.zip"))
    fireEvent.click(within(list).getByRole("link", { name: "Record It as an Invoice" }))
    expect(within(list).queryByText(/Leaving drops this list/)).toBeNull()
    expect(takeHandover("invoice")?.file.name).toBe("IT4_issued.xml")
  })

  it("takes a row off the list when Edit, Clear and the same file again are added", async () => {
    upload.mockImplementation(async (_u: string, _f: File, name: string) => pointer(name))
    await open()
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Edit Acme Cloud Ltd INV-8812" }))
    const form = await screen.findByRole("dialog", { name: "New Cost" })
    fireEvent.click(within(form).getByRole("button", { name: "Clear" }))
    await within(form).findByText("Have the supplier's XML? Drop it here to fill in the cost")
    fireEvent.change(within(form).getByLabelText("Choose invoice XML"), { target: { files: [new File([read("foreign-supplier.xml") as BlobPart], "IT3_foreign.xml")] } })
    await within(form).findByText("Filled in from IT3_foreign.xml")
    fireEvent.click(within(form).getByRole("button", { name: "Add Cost" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledTimes(1))
    const list = await screen.findByRole("dialog", { name: "Import Invoices" })
    expect(within(within(list).getByRole("table")).queryByText("Acme Cloud Ltd")).toBeNull()
  })

  it("shows a new list after Edit, Clear and Import Invoices from the hint, not a hidden one", async () => {
    await open()
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Edit Acme Cloud Ltd INV-8812" }))
    const form = await screen.findByRole("dialog", { name: "New Cost" })
    fireEvent.click(within(form).getByRole("button", { name: "Clear" }))
    await within(form).findByText("Have the supplier's XML? Drop it here to fill in the cost")
    fireEvent.change(screen.getByLabelText("Choose invoices to import"), { target: { files: [new File([zipSync({ "n.xml": read("foreign-supplier.xml") })], "next.zip")] } })
    expect(await screen.findByRole("dialog", { name: "Import Invoices" })).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: "New Cost" })).toBeNull()
  })
})
