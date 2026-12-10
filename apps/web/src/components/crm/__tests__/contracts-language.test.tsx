/**
 * The Contracts page in both languages, over a fixed clock (15 Sep 2026): Guest MVP is a 20-day contract
 * (Aug to Dec), Retainer has no end or cap, and Front-desk card is a deal in Proposal. The bars' maths is
 * lib/__tests__/contract-timeline.test.ts; contract-timeline.test.tsx is the English behaviour; this is the words.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { ContractTimeline } from "../contract-timeline"

const at = new Date(2026, 0, 1)
const DATA: Record<string, unknown> = {
  getClients: [{ id: "c1", userId: "u1", name: "Acme Retail", isActive: true, createdAt: at, updatedAt: at }],
  getEngagements: [
    {
      id: "e1", userId: "u1", clientId: "c1", name: "Guest MVP", opportunityId: null, dailyRate: 1000, vatApplicable: true,
      contractedDays: 20, defaultDaysPerMonth: 5, startMonth: "2026-08", endMonth: "2026-12", endDate: null, isActive: true,
      notes: null, createdAt: at, updatedAt: at,
    },
    {
      id: "e0", userId: "u1", clientId: "c1", name: "Retainer", opportunityId: null, dailyRate: 500, vatApplicable: true,
      contractedDays: null, defaultDaysPerMonth: 2, startMonth: "2026-07", endMonth: null, endDate: null, isActive: true,
      notes: null, createdAt: at, updatedAt: at,
    },
  ],
  getSolutions: [{ id: "s1", userId: "u1", clientId: "c1", engagementId: "e1", name: "Guest 360", steps: [] }],
  getOpportunities: [
    {
      id: "o1", userId: "u1", clientId: "c1", title: "Front-desk card", stage: "proposal", probability: 50, dailyRate: 800,
      estimatedDaysPerMonth: 5, estimatedDurationMonths: 2, expectedStartMonth: "2026-11", vatApplicable: true,
      nextActionDate: null, nextActionNote: null, notes: null, lostReason: null, closedAt: null, engagementId: null,
      createdAt: at, updatedAt: at,
    },
  ],
}
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: () => true }))

beforeAll(() => vi.setSystemTime(new Date(2026, 8, 15)))
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))

function renderPage(language: "en" | "it") {
  useSettingsStore.setState({ language })
  return render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ContractTimeline />
      </QueryClientProvider>
    </LocaleProvider>,
  )
}
const text = (el: HTMLElement) => el.textContent!.replace(/[\u00a0\u202f]/g, " ")

describe.each([
  {
    language: "it" as const, title: "Contratti", subtitle: "Tutti i contratti dei clienti su un'unica linea del tempo. Clicca una barra per vedere giorni e importi per trimestre.",
    buttons: ["Periodo precedente", "Periodo successivo", "Raggruppa per cliente", "Nascondi pipeline"],
    stats: ["Contratti attivi", "Pianificati T3 2026", "Registrati T3 2026", "In pipeline", "1 · 10 giorni"],
    timeline: ["Contratto", "T3 2026 · ora", "Oggi", "Giorni registrati", "Giorni rimasti", "Quasi esaurito", "Concluso", "Pipeline, non firmato", "3 contratti"],
    bars: [
      "Guest MVP, Acme Retail: 0 di 20 giorni · Guest 360. Attivo, ago 2026 – dic 2026",
      "Retainer, Acme Retail: Nessun tetto · 0 giorni registrati. Attivo, da lug 2026, senza mese di fine",
      "Front-desk card, Acme Retail: Proposta · 10 giorni. Non ancora firmato, nov 2026 – dic 2026",
    ],
    detail: { heading: "Retainer", facts: ["Soluzione", "Stato", "Tariffa", "Ancora nessuna", "Nessuna chiamata registrata", "500 €/gg"], progress: "Nessun tetto: 0 di 6 giorni pianificati registrati", open: "Apri contratto" },
    quarters: ["Trimestre", "Pianificati", "Registrati", "Fatturati", "Utilizzo", "Totale"],
    note: "I giorni pianificati vengono dal Piano, i registrati dalle schede ore, i fatturati dalle Fatture. L'utilizzo è il rapporto tra registrati e pianificati. Valori in giorni.",
    guest: { logged: "0 di 20 giorni registrati · 20 rimasti", solution: "Apri soluzione" },
    deal: { heading: "Non ancora firmato", state: "Proposta", health: "Ancora nessun contratto", link: "Apri in Pipeline", open: "Apri opportunità", body: "Previsto nov 2026 – dic 2026, circa 10 giorni." },
    hidden: "Mostra pipeline",
    empty: { title: "Nessun contratto in questi mesi", hint: "Prova il periodo precedente o successivo." },
  },
  {
    language: "en" as const, title: "Contracts", subtitle: "Every contract across clients on one timeline. Click a bar for its days and money by quarter.",
    buttons: ["Earlier", "Later", "Group by Client", "Hide Pipeline"],
    stats: ["Active contracts", "Q3 2026 planned", "Q3 2026 logged", "In the pipeline", "1 · 10 days"],
    timeline: ["Contract", "Q3 2026 · now", "Today", "Days logged", "Days left", "Nearly full", "Ended", "Pipeline, not signed", "3 contracts"],
    bars: [
      "Guest MVP, Acme Retail: 0 of 20 days · Guest 360. Active, Aug 2026 – Dec 2026",
      "Retainer, Acme Retail: No ceiling · 0 days logged. Active, from Jul 2026, no end month",
      "Front-desk card, Acme Retail: Proposal · 10 days. Not signed yet, Nov 2026 – Dec 2026",
    ],
    detail: { heading: "Retainer", facts: ["Solution", "Health", "Rate", "None yet", "No call logged yet", "€500/day"], progress: "No ceiling: 0 of 6 planned days logged", open: "Open Contract" },
    quarters: ["Quarter", "Planned", "Logged", "Invoiced", "Fill", "Total"],
    note: "Planned comes from the Plan, logged from the timecards, invoiced from Invoices. Fill is logged over planned. Days.",
    guest: { logged: "0 of 20 days logged · 20 left", solution: "Open Solution" },
    deal: { heading: "Not Signed Yet", state: "Proposal", health: "No contract yet", link: "Open in Pipeline", open: "Open Opportunity", body: "Expected Nov 2026 – Dec 2026, about 10 days." },
    hidden: "Show Pipeline",
    empty: { title: "Nothing on the timeline in these months", hint: "Try Earlier or Later." },
  },
])("the Contracts page under $language", (w) => {
  it("reads the heading, the controls, the summary and the timeline's frame in the language", async () => {
    renderPage(w.language)
    expect(await screen.findByRole("heading", { name: w.title, level: 1 })).toBeInTheDocument()
    expect(screen.getByText(w.subtitle)).toBeInTheDocument()
    for (const name of w.buttons) expect(screen.getByRole("button", { name })).toBeInTheDocument()
    const body = text(document.body)
    for (const part of [...w.stats, ...w.timeline]) expect(body).toContain(part)
  })

  it("names each bar for a screen reader with its state and its months in the language", async () => {
    renderPage(w.language)
    const timeline = within(await screen.findByRole("region", { name: w.language === "it" ? "Linea del tempo" : "Timeline" }))
    for (const name of w.bars) expect(timeline.getByRole("button", { name })).toBeInTheDocument()
  })

  it("words the open-ended contract's detail, and the by-quarter table, in the language", async () => {
    renderPage(w.language)
    const detail = within(await screen.findByRole("region", { name: w.language === "it" ? "Dettaglio contratto" : "Contract detail" }))
    expect(detail.getByRole("heading", { name: w.detail.heading })).toBeInTheDocument()
    const body = text(detail.getByText(w.detail.facts[0]).closest("section")!)
    for (const part of [...w.detail.facts, w.detail.progress, w.note]) expect(body).toContain(part)
    expect(detail.getByRole("link", { name: w.detail.open })).toBeInTheDocument()
    expect(detail.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(w.quarters.slice(0, 5))
    expect(detail.getAllByRole("row").at(-1)).toHaveTextContent(new RegExp(`^${w.quarters[5]}`))
  })

  it("words a capped contract's progress and its links, and a deal's detail, in the language", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { level: 1 })
    fireEvent.click(screen.getByRole("button", { name: /^Guest MVP/ }))
    const detail = within(screen.getByRole("region", { name: w.language === "it" ? "Dettaglio contratto" : "Contract detail" }))
    expect(text(detail.getByRole("heading", { name: "Guest MVP" }).closest("section")!)).toContain(w.guest.logged)
    expect(detail.getByRole("link", { name: w.guest.solution })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /^Front-desk card/ }))
    const deal = within(screen.getByRole("region", { name: w.language === "it" ? "Dettaglio contratto" : "Contract detail" }))
    expect(deal.getByRole("heading", { name: w.deal.heading })).toBeInTheDocument()
    const body = text(deal.getByRole("heading", { name: w.deal.heading }).closest("section")!)
    for (const part of [w.deal.state, w.deal.health, w.deal.body]) expect(body).toContain(part)
    for (const name of [w.deal.link, w.deal.open]) expect(deal.getByRole("link", { name })).toBeInTheDocument()
  })

  it("flips Hide Pipeline and, in a window with nothing in it, says to page", async () => {
    renderPage(w.language)
    await screen.findByRole("heading", { level: 1 })
    fireEvent.click(screen.getByRole("button", { name: w.buttons[3] }))
    expect(screen.getByRole("button", { name: w.hidden })).toBeInTheDocument()
    for (let i = 0; i < 12; i++) fireEvent.click(screen.getByRole("button", { name: w.buttons[0] }))
    expect(await screen.findByRole("heading", { name: w.empty.title })).toBeInTheDocument()
    expect(text(document.body)).toContain(w.empty.hint)
  })
})
