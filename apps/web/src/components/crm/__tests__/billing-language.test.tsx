/**
 * The /invoices page in both languages, over a fixed clock (15 Sep 2026): Acme has August hours to invoice,
 * one invoice overdue (due 31 Aug), one paid, one credit note. The page's figures are billing-shell.test.tsx's;
 * this checks the words, the dialogs' and the dates' language.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { BillingShell } from "../billing-shell"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/invoices",
}))

const at = new Date(2026, 8, 1)
const invoice = (o: Record<string, unknown>) => ({
  userId: "u1", clientId: "c1", engagementId: null, fromMonth: null, dueDate: null, paidDate: null, paidAccountId: null,
  files: [], createdAt: at, updatedAt: at, ...o,
})
const DATA: Record<string, unknown> = {
  getClients: [{ id: "c1", userId: "u1", name: "Acme", vatNumber: null, email: null, contactName: null, contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at }],
  getEngagements: [
    { id: "e1", userId: "u1", clientId: "c1", name: "Platform", opportunityId: null, dailyRate: 500, vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 10, startMonth: null, endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at },
  ],
  getTimecards: [{ id: "e1_2026-08-10", userId: "u1", engagementId: "e1", date: "2026-08-10", hours: 16, notes: null, createdAt: at, updatedAt: at }],
  getInvoices: [
    invoice({ id: "i1", number: "15/2026", yearMonth: "2026-07", amount: 1000, vat: 220, dueDate: new Date(2026, 7, 31) }),
    invoice({ id: "i2", number: "14/2026", yearMonth: "2026-06", amount: 500, vat: 110, paidDate: new Date(2026, 6, 10) }),
    invoice({ id: "i3", number: "NC 1/2026", yearMonth: "2026-08", amount: -100, vat: -22 }),
  ],
}
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 8, 15)))
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))

function renderPage(language: "en" | "it") {
  useSettingsStore.setState({ language })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <LocaleProvider>
      <QueryClientProvider client={client}>
        <BillingShell />
      </QueryClientProvider>
    </LocaleProvider>,
  )
}
const text = (el: HTMLElement) => el.textContent!.replace(/ /g, " ")

describe.each([
  {
    language: "it" as const,
    h1: "Fatture", create: "Crea fattura", ready: "Pronte da fatturare", tabs: ["Tutte 3", "Non pagate 2", "Scadute 1", "Pagate 1"],
    overdue: "Scaduta · scadenza 31 ago", paid: "Pagata il 10 lug", credit: "Nota di credito · aperta",
    columns: ["Numero", "Cliente", "Periodo", "Imponibile", "IVA", "Totale", "Stato"], total: "3 fatture", unpaid: "non pagate",
    readyCard: "Crea fattura per Acme, agosto 2026", chart: "Fatturato per mese", search: "Cerca fatture", amount: "1.220,00",
    title: "Registra fattura", customersFirst: "I clienti con ore da fatturare vengono per primi.", cancel: "Annulla",
    numberLabel: "Numero fattura", netLabel: "Importo netto", amounts: "Importi",
    netHint: "Prima dell'IVA. Ore 1.000,00 € + note di credito 100,00 € non ancora rifatturate = 1.100,00 €.", numberError: "Inserisci il numero stampato sulla fattura.",
  },
  {
    language: "en" as const,
    h1: "Invoices", create: "Create Invoice", ready: "Ready to Invoice", tabs: ["All 3", "Unpaid 2", "Overdue 1", "Paid 1"],
    overdue: "Overdue · due 31 Aug", paid: "Paid 10 Jul", credit: "Credit note · open",
    columns: ["Number", "Customer", "Period", "Net", "VAT", "Total", "Status"], total: "3 invoices", unpaid: "unpaid",
    readyCard: "Create Invoice for Acme, August 2026", chart: "Invoiced by Month", search: "Search invoices", amount: "1,220.00",
    title: "Record Invoice", customersFirst: "Customers with hours to invoice come first.", cancel: "Cancel",
    numberLabel: "Invoice number", netLabel: "Net amount", amounts: "Amounts",
    netHint: "Before VAT. Hours €1,000.00 + credit notes €100.00 not yet re-invoiced = €1,100.00.", numberError: "Enter the number printed on the invoice.",
  },
])("the invoices page under $language", (w) => {
  it("reads its heading, main action, sections, tabs and search in the language", async () => {
    renderPage(w.language)
    expect(await screen.findByRole("heading", { name: w.h1, level: 1 })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.create })).toHaveAttribute("aria-haspopup", "dialog")
    expect(screen.getByRole("heading", { name: w.ready })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: w.chart })).toBeInTheDocument()
    for (const name of w.tabs) expect(screen.getByRole("tab", { name })).toBeInTheDocument()
    expect(screen.getByRole("searchbox", { name: w.search })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.readyCard })).toBeInTheDocument()
  })

  it("reads the table's columns, statuses, footer and money in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { name: w.h1, level: 1 })
    const table = screen.getByRole("table")
    for (const name of w.columns) expect(within(table).getByRole("columnheader", { name })).toBeInTheDocument()
    const body = text(table)
    for (const status of [w.overdue, w.paid, w.credit]) expect(body).toContain(status)
    expect(body).toContain(w.total)
    expect(body).toContain(w.unpaid)
    expect(body).toContain(w.amount)
  })

  it("asks for the customer first in the sheet the main action opens", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { name: w.h1, level: 1 })
    fireEvent.click(screen.getByRole("button", { name: w.create }))
    const sheet = await screen.findByRole("dialog")
    expect(sheet).toHaveAccessibleName(w.title)
    expect(within(sheet).getByText(w.customersFirst)).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: w.cancel })).toBeInTheDocument()
  })

  it("opens a Ready card on its form, labelled, hinted and totalled in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { name: w.h1, level: 1 })
    fireEvent.click(screen.getByRole("button", { name: w.readyCard }))
    const sheet = await screen.findByRole("dialog")
    for (const label of [w.numberLabel, w.netLabel]) expect(within(sheet).getByLabelText(label)).toBeInTheDocument()
    expect(within(sheet).getByRole("heading", { name: w.amounts })).toBeInTheDocument()
    expect(sheet).toHaveTextContent(w.netHint)
    expect(within(sheet).getByRole("button", { name: w.title })).toBeInTheDocument()
    // The form's own error, from the zod schema, in the language.
    fireEvent.change(within(sheet).getByLabelText(w.numberLabel), { target: { value: "" } })
    fireEvent.click(within(sheet).getByRole("button", { name: w.title }))
    expect(await within(sheet).findByText(w.numberError)).toBeInTheDocument()
  })
})
