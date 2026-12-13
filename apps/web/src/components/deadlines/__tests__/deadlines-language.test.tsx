/**
 * The Deadlines page in Italian, over the clock of deadlines-shell.test.tsx (Thursday 15 October 2026): the heading, the
 * periods, a row's chip and action, the Next 30 days strip, the calendar, a toast, and the form with its error and its
 * delete confirmation. The English behaviour is in deadlines-shell.test.tsx.
 */
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { client, contract } from "@/components/crm/__tests__/solution-fixtures"
import { DeadlinesShell } from "@/components/deadlines/deadlines-shell"
import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import type { CompanyDeadline, Invoice, Opportunity, Task } from "@/types"

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
const DATA: Record<string, unknown> = {}
const CALLS: [string, unknown[]][] = []
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy({}, { get: (_db, method) => (...args: unknown[]) => (CALLS.push([String(method), args]), Promise.resolve(DATA[String(method)] ?? [])) }),
  }),
}))

const at = new Date(2026, 0, 1)
const oct = (d: number) => new Date(2026, 9, d)
const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "clientId" | "number" | "amount" | "vat">) =>
  ({ userId: "u1", engagementId: null, fromMonth: null, yearMonth: "2026-09", dueDate: null, paidDate: null, paidAccountId: null, createdAt: at, updatedAt: at, ...o }) as Invoice
const task = (o: Partial<Task> & Pick<Task, "id" | "clientId" | "title">): Task => ({
  userId: "u1", engagementId: null, dueDate: null, notes: null, isDone: false, startedAt: null, labels: [], createdAt: at, updatedAt: at, ...o,
})
const deadline = (o: Partial<CompanyDeadline> & Pick<CompanyDeadline, "id" | "title" | "date">): CompanyDeadline => ({
  userId: "u1", kind: "admin", amount: null, notes: null, isDone: false, createdAt: at, updatedAt: at, ...o,
})
const deal: Opportunity = {
  id: "o1", userId: "u1", clientId: "c3", title: "Graph RAG Assistant", stage: "proposal", probability: 40, dailyRate: 520,
  estimatedDaysPerMonth: 8, estimatedDurationMonths: 4, expectedStartMonth: null, vatApplicable: true, nextActionDate: oct(17),
  nextActionNote: null, notes: null, lostReason: null, closedAt: null, engagementId: null, createdAt: at, updatedAt: at,
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 9, 15, 10))
})
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))
beforeEach(() => {
  CALLS.length = 0
  DATA.getClients = [client("c1", "Nordwind Retail S.p.A."), client("c3", "Vela Analytics Srl")]
  DATA.getEngagements = [contract("e1", "c1", "Product Graph")]
  DATA.getOpportunities = [deal]
  DATA.getInvoices = [
    invoice({ id: "i27", clientId: "c3", number: "27/2026", amount: 1440, vat: 316.8, dueDate: oct(5) }),
    invoice({ id: "i26", clientId: "c1", number: "26/2026", amount: 4500, vat: 990, dueDate: oct(31), paidDate: oct(9) }),
  ]
  DATA.getTasks = [task({ id: "t1", clientId: "c1", title: "Chiamata", dueDate: oct(12) })]
  DATA.getCompanyDeadlines = [
    deadline({ id: "d1", title: "Versamento F24", date: oct(16), kind: "tax", amount: 480 }),
    deadline({ id: "d3", title: "Bilancio", date: new Date(2026, 8, 30), amount: 150, isDone: true }),
  ]
})

async function show() {
  cleanup()
  useSettingsStore.setState({ language: "it" })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <DeadlinesShell />
        <Toaster />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  await screen.findByRole("heading", { name: "Scadenze", level: 1 })
}
const text = (el: HTMLElement) => el.textContent!.replace(/[  ]/g, " ")
const row = (name: string) => screen.getByRole("listitem", { name })

describe("the Deadlines page in Italian", () => {
  it("words the heading, the filters, the views, the periods and the footer", async () => {
    await show()
    expect(screen.getByText("Le tue scadenze, i follow-up, le scadenze delle fatture e i budget in esaurimento, in un solo elenco.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Nuova scadenza" })).toBeInTheDocument()
    expect(screen.getByRole("searchbox", { name: "Cerca scadenze" })).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Elenco" })).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: "Calendario" })).toBeInTheDocument()
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Prossimi 30 giorni", "Scadute", "Questa settimana", "Fatte"])
    expect(text(screen.getByRole("region", { name: "Questa settimana" }))).toMatch(/^Questa settimana215–18 ott/)
    expect(text(screen.getByRole("region", { name: "Scadute" }))).toMatch(/^Scadute2prima di oggi/)
    expect(text(document.body)).toContain("Vengono salvate solo le tue scadenze e le scadenze delle fatture.")
  })

  it("words a row's chip, owner, pill and action", async () => {
    await show()
    const late = row("Fattura 27/2026")
    expect(late).toHaveTextContent("Scaduta")
    expect(late).toHaveTextContent("FatturaVela Analytics Srl")
    expect(within(late).getByRole("button", { name: "Segna come pagata" })).toBeInTheDocument()
    const mine = row("Versamento F24")
    expect(mine).toHaveTextContent("FiscaleTua")
    expect(within(mine).getByRole("button", { name: "Segna come fatta" })).toBeInTheDocument()
    expect(within(mine).getByText("16 ottobre 2026")).toHaveClass("sr-only")
    expect(row("Fattura 26/2026")).toHaveTextContent("Pagata il 9 ott")
    expect(within(row("Fattura 26/2026")).getByRole("button", { name: "Segna come non pagata" })).toBeInTheDocument()
    expect(within(row("Bilancio")).getByRole("button", { name: "Riapri" })).toBeInTheDocument()
    expect(within(row("Chiamata")).getByRole("button", { name: "Segna come fatta" })).toBeInTheDocument()
  })

  it("sums the next 30 days in Italian, each noun agreeing with its count", async () => {
    await show()
    const strip = screen.getByRole("region", { name: "Prossimi 30 giorni" })
    expect(text(strip)).toContain("Da incassare+1.756,80 €1 fattura")
    expect(text(strip)).toContain("Da pagare−480,00 €1 tua scadenza")
    expect(text(strip)).toContain("15 ott – 14 nov")
    expect(within(strip).getByRole("link", { name: /^Scadute\s*2\s*1 fattura, 1 attività/ })).toHaveAttribute("href", "#overdue")
  })

  it("says a row was marked done in Italian, with its Undo", async () => {
    await show()
    fireEvent.click(within(row("Versamento F24")).getByRole("button", { name: "Segna come fatta" }))
    expect(await screen.findByText("Fatto: Versamento F24.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Annulla" })).toBeInTheDocument()
  })

  it("shows the calendar's month, weekdays, day names and sources in Italian", async () => {
    await show()
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Calendario" }))
    expect(screen.getByText("Ottobre 2026")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Mese precedente" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Oggi" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "5 ottobre 2026, 1 elemento, 1 in ritardo" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "16 ottobre 2026, 1 elemento" })).toBeInTheDocument()
    expect(screen.getByRole("list", { name: "Origini" })).toHaveTextContent("TueFollow-upFattureAttivitàBudget")
    fireEvent.click(screen.getByRole("button", { name: "16 ottobre 2026, 1 elemento" }))
    expect(screen.getByRole("heading", { level: 2, name: "Venerdì 16 ottobre 2026" })).toBeInTheDocument()
  })

  it("refuses an empty title in Italian and asks before deleting", async () => {
    await show()
    fireEvent.click(screen.getByRole("button", { name: "Nuova scadenza" }))
    const dialog = await screen.findByRole("dialog", { name: "Nuova scadenza" })
    for (const label of ["Cosa scade", "Data", "Tipo", "Importo", "Note"]) expect(within(dialog).getByText(label)).toBeInTheDocument()
    expect(within(dialog).getByPlaceholderText("es. Parcella del commercialista T3")).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: "Aggiungi scadenza" }))
    expect(await within(dialog).findByText("Il titolo è obbligatorio")).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: "Annulla" }))

    fireEvent.click(within(row("Versamento F24")).getByRole("button", { name: "Versamento F24" }))
    const edit = await screen.findByRole("dialog", { name: "Modifica scadenza" })
    fireEvent.click(within(edit).getByRole("button", { name: "Elimina scadenza" }))
    const confirm = await screen.findByRole("alertdialog", { name: "Elimina scadenza" })
    expect(confirm).toHaveTextContent('"Versamento F24" viene rimossa dal calendario.')
    await waitFor(() => expect(within(confirm).getByRole("button", { name: "Annulla" })).toBeInTheDocument())
  })
})
