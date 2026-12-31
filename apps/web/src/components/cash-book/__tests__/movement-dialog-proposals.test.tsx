/**
 * Add Movement opened from a Check Balance proposal: the type and record are set, the bank line's day, account
 * and amount are in, and nothing is written until Mark Paid or Save. Made-up company and lines.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { MovementDialog, type MovementPreset } from "../movement-dialog"

import type { CompanyAccount, CompanyExpense, Invoice } from "@/types"

const updateInvoice = vi.fn()
const createCompanyExpense = vi.fn()
const createCompanyMovement = vi.fn()
// Mark Paid reads the invoices again before writing.
let stored: Invoice[] = []
const getInvoices = async () => stored
const WRITES: Record<string, unknown> = { updateInvoice, createCompanyExpense, createCompanyMovement, getInvoices }
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => WRITES[String(method)] ?? (() => Promise.resolve([])) }) }),
}))

const at = new Date(2026, 4, 1)
const d = (day: string) => new Date(`${day}T00:00:00`)
const account = (id: string, name: string): CompanyAccount => ({
  id, userId: "u1", name, openingBalance: 0, openingDate: d("2026-11-01"), statementBalance: null, statementDate: null,
  importRef: null, createdAt: at, updatedAt: at,
})
const ACCOUNTS = [account("second", "Second Account"), account("main", "Main Account")]
const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "number" | "amount" | "vat">): Invoice => ({
  userId: "u1", clientId: "nordwind", engagementId: null, fromMonth: null, yearMonth: "2026-11", dueDate: null,
  paidDate: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const expense = (o: Partial<CompanyExpense> & Pick<CompanyExpense, "id" | "amount">): CompanyExpense => ({
  userId: "u1", description: "Cost", category: "other", date: d("2026-11-05"), isRecurring: false, recurrenceMonths: null,
  notes: null, accountId: null, paidByOwner: false, vat: null, documentRef: null, project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const INVOICES = [invoice({ id: "i41", number: "41/2026", amount: 2500, vat: 550 }), invoice({ id: "i38", number: "38/2026", amount: 1000, vat: 220 })]
const EXPENSES = [
  expense({ id: "bill", description: "Verdi Grafica Srl", category: "other", amount: 1110, vat: 244.6, documentRef: "245/A", project: "Rebrand" }),
  expense({ id: "fibre", description: "Fibre Internet", category: "software", amount: 30, vat: 6.6, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-09") }),
]

function show(preset: MovementPreset, invoices: Invoice[] = INVOICES, expenses: CompanyExpense[] = EXPENSES) {
  stored = invoices
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MovementDialog
        userId="u1" open onOpenChange={() => {}} movement={null} preset={preset} accounts={ACCOUNTS} movements={[]}
        expenses={expenses} loans={[]} invoices={invoices} engagements={[]} clients={[{ id: "nordwind", name: "Nordwind Retail S.p.A." }]}
      />
    </QueryClientProvider>,
  )
  return screen.getByRole("dialog", { name: "Add Movement" })
}
const bank = { bankLine: true as const, accountId: "main" }
/** Radix Select by keyboard: happy-dom has no pointer capture. */
async function pick(scope: HTMLElement, label: string, option: string) {
  fireEvent.keyDown(within(scope).getByRole("combobox", { name: label }), { key: "Enter" })
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
}

beforeAll(() => vi.setSystemTime(new Date(2026, 11, 20, 12)))
afterAll(() => vi.useRealTimers())
afterEach(cleanup)
beforeEach(() => {
  updateInvoice.mockReset().mockResolvedValue({})
  createCompanyExpense.mockReset().mockResolvedValue({ id: "new" })
  createCompanyMovement.mockReset().mockResolvedValue({ id: "new" })
})

describe("Add Movement from a proposal", () => {
  it("opens on Client Invoice Payment with the invoice, the bank day, the account and the amount, and writes only on Mark Paid", async () => {
    const dialog = show({
      ...bank, direction: "in", amount: 3050, date: "2026-12-03", description: "BONIFICO DA NORDWIND RETAIL S.P.A. SALDO FATT. 41/2026",
      pays: { type: "invoice", invoiceId: "i41", because: "the invoice's number is in the description" },
    })
    expect(within(dialog).getByText("From the bank line of 03/12/2026")).toBeInTheDocument()
    expect(within(dialog).getByText(/BONIFICO DA NORDWIND RETAIL S\.P\.A\. SALDO FATT\. 41\/2026, €3,050\.00 into Main Account\. Proposed because the invoice's number is in the description: check it, then Mark Paid\./)).toBeInTheDocument()
    expect(within(dialog).getByRole("combobox", { name: "Type" })).toHaveTextContent("Client Invoice Payment")
    expect(within(dialog).getByRole("combobox", { name: "Invoice" })).toHaveTextContent("41/2026 · Nordwind Retail S.p.A. · €3,050.00")
    expect(within(dialog).getByLabelText("Paid on")).toHaveValue("2026-12-03")
    expect(within(dialog).getByRole("combobox", { name: "Into Account" })).toHaveTextContent("Main Account")
    expect(within(dialog).getByLabelText("Amount Received")).toHaveValue(3050)
    expect(updateInvoice).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole("button", { name: "Mark Paid" }))
    await waitFor(() => expect(updateInvoice).toHaveBeenCalledWith("u1", "i41", { paidDate: d("2026-12-03"), paidAccountId: "main" }))
    expect(createCompanyExpense).not.toHaveBeenCalled()
  })

  it("books the €5 an invoice is short as a bank fee on the bank day", async () => {
    const dialog = show({
      ...bank, direction: "in", amount: 1215, date: "2026-12-17", description: "BONIFICO DA ROSSI CONSULTING SRL",
      pays: { type: "invoice", invoiceId: "i38", because: "the client's name is in the description" },
    })
    expect(within(dialog).getByLabelText("Amount Received")).toHaveValue(1215)
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark Paid" }))
    await waitFor(() => expect(updateInvoice).toHaveBeenCalledWith("u1", "i38", { paidDate: d("2026-12-17"), paidAccountId: "main" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ category: "bank_fees", amount: 5, date: d("2026-12-17"), accountId: "main" })),
    )
  })

  it("opens on Supplier Invoice Payment with the supplier invoice and saves it as that payment", async () => {
    const dialog = show({
      ...bank, direction: "out", amount: 1354.6, date: "2026-12-11", description: "BONIFICO A FAVORE DI VERDI GRAFICA SRL FT 245/A",
      pays: { type: "supplier_payment", expenseId: "bill", because: "it is what 245/A still owes" },
    })
    expect(within(dialog).getByRole("combobox", { name: "Type" })).toHaveTextContent("Supplier Invoice Payment")
    expect(within(dialog).getByRole("combobox", { name: "Supplier Invoice" })).toHaveTextContent("245/A")
    expect(within(dialog).getByLabelText(/^Amount/)).toHaveValue(1354.6)
    expect(createCompanyMovement).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(createCompanyMovement).toHaveBeenCalledWith("u1", expect.objectContaining({
        kind: "supplier_payment", direction: "out", amount: 1354.6, date: d("2026-12-11"), accountId: "main", expenseId: "bill",
        description: "BONIFICO A FAVORE DI VERDI GRAFICA SRL FT 245/A", documentRef: "245/A", project: "Rebrand",
      })),
    )
  })

  it("opens on Cost paying the recurring cost, with its VAT, and saves a payment linked to it", async () => {
    const dialog = show({
      ...bank, direction: "out", amount: 36.6, date: "2026-12-09", description: "ADDEBITO SDD FIBRANET SPA CANONE DICEMBRE",
      pays: { type: "cost", estimateId: "fibre", because: "it is Fibre Internet's amount in December, VAT included" },
    })
    expect(within(dialog).getByRole("combobox", { name: "Type" })).toHaveTextContent("Cost")
    expect(within(dialog).getByRole("combobox", { name: "Pays Recurring Cost" })).toHaveTextContent("Fibre Internet · €30.00")
    expect(createCompanyExpense).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({
        recurringExpenseId: "fibre", amount: 30, vat: 6.6, category: "software", date: d("2026-12-09"), accountId: "main",
        description: "ADDEBITO SDD FIBRANET SPA CANONE DICEMBRE",
      })),
    )
  })

  it("opens a bank line with no proposal as before: income or cost, no band", () => {
    const dialog = show({ ...bank, direction: "in", amount: 20, date: "2026-12-04", description: "Refund" })
    expect(within(dialog).getByRole("combobox", { name: "Type" })).toHaveTextContent("Rent & Other Income")
    expect(within(dialog).queryByText(/From the bank line/)).not.toBeInTheDocument()
  })
})

describe("Add Movement from a proposal: the edges", () => {
  const credit = invoice({ id: "nc", number: "NC 5", amount: -200, vat: -44 })
  const withCredit = [invoice({ id: "i5", number: "5/2026", amount: 1000, vat: 220 }), credit]
  const forFive = (amount: number): MovementPreset => ({
    ...bank, direction: "in", amount, date: "2026-12-14", description: "BONIFICO", pays: { type: "invoice", invoiceId: "i5", because: "its total is the amount" },
  })

  it("settles the open credit note with the invoice when the line is the invoice net of it", async () => {
    const dialog = show(forFive(976), withCredit)
    expect(within(dialog).getByLabelText("Amount Received")).toHaveValue(976)
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark Paid" }))
    await waitFor(() => expect(updateInvoice).toHaveBeenCalledTimes(2))
    expect(updateInvoice).toHaveBeenCalledWith("u1", "i5", { paidDate: d("2026-12-14"), paidAccountId: "main" })
    expect(updateInvoice).toHaveBeenCalledWith("u1", "nc", { paidDate: d("2026-12-14"), paidAccountId: "main" })
    expect(createCompanyExpense).not.toHaveBeenCalled()
  })

  it("leaves the credit note open when the line is the invoice's whole total", async () => {
    const dialog = show(forFive(1220), withCredit)
    expect(within(dialog).getByLabelText("Amount Received")).toHaveValue(1220)
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark Paid" }))
    await waitFor(() => expect(updateInvoice).toHaveBeenCalledTimes(1))
    expect(updateInvoice).toHaveBeenCalledWith("u1", "i5", { paidDate: d("2026-12-14"), paidAccountId: "main" })
  })

  it("keeps the bank line's day and account when another invoice is picked, and its amount only if that one fits", async () => {
    const dialog = show({ ...bank, accountId: "second", direction: "in", amount: 3050, date: "2026-12-03", description: "BONIFICO", pays: { type: "invoice", invoiceId: "i41", because: "its total is the amount" } })
    await pick(dialog, "Invoice", "38/2026 · Nordwind Retail S.p.A. · €1,220.00")
    expect(within(dialog).getByLabelText("Paid on")).toHaveValue("2026-12-03")
    expect(within(dialog).getByRole("combobox", { name: "Into Account" })).toHaveTextContent("Second Account")
    expect(within(dialog).getByLabelText("Amount Received")).toHaveValue(1220)
  })

  it("scales the recurring cost's VAT with its price in force", async () => {
    const fibre = expense({ id: "fibre", description: "Fibre Internet", category: "software", amount: 30, vat: 6.6, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-09"), priceChanges: [{ from: "2026-07", amount: 40 }] })
    const dialog = show({ ...bank, direction: "out", amount: 48.8, date: "2026-12-09", description: "ADDEBITO SDD", pays: { type: "cost", estimateId: "fibre", because: "it is Fibre's amount" } }, INVOICES, [fibre])
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(createCompanyExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ recurringExpenseId: "fibre", amount: 40, vat: 8.8 })))
  })

  it("offers no Save & Add Another over a proposal", () => {
    const dialog = show({ ...bank, direction: "out", amount: 1354.6, date: "2026-12-11", description: "FT 245/A", pays: { type: "supplier_payment", expenseId: "bill", because: "it is what 245/A still owes" } })
    expect(within(dialog).queryByRole("button", { name: "Save & Add Another" })).not.toBeInTheDocument()
    cleanup()
    expect(within(show({ ...bank, direction: "out", amount: 20, date: "2026-12-11", description: "FEE" })).getByRole("button", { name: "Save & Add Another" })).toBeInTheDocument()
  })

  it("starts over on another record whatever order the proposal's fields come in", () => {
    const line = { ...bank, direction: "in" as const, amount: 3050, date: "2026-12-03", description: "BONIFICO" }
    const { rerender } = render(<Host preset={{ ...line, pays: { because: "x", type: "invoice", invoiceId: "i41" } }} />)
    expect(screen.getByRole("combobox", { name: "Invoice" })).toHaveTextContent("41/2026")
    rerender(<Host preset={{ ...line, pays: { because: "x", type: "invoice", invoiceId: "i38" } }} />)
    expect(screen.getByRole("combobox", { name: "Invoice" })).toHaveTextContent("38/2026")
  })
})

function Host({ preset }: { preset: MovementPreset }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <MovementDialog
        userId="u1" open onOpenChange={() => {}} movement={null} preset={preset} accounts={ACCOUNTS} movements={[]}
        expenses={EXPENSES} loans={[]} invoices={INVOICES} engagements={[]} clients={[{ id: "nordwind", name: "Nordwind Retail S.p.A." }]}
      />
    </QueryClientProvider>
  )
}
