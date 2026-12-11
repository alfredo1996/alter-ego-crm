/**
 * The Month End page in both languages, over a fixed clock (10 Oct 2026): Lumen Srl logged 9 days in September
 * against 10 planned. The rules are lib/__tests__/month-end.test.ts and month-end-shell.test.tsx; this checks the
 * words (the page's and the items' the lib builds), the dates' and the actions' language.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { MonthEndShell } from "../month-end-shell"

const at = new Date(2026, 4, 1)
const d = (day: string) => new Date(`${day}T00:00:00`)
let seq = 0
const hoursIn = (ym: string, days: number) =>
  Array.from({ length: days }, (_, k) => ({
    id: `t${++seq}`, userId: "u1", engagementId: "e1", collaboratorId: null, date: `${ym}-${String(k + 1).padStart(2, "0")}`, hours: 8,
    notes: null, createdAt: at, updatedAt: at,
  }))
const DATA: Record<string, unknown> = {
  getClients: [{ id: "c1", userId: "u1", name: "Lumen Srl", isActive: true }],
  getEngagements: [
    { id: "e1", userId: "u1", clientId: "c1", name: "Retainer", opportunityId: null, dailyRate: 450, vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 10, startMonth: "2026-07", endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at },
  ],
  getTimecards: [...hoursIn("2026-07", 10), ...hoursIn("2026-08", 10), ...hoursIn("2026-09", 9)],
  getCompanyAccounts: [
    { id: "main", userId: "u1", name: "Main Bank", openingBalance: 1000, openingDate: d("2026-07-01"), statementBalance: null, statementDate: null, importRef: null, createdAt: at, updatedAt: at },
  ],
}
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/month-end",
}))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 9, 10, 12)))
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
        <MonthEndShell />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  await screen.findByRole("heading", { name: h1, level: 1 })
}

describe.each([
  {
    language: "it" as const, h1: "Chiusura mese", pack: "Scarica pacchetto", month: "settembre 2026", pill: "Aperto",
    verdict: /settembre 2026: \d+ passi da fare \(/, steps: ["Ore", "Fatture", "Banca", "Scadenze"], hoursItem: "Lumen Srl · Retainer: registrato 9 gg, pianificato 10 gg",
    use: "Usa 9 gg", reminders: "Promemoria",
  },
  {
    language: "en" as const, h1: "Month End", pack: "Download Package", month: "September 2026", pill: "Open",
    verdict: /September 2026: \d+ steps? to do \(/, steps: ["Hours", "Invoices", "Bank", "Deadlines"], hoursItem: "Lumen Srl · Retainer: 9 d logged, 10 d planned",
    use: "Use 9 d", reminders: "Reminders",
  },
])("the Month End page in $language", (c) => {
  it("words the heading, the month, the verdict and the steps in the language", async () => {
    await show(c.language, c.h1)
    expect(screen.getAllByRole("button", { name: c.pack }).length).toBeGreaterThan(0)
    expect(screen.getByText(c.month)).toBeTruthy()
    expect(screen.getByText(c.pill)).toBeTruthy()
    expect(screen.getByText(c.verdict)).toBeTruthy()
    const list = within(screen.getByRole("list", { name: c.language === "it" ? "Passi della chiusura mese" : "Month-end steps" }))
    for (const step of c.steps) expect(list.getByRole("heading", { name: step })).toBeTruthy()
  })

  it("words an item the lib builds, and its action", async () => {
    await show(c.language, c.h1)
    expect(screen.getByText(c.hoursItem, { exact: false })).toBeTruthy()
    expect(screen.getByRole("button", { name: c.use })).toBeTruthy()
  })
})
