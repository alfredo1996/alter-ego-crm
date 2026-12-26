/**
 * The week of hours on /hours in both languages, over a fixed clock (Tue 15 Sep 2026): the header and the stepper, the four
 * result cards, the grid, a refusal in the cell's own words, a cell's note and the legend. timecard-week.test.tsx is the
 * English behaviour; the sums are lib/timecards' and have their own tests.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { HoursPage } from "../hours-page"
import { TimecardWeek } from "../timecard-week"

const at = new Date(2026, 8, 1)
const timecard = (engagementId: string, date: string, hours: number, notes: string | null) => ({
  id: `${engagementId}_${date}`, userId: "u1", engagementId, date, hours, notes, createdAt: at, updatedAt: at,
})
const contract = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, userId: "u1", clientId: "c1", name, opportunityId: null, dailyRate: 500, vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 10,
  startMonth: null, endMonth: null, endDate: null, isActive: true, notes: null, createdAt: at, updatedAt: at, ...over,
})
const DATA: Record<string, unknown> = {
  getClients: [{ id: "c1", userId: "u1", name: "Acme", vatNumber: null, email: null, contactName: null, contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at }],
  getEngagements: [contract("e1", "Platform"), contract("e2", "Ended", { endMonth: "2026-09", endDate: "2026-09-14", isActive: false })],
  getTimecards: [timecard("e1", "2026-09-14", 6, "Kickoff"), timecard("e1", "2026-09-15", 4, null), timecard("e2", "2026-09-14", 2, null)],
}
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/hours", useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({ db: new Proxy({}, { get: (_db, method) => () => Promise.resolve(DATA[String(method)] ?? []) }) }),
}))

beforeAll(() => vi.setSystemTime(new Date(2026, 8, 15, 12)))
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))

async function renderGrid(language: "en" | "it") {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TimecardWeek />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  await screen.findByRole("table")
}
const text = (el: HTMLElement) => el.textContent!.replace(/[  ]/g, " ")

const CASES = [
  {
    language: "it" as const,
    page: [
      "Questa settimana", "Settimana 38 · 14 set – 20 set 2026", "14–20 set",
      "Contratto", "Totale", "Oggi", "2 contratti", "lun", "mar", "14 set", "15 set",
      "Suggerimenti da tastiera", "Programmato, non ancora lavorato", "Ha una nota",
    ],
    stepper: ["Settimana precedente", "Settimana successiva"],
    cards: ["Lavorate", "Programmate", "Pianificato", "Lavorate IVA inclusa", "la quota di questa settimana", "più IVA", "Collaboratori"].slice(0, 6),
    cell: "Acme · Platform, martedì 15 set",
    tooMany: "Le ore vanno da 0 a 24, per esempio 7,5.",
    day: "Sono 9 h su questo cliente in un giorno: più di 8.",
    note: { open: "Nota per Acme · Platform, martedì 15 set", label: "Nota", cancel: "Annulla", save: "Salva" },
    closed: "Acme · Ended · chiuso",
    half: "7,5 h",
    halfWrong: "7.5 h",
  },
  {
    language: "en" as const,
    page: [
      "This Week", "Week 38 · 14 Sep – 20 Sep 2026", "14–20 Sep",
      "Contract", "Total", "Today", "2 contracts", "Mon", "Tue", "14 Sep", "15 Sep",
      "Keyboard Tips", "Scheduled, not worked yet", "Has a note",
    ],
    stepper: ["Previous week", "Next week"],
    cards: ["Worked", "Scheduled", "Planned", "Worked incl. VAT", "this week's share", "plus VAT"],
    cell: "Acme · Platform, Tuesday 15 Sep",
    tooMany: "Hours go from 0 to 24, e.g. 7.5.",
    day: "That makes 9 h on this client in one day: more than 8.",
    note: { open: "Note for Acme · Platform, Tuesday 15 Sep", label: "Note", cancel: "Cancel", save: "Save" },
    closed: "Acme · Ended · closed",
    half: "7.5 h",
    halfWrong: "7,5 h",
  },
]

describe.each(CASES)("the week of hours under $language", (w) => {
  it("words the header, the stepper, the result cards, the grid and its legend", async () => {
    await renderGrid(w.language)
    const body = text(document.body)
    for (const part of [...w.page, ...w.cards]) expect(body).toContain(part)
    for (const name of w.stepper) expect(screen.getByRole("link", { name })).toBeInTheDocument()
  })

  it("names a closed contract's row in the language", async () => {
    await renderGrid(w.language)
    expect(await screen.findByRole("rowheader", { name: w.closed })).toBeInTheDocument()
  })

  it("refuses an hour a cell cannot take in the language, in the cell's own words", async () => {
    await renderGrid(w.language)
    const input = await screen.findByRole("textbox", { name: new RegExp(`^${w.cell}`) })
    fireEvent.change(input, { target: { value: "30" } })
    fireEvent.blur(input)
    expect(await screen.findByRole("alert")).toHaveTextContent(w.tooMany)
    fireEvent.change(input, { target: { value: "9" } })
    fireEvent.blur(input)
    expect(await screen.findByRole("alert")).toHaveTextContent(w.day)
  })

  it("writes half an hour with the language's decimal mark", async () => {
    const saved = DATA.getTimecards
    DATA.getTimecards = [timecard("e1", "2026-09-14", 7.5, null)]
    await renderGrid(w.language)
    DATA.getTimecards = saved
    expect(text(document.body)).toContain(w.half)
    expect(text(document.body)).not.toContain(w.halfWrong)
  })

  it("opens a cell's note in the language", async () => {
    await renderGrid(w.language)
    fireEvent.click(await screen.findByRole("button", { name: w.note.open }))
    const form = (await screen.findByLabelText(w.note.label)).closest("form")!
    expect(within(form).getByRole("button", { name: w.note.cancel })).toBeInTheDocument()
    expect(within(form).getByRole("button", { name: w.note.save })).toBeInTheDocument()
  })
})

it.each([
  ["en", "Edit Plan"],
  ["it", "Modifica piano"],
] as const)("in %s the Hours subtitle links the words for Edit Plan to it", async (language, name) => {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <HoursPage />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  expect(await screen.findByRole("link", { name })).toHaveAttribute("href", "/projections?edit=1")
})
