/**
 * The Costs page in both languages, over a fixed clock (8 Oct 2026): a Google estimate paid in October, a supplier
 * invoice half paid, a fridge on the owner's card and a shareholder loan. The figures are
 * company-expenses-shell.test.tsx's; this checks the words, the dialogs' and the dates' language.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { CompanyExpensesShell } from "../company-expenses-shell"

const at = new Date(2026, 4, 1)
const d = (day: string) => new Date(`${day}T00:00:00`)
const cost = (o: Record<string, unknown>) => ({
  userId: "u1", category: "other", date: d("2026-10-05"), isRecurring: false, recurrenceMonths: null, notes: null, accountId: null,
  paidByOwner: false, vat: 0, documentRef: null, project: null, recurringExpenseId: null, dateEstimated: false, importRef: null,
  collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const DATA: Record<string, unknown> = {
  getCompanyAccounts: [
    { id: "main", userId: "u1", name: "Main Bank", openingBalance: 1000, openingDate: d("2026-09-01"), statementBalance: null, statementDate: null, importRef: null, createdAt: at, updatedAt: at },
  ],
  getCompanyExpenses: [
    cost({ id: "google", description: "Google Workspace", category: "software", amount: 12, vat: null, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-01") }),
    cost({ id: "oct", description: "Google, October", category: "software", amount: 12, vat: 2.64, accountId: "main", recurringExpenseId: "google" }),
    cost({ id: "bill", description: "Renovation", amount: 12000, documentRef: "FPR 40/26", project: "Flat Rental", date: d("2026-10-03") }),
    cost({ id: "fridge", description: "Fridge", category: "office_supplies", amount: 480, paidByOwner: true }),
  ],
  getCompanyLoans: [
    { id: "l1", userId: "u1", description: "Shareholder loan", direction: "to_company", amount: 5000, date: d("2026-10-02"), notes: null, accountId: "main", dateEstimated: false, importRef: null, createdAt: at, updatedAt: at },
  ],
  getCompanyMovements: [],
}
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }), files: {} }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 9, 8, 12)))
afterAll(() => vi.useRealTimers())
afterEach(() => {
  cleanup()
  useSettingsStore.setState({ language: "en" })
})

async function show(language: "en" | "it", h1: string) {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CompanyExpensesShell />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  await screen.findByRole("heading", { name: h1, level: 1 })
}

describe.each([
  {
    language: "it" as const, h1: "Costi", add: "Aggiungi costo", addRecurring: "Aggiungi costo ricorrente",
    tiles: ["Costi singoli", "Su base annua", "Devi ai fornitori", "La SRL ti deve"], paid: "Pagata per ott", month: "ottobre 2026",
    loan: "Finanziamento soci", lend: "Presta alla SRL", software: "Software e strumenti", fields: ["Descrizione", "Categoria", "Pagato da"],
    title: "Nuovo costo", error: "Descrivi il costo.", submit: "Aggiungi costo", cancel: "Annulla", every: "Ogni mese · da gen 2026", aMonth: "al mese", amount: /^Importo/, blankLoan: "Finanziamento soci", every3: /^Ogni \(mesi\)/, next: "Prossimi pagamenti: ott 2026, gen 2027, apr 2027, lug 2027 · 40,00 € in tutto · Altri costi del Piano a ott 2026",
  },
  {
    language: "en" as const, h1: "Costs", add: "Add Cost", addRecurring: "Add Recurring Cost",
    tiles: ["One-Off Costs", "Annualized", "You Owe Suppliers", "SRL Owes You"], paid: "Paid for Oct", month: "October 2026",
    loan: "Shareholder Loan", lend: "Lend to SRL", software: "Software & Tools", fields: ["Description", "Category", "Paid From"],
    title: "New Cost", error: "Describe the cost.", submit: "Add Cost", cancel: "Cancel", every: "Every month · since Jan 2026", aMonth: "a month", amount: /^Amount/, blankLoan: "Shareholder loan", every3: /^Every \(Months\)/, next: "Next payments: Oct 2026, Jan 2027, Apr 2027, Jul 2027 · €40.00 in all · Plan other costs in Oct 2026",
  },
])("the Costs page in $language", (c) => {
  it("words the heading, the figures, the recurring card, the month and the loan in the language", async () => {
    await show(c.language, c.h1)
    expect(screen.getByRole("button", { name: c.add })).toBeTruthy()
    expect(screen.getByRole("button", { name: c.addRecurring })).toBeTruthy()
    const summary = within(screen.getByRole("region", { name: c.language === "it" ? "Riepilogo" : "Summary" }))
    for (const label of c.tiles) expect(summary.getByText(label)).toBeTruthy()
    expect(screen.getByText(c.paid)).toBeTruthy()
    expect(screen.getByText(c.every)).toBeTruthy()
    // A monthly cost with no VAT: the line under its figure is the unit, with nothing after it.
    // The row and the card both say it: the unit and nothing after it.
    expect(screen.getAllByText(new RegExp(`^${c.aMonth}`)).map((el) => el.textContent)).toEqual([c.aMonth, c.aMonth])
    expect(screen.getAllByText(c.month, { exact: false }).length).toBeGreaterThan(0)
    expect(screen.getByRole("heading", { name: c.loan })).toBeTruthy()
    expect(screen.getByRole("button", { name: c.lend })).toBeTruthy()
  })

  it("opens Add Cost in the language, its category list and its validation included", async () => {
    await show(c.language, c.h1)
    fireEvent.click(screen.getByRole("button", { name: c.add }))
    const dialog = await screen.findByRole("dialog", { name: c.title })
    for (const field of c.fields) expect(within(dialog).getAllByText(field, { exact: false }).length).toBeGreaterThan(0)
    fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0], { key: "Enter" })
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toContain(c.software)
    fireEvent.keyDown(screen.getAllByRole("option")[0], { key: "Escape" })
    fireEvent.click(within(dialog).getByRole("button", { name: c.submit }))
    await waitFor(() => expect(within(dialog).getByText(c.error)).toBeTruthy())
    expect(within(dialog).getByRole("button", { name: c.cancel })).toBeTruthy()
  })

  it("words the recurring cost's preview of its next payments in the language", async () => {
    await show(c.language, c.h1)
    fireEvent.click(screen.getByRole("button", { name: c.addRecurring }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(c.amount), { target: { value: "10" } })
    fireEvent.change(within(dialog).getByLabelText(c.every3), { target: { value: "3" } })
    const line = await within(dialog).findByText((text) => text.replace(/ /g, " ").startsWith(c.next))
    expect(line).toBeTruthy()
  })

  it("offers the loan's default description in the language its blank one is saved in", async () => {
    await show(c.language, c.h1)
    fireEvent.click(screen.getByRole("button", { name: c.lend }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByPlaceholderText(c.blankLoan)).toBeTruthy()
  })
})
