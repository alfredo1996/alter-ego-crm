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
    language: "it" as const, title: "Contratti", subtitle: "Tutti i contratti dei clienti su un'unica linea del tempo. Aprine uno per i suoi giorni e importi.",
    buttons: ["Periodo precedente", "Periodo successivo", "Raggruppa per cliente", "Nascondi pipeline"],
    stats: ["Contratti attivi", "Pianificati T3 2026", "Registrati T3 2026", "In pipeline", "1 · 10 giorni"],
    timeline: ["Contratto", "T3 2026 · ora", "Oggi", "Giorni registrati", "Giorni rimasti", "Quasi esaurito", "Concluso", "Pipeline, non firmato", "2 contratti · 1 trattativa"],
    bars: [
      "Guest MVP, Acme Retail: 0 di 20 giorni · Guest 360. Attivo, ago 2026 – dic 2026",
      "Retainer, Acme Retail: Nessun tetto · 0 giorni registrati. Attivo, da lug 2026, senza mese di fine",
      "Front-desk card, Acme Retail: Proposta · 10 giorni. Non ancora firmato, nov 2026 – dic 2026",
    ],
    hidden: "Mostra pipeline",
    empty: { title: "Nessun contratto in questi mesi", hint: "Prova il periodo precedente o successivo." },
  },
  {
    language: "en" as const, title: "Contracts", subtitle: "Every contract across clients on one timeline. Open one for its days and money.",
    buttons: ["Earlier", "Later", "Group by Client", "Hide Pipeline"],
    stats: ["Active contracts", "Q3 2026 planned", "Q3 2026 logged", "In the pipeline", "1 · 10 days"],
    timeline: ["Contract", "Q3 2026 · now", "Today", "Days logged", "Days left", "Nearly full", "Ended", "Pipeline, not signed", "2 contracts · 1 deal"],
    bars: [
      "Guest MVP, Acme Retail: 0 of 20 days · Guest 360. Active, Aug 2026 – Dec 2026",
      "Retainer, Acme Retail: No ceiling · 0 days logged. Active, from Jul 2026, no end month",
      "Front-desk card, Acme Retail: Proposal · 10 days. Not signed yet, Nov 2026 – Dec 2026",
    ],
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
    for (const name of w.bars) expect(timeline.getByRole("link", { name })).toBeInTheDocument()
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
