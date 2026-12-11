/**
 * The Pipeline page in both languages, over a fixed clock (15 Sep 2026): three open deals (one with a follow-up
 * five days late), one won (it became a contract) and one lost. The figures are pipeline-shell.test.tsx's;
 * this checks the words: the page, its cards, the closed table, and the dialog New Opportunity opens.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { PipelineShell } from "../pipeline-shell"
import { client, contract } from "./solution-fixtures"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/pipeline",
}))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))

const at = new Date(2026, 0, 1)
const deal = (o: Record<string, unknown>) => ({
  userId: "u1", dailyRate: 500, estimatedDaysPerMonth: 10, estimatedDurationMonths: 3, expectedStartMonth: null, vatApplicable: true,
  nextActionDate: null, nextActionNote: null, notes: null, lostReason: null, closedAt: null, engagementId: null, createdAt: at, updatedAt: at, ...o,
})
const DATA: Record<string, unknown> = {
  getClients: [client("c1", "Nordwind"), client("c2", "Lumen")],
  getEngagements: [contract("e1", "c1", "Product Graph")],
  getOpportunities: [
    deal({ id: "o1", clientId: "c2", title: "Forecasting PoC", stage: "lead", probability: 15 }),
    deal({ id: "o2", clientId: "c2", title: "Graph Assistant", stage: "proposal", probability: 40, expectedStartMonth: "2026-12" }),
    deal({ id: "o3", clientId: "c1", title: "Analytics Phase 2", stage: "negotiation", probability: 70, nextActionDate: new Date(2026, 8, 10), nextActionNote: "Call back" }),
    deal({ id: "o4", clientId: "c1", title: "Product Graph", stage: "won", probability: 100, engagementId: "e1", closedAt: new Date(2026, 5, 20) }),
    deal({ id: "o5", clientId: "c2", title: "Warehouse Dashboard", stage: "lost", probability: 0, lostReason: "In-house team", closedAt: new Date(2026, 7, 8) }),
  ],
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
        <PipelineShell />
      </QueryClientProvider>
    </LocaleProvider>,
  )
}
const text = (el: HTMLElement) => el.textContent!.replace(/ /g, " ")

describe.each([
  {
    language: "it" as const, create: "Nuova opportunità", subtitle: "Opportunità aperte e quanto varrebbero se si chiudessero.",
    stats: ["Pipeline ponderata", "Trattative aperte", "Prossimo follow-up", "Follow-up in ritardo"], ifAll: "se si chiudono tutte",
    when: "Analytics Phase 2 · in ritardo di 5 giorni", overdue: "1 in ritardo",
    tabs: ["Tutte 5", "Lead 1", "Proposta 1", "Negoziazione 1", "Chiuse 2"], search: "Cerca trattative",
    open: ["Aperte", "3 trattative · prima le più vicine alla firma"], closed: ["Chiuse", "1 vinta · 1 persa"],
    pills: ["Lead", "Proposta", "Negoziazione", "Vinta", "Persa"], card: "da dic 2026", cardNoStart: "inizio non definito", months: "3 mesi", won: "Vinta",
    columns: ["Trattativa", "Cliente", "Esito", "Al mese", "Chiusa", "Nota"], became: "Diventata il contratto Product Graph", closedOn: "20 giu 2026",
    menu: "Altre azioni per Analytics Phase 2",
    dialog: "Nuova opportunità", description: "La stima ha la stessa forma di un contratto, quindi entra subito nella proiezione, pesata per la sua probabilità.",
    labels: ["Cliente", "Titolo", "Fase", "Probabilità (%)", "Tariffa giornaliera", "Giorni al mese", "Durata (mesi)", "Inizio previsto", "Prossima azione", "Cosa fare", "Note"],
    unit: ["Unità", "Ore", "Giorni"], vat: "IVA applicabile", cancel: "Annulla", submit: "Crea opportunità",
  },
  {
    language: "en" as const, create: "New Opportunity", subtitle: "Open opportunities, and what they would be worth if they closed.",
    stats: ["Weighted pipeline", "Open deals", "Next follow-up", "Overdue follow-ups"], ifAll: "if all three close",
    when: "Analytics Phase 2 · 5 days overdue", overdue: "1 overdue",
    tabs: ["All 5", "Lead 1", "Proposal 1", "Negotiation 1", "Closed 2"], search: "Search deals",
    open: ["Open", "3 deals · closest to signing first"], closed: ["Closed", "1 won · 1 lost"],
    pills: ["Lead", "Proposal", "Negotiation", "Won", "Lost"], card: "from Dec 2026", cardNoStart: "start not set", months: "3 months", won: "Won",
    columns: ["Deal", "Client", "Outcome", "Per Month", "Closed", "Note"], became: "Became the contract Product Graph", closedOn: "20 Jun 2026",
    menu: "More actions for Analytics Phase 2",
    dialog: "New Opportunity", description: "The estimate has the same shape as a contract, so it enters the projection right away, weighted by its probability.",
    labels: ["Client", "Title", "Stage", "Probability (%)", "Day rate", "Days/month", "Duration (months)", "Expected start", "Next action", "What to do", "Notes"],
    unit: ["Unit", "Hours", "Days"], vat: "VAT applicable", cancel: "Cancel", submit: "Create Opportunity",
  },
])("the Pipeline page under $language", (w) => {
  it("reads its heading, main action, figures and follow-up in the language", async () => {
    renderPage(w.language)
    expect(await screen.findByRole("heading", { name: "Pipeline", level: 1 })).toBeInTheDocument()
    expect(screen.getByText(w.subtitle)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.create })).toBeInTheDocument()
    for (const label of w.stats) expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    expect(screen.getByText(w.ifAll, { exact: false })).toBeInTheDocument()
    expect(screen.getByText(w.when, { exact: false })).toBeInTheDocument()
    expect(screen.getAllByText(w.overdue).length).toBeGreaterThan(0)
    expect(screen.getByRole("searchbox", { name: w.search })).toBeInTheDocument()
  })

  it("reads the stage tabs, the sections, the cards and the stage pills in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { name: "Pipeline", level: 1 })
    for (const name of w.tabs) expect(screen.getByRole("tab", { name })).toBeInTheDocument()
    for (const heading of [w.open[0], w.closed[0]]) expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument()
    expect(screen.getByText(w.open[1])).toBeInTheDocument()
    expect(screen.getByText(w.closed[1])).toBeInTheDocument()
    const body = text(document.body)
    for (const pill of w.pills) expect(screen.getAllByText(pill).length).toBeGreaterThan(0)
    for (const part of [w.card, w.cardNoStart, w.months]) expect(body).toContain(part)
    expect(screen.getAllByRole("button", { name: new RegExp(`^${w.won}$`) }).length).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: w.menu })).toBeInTheDocument()
  })

  it("reads the closed deals' table, note and date in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { name: "Pipeline", level: 1 })
    const table = screen.getByRole("table")
    for (const name of w.columns) expect(within(table).getByRole("columnheader", { name })).toBeInTheDocument()
    expect(text(table)).toContain(w.became)
    expect(text(table)).toContain(w.closedOn)
  })

  it("opens New Opportunity labelled in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { name: "Pipeline", level: 1 })
    fireEvent.click(screen.getByRole("button", { name: w.create }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog).toHaveAccessibleName(w.dialog)
    expect(within(dialog).getByText(w.description)).toBeInTheDocument()
    for (const label of w.labels) expect(within(dialog).getByText(label)).toBeInTheDocument()
    for (const label of w.unit) expect(within(dialog).getByText(label)).toBeInTheDocument()
    expect(within(dialog).getByText(w.vat)).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.cancel })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: w.submit })).toBeInTheDocument()
  })
})
