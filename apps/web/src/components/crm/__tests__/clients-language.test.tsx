/**
 * The Clients page in both languages, over a fixed clock (15 Sep 2026): Acme has an active contract and one
 * invoice overdue (due 31 Aug), Beta has a deal and no contract. The figures are clients-shell.test.tsx's;
 * this checks the words: the page, the summary line, the cards, the delete dialog and the form New Client opens.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { ClientsShell } from "../clients-shell"
import { client, contract } from "./solution-fixtures"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/clients",
}))
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: () => true }))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))

const at = new Date(2026, 0, 1)
const DATA: Record<string, unknown> = {
  getClients: [client("c1", "Acme"), client("c2", "Beta")],
  getEngagements: [{ ...contract("e1", "c1", "Platform"), dailyRate: 500 }],
  getInvoices: [{
    id: "i1", userId: "u1", clientId: "c1", engagementId: null, number: "15/2026", fromMonth: null, yearMonth: "2026-07", amount: 1000, vat: 220,
    dueDate: new Date(2026, 7, 31), paidDate: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at,
  }],
  getOpportunities: [{
    id: "o1", userId: "u1", clientId: "c2", title: "Forecasting PoC", stage: "proposal", probability: 40, dailyRate: 500, estimatedDaysPerMonth: 10,
    estimatedDurationMonths: 3, expectedStartMonth: null, vatApplicable: true, nextActionDate: null, nextActionNote: null, notes: null,
    lostReason: null, closedAt: null, engagementId: null, createdAt: at, updatedAt: at,
  }],
  getMeetings: [{ id: "m1", userId: "u1", clientId: "c1", engagementId: null, date: "2026-09-10", time: null, health: "green", text: "Kickoff", createdAt: at, updatedAt: at }],
  getTasks: [],
}
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 8, 15)))
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))

function renderPage(language: "en" | "it") {
  useSettingsStore.setState({ language })
  return render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClientsShell />
      </QueryClientProvider>
    </LocaleProvider>,
  )
}
const text = (el: HTMLElement) => el.textContent!.replace(/ /g, " ")

describe.each([
  {
    language: "it" as const, subtitle: "Per chi lavori, cosa è firmato e cosa è dovuto.", newContract: "Nuovo contratto", newClient: "Nuovo cliente",
    summary: ["1 contratto attivo", "al mese a piano", "non pagate, 1 scaduta", "Vedi fatture", "0 attività aperte"],
    tabs: ["Tutti 2", "Attivi 1", "Potenziali 1", "Inattivi 0"], search: "Cerca clienti",
    card: ["Attivo", "Potenziale", "Ultimo incontro verde · 10 set", "1 contratto attivo", "Scaduta · scadenza 31 ago", "Nessuna attività aperta", "Nessuna soluzione",
      "Ancora nulla fatturato", "Ancora nessun contratto", "1 trattativa in pipeline", "Forecasting PoC · Proposta 40%", "Prossimo passo", "Mensile"],
    more: "Altre azioni per Acme", edit: "Modifica cliente",
    del: { title: "Elimina cliente", text: "\"Acme\" viene eliminato insieme a 1 contratto, 1 incontro e 1 fattura, più le allocazioni dei contratti. Il piano perde i ricavi che portavano." },
    form: "Nuovo cliente", labels: ["Nome", "Partita IVA", "Email", "Referente", "Telefono", "Note"], cancel: "Annulla", submit: "Crea cliente", error: "Il nome del cliente è obbligatorio",
  },
  {
    language: "en" as const, subtitle: "Who you work for, what is signed and what is owed.", newContract: "New Contract", newClient: "New Client",
    summary: ["1 active contract", "a month at plan", "unpaid, 1 overdue", "See Invoices", "0 open tasks"],
    tabs: ["All 2", "Active 1", "Prospects 1", "Inactive 0"], search: "Search clients",
    card: ["Active", "Prospect", "Last meeting green · 10 Sep", "1 active contract", "Overdue · due 31 Aug", "No open tasks", "No solutions",
      "Nothing invoiced yet", "No contract yet", "1 deal in the pipeline", "Forecasting PoC · Proposal 40%", "Next step", "Monthly"],
    more: "More actions for Acme", edit: "Edit Client",
    del: { title: "Delete Client", text: "\"Acme\" is deleted along with 1 contract, 1 meeting, and 1 invoice, plus the contract allocations. The plan loses the revenue they brought in." },
    form: "New Client", labels: ["Name", "VAT number", "Email", "Contact person", "Phone", "Notes"], cancel: "Cancel", submit: "Create Client", error: "Client name is required",
  },
])("the Clients page under $language", (w) => {
  it("reads its heading, actions, summary line, tabs and search in the language", async () => {
    renderPage(w.language)
    expect(await screen.findByRole("heading", { name: w.language === "it" ? "Clienti" : "Clients", level: 1 })).toBeInTheDocument()
    expect(screen.getByText(w.subtitle)).toBeInTheDocument()
    for (const name of [w.newContract, w.newClient]) expect(screen.getByRole("button", { name })).toBeInTheDocument()
    const body = text(document.body)
    for (const part of w.summary) expect(body).toContain(part)
    for (const name of w.tabs) expect(screen.getByRole("tab", { name })).toBeInTheDocument()
    expect(screen.getByRole("searchbox", { name: w.search })).toBeInTheDocument()
  })

  it("reads each card's pills, lines and figures in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { level: 1 })
    const body = text(document.body)
    for (const part of w.card) expect(body).toContain(part)
  })

  it("names a card's menu and its items in the language, and counts the cascade in the delete dialog", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { level: 1 })
    const more = screen.getByRole("button", { name: w.more })
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false })
    fireEvent.click(more)
    expect(await screen.findByRole("menuitem", { name: w.edit })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("menuitem", { name: w.del.title }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveAccessibleName(w.del.title)
    expect(dialog).toHaveAccessibleDescription(w.del.text)
  })

  it("opens New Client labelled in the language, with its form error", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { level: 1 })
    fireEvent.click(screen.getByRole("button", { name: w.newClient }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAccessibleName(w.form)
    for (const label of w.labels) expect(within(dialog).getByText(label)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.cancel })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole("button", { name: w.submit }))
    expect(await within(dialog).findByText(w.error)).toBeInTheDocument()
  })
})
