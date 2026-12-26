/**
 * The Contracts page on made-up data, dated from today so the window always holds it. The bars' maths is
 * lib/__tests__/contract-timeline.test.ts; this is what the page shows and where its links go.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { addMonths, format } from "date-fns"
import { afterEach, expect, it, vi } from "vitest"

import { windowFrom, windowLabel } from "@/lib/contract-timeline"
import { goTo } from "@/test-utils/next-address"

import { ContractTimeline } from "../contract-timeline"

const at = new Date(2026, 0, 1)
const today = new Date()
const ym = (n: number) => format(addMonths(today, n), "yyyy-MM")
const DATA: Record<string, unknown> = {
  getClients: [{ id: "c1", userId: "u1", name: "Acme Retail", isActive: true, createdAt: at, updatedAt: at }],
  getEngagements: [
    {
      id: "e1", userId: "u1", clientId: "c1", name: "Guest MVP", opportunityId: null, dailyRate: 1000, vatApplicable: true,
      contractedDays: 20, defaultDaysPerMonth: 5, startMonth: ym(-1), endMonth: ym(3), endDate: null, isActive: true,
      notes: null, createdAt: at, updatedAt: at,
    },
    {
      id: "e0", userId: "u1", clientId: "c1", name: "Retainer", opportunityId: null, dailyRate: 500, vatApplicable: true,
      contractedDays: null, defaultDaysPerMonth: 2, startMonth: ym(-2), endMonth: null, endDate: null, isActive: true,
      notes: null, createdAt: at, updatedAt: at,
    },
  ],
  getSolutions: [{ id: "s1", userId: "u1", clientId: "c1", engagementId: "e1", name: "Guest 360", steps: [] }],
  getOpportunities: [
    {
      id: "o1", userId: "u1", clientId: "c1", title: "Front-desk card", stage: "proposal", probability: 50, dailyRate: 800,
      estimatedDaysPerMonth: 5, estimatedDurationMonths: 2, expectedStartMonth: ym(2), vatApplicable: true,
      nextActionDate: null, nextActionNote: null, notes: null, lostReason: null, closedAt: null, engagementId: null,
      createdAt: at, updatedAt: at,
    },
  ],
}

const initial = { ...DATA }

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy({}, { get: (_db, method) => () => { calls.push(String(method)); return Promise.resolve(DATA[String(method)] ?? []) } }),
  }),
}))
const calls = vi.hoisted(() => [] as string[])

afterEach(() => {
  cleanup()
  calls.length = 0
  Object.assign(DATA, initial)
})

async function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ContractTimeline />
    </QueryClientProvider>,
  )
  return screen.findByRole("region", { name: "Timeline" })
}
const timeline = (t: HTMLElement) => within(t)

it("draws the contract and the deal under their client; Hide Pipeline takes the deal away", async () => {
  const t = timeline(await show())
  expect(t.getByRole("link", { name: /^Guest MVP, Acme Retail: .*Active, \w{3} \d{4} – \w{3} \d{4}$/ })).toBeInTheDocument()
  expect(t.getByRole("link", { name: /^Front-desk card, Acme Retail: Proposal · 10 days.*Not signed yet, \w{3} \d{4} – \w{3} \d{4}$/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Hide Pipeline" }))
  expect(t.queryByRole("link", { name: /Front-desk card/ })).toBeNull()
  expect(t.getByRole("link", { name: /^Guest MVP,/ })).toBeInTheDocument()
  // The label says the state, so the button is not also a pressed toggle.
  expect(screen.getByRole("button", { name: "Show Pipeline" })).not.toHaveAttribute("aria-pressed")
})

it("a client's header counts its contracts, and its deals apart", async () => {
  const t = timeline(await show())
  expect(t.getByRole("link", { name: "Acme Retail" }).parentElement!.textContent).toBe("Acme Retail2 contracts · 1 deal")
  fireEvent.click(screen.getByRole("button", { name: "Hide Pipeline" }))
  expect(t.getByRole("link", { name: "Acme Retail" }).parentElement!.textContent).toBe("Acme Retail2 contracts")
})

it("a client with only a deal counts no contracts", async () => {
  DATA.getEngagements = []
  DATA.getSolutions = []
  const t = timeline(await show())
  expect(t.getByRole("link", { name: "Acme Retail" }).parentElement!.textContent).toBe("Acme Retail1 deal")
})

it("a contract opens its page from its name and its bar, a deal itself in the pipeline", async () => {
  const t = timeline(await show())
  for (const name of ["Guest MVP", /^Guest MVP, Acme Retail/]) expect(t.getByRole("link", { name })).toHaveAttribute("href", "/contracts/e1")
  for (const name of ["Front-desk card", /^Front-desk card, Acme Retail/]) expect(t.getByRole("link", { name })).toHaveAttribute("href", "/pipeline?client=c1&deal=o1")
  expect(t.queryByRole("table")).toBeNull()
  // The panel is gone, and with it the only reason to read invoices or calls here.
  expect(calls).toContain("getSolutions")
  expect(calls).not.toContain("getInvoices")
  expect(calls).not.toContain("getMeetings")
})

it("a new user with nothing is not told to page Earlier or Later", async () => {
  for (const k of ["getEngagements", "getOpportunities", "getSolutions"]) DATA[k] = []
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ContractTimeline />
    </QueryClientProvider>,
  )
  expect(await screen.findByRole("heading", { name: "No contracts yet" })).toBeInTheDocument()
  expect(screen.getByRole("link", { name: "Open Clients" })).toHaveAttribute("href", "/clients")
  expect(screen.queryByText(/Try Earlier or Later/)).toBeNull()
})

it("a window with nothing in it, over data elsewhere, says to try Earlier or Later", async () => {
  await show()
  for (let i = 0; i < 12; i++) fireEvent.click(screen.getByRole("button", { name: "Earlier" }))
  expect(await screen.findByRole("heading", { name: "Nothing on the timeline in these months" })).toBeInTheDocument()
  expect(screen.getByText(/Try Earlier or Later/)).toBeInTheDocument()
})

it("Earlier and Later move the window by a quarter", async () => {
  await show()
  const now = windowFrom(format(today, "yyyy-MM-dd"))
  expect(screen.getByText(windowLabel(now))).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Earlier" }))
  expect(screen.getByText(windowLabel(windowFrom(format(today, "yyyy-MM-dd"), -1)))).toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Later" }))
  fireEvent.click(screen.getByRole("button", { name: "Later" }))
  expect(screen.getByText(windowLabel(windowFrom(format(today, "yyyy-MM-dd"), 1)))).toBeInTheDocument()
})

it("a contract with no ceiling fills its bar with the days logged to date over those planned to date", async () => {
  // The Retainer starts two months back at 2 days a month: 6 planned days to date; 3 days logged today.
  DATA.getTimecards = [{ id: "t1", userId: "u1", engagementId: "e0", date: format(today, "yyyy-MM-dd"), hours: 24 }]
  const t = timeline(await show())
  const bar = t.getByRole("link", { name: /^Retainer, Acme Retail: No ceiling · 3 days logged/ })
  expect(bar.querySelector<HTMLElement>("span > span")!.style.width).toBe("50%")
})

it("keeps the period and the view in the address, the default clean", async () => {
  await show()
  const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
  press("Earlier")
  press("Group by Client")
  press("Hide Pipeline")
  expect(window.location.search).toBe("?period=-1&group=0&pipeline=0")
  press("Later")
  press("Group by Client")
  press("Show Pipeline")
  expect(window.location.search).toBe("")
})

it.each([
  ["?period=-1&group=0&pipeline=0", -1, "false", "Show Pipeline"],
  ["?period=x&group=1&pipeline=no", 0, "true", "Hide Pipeline"],
])("opens %s", async (search, shift, grouped, pipeline) => {
  goTo(`/contracts${search}`)
  await show()
  expect(screen.getByText(windowLabel(windowFrom(format(today, "yyyy-MM-dd"), shift)))).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Group by Client" })).toHaveAttribute("aria-pressed", grouped)
  expect(screen.getByRole("button", { name: pipeline })).toBeInTheDocument()
})

it("names the group's client, and each row's client by start, as links", async () => {
  const t = timeline(await show())
  expect(t.getByRole("link", { name: "Acme Retail" })).toHaveAttribute("href", "/clients/c1")
  fireEvent.click(screen.getByRole("button", { name: /Group by/ }))
  const links = t.getAllByRole("link", { name: "Acme Retail" })
  expect(links.map((l) => l.getAttribute("href"))).toEqual(["/clients/c1", "/clients/c1", "/clients/c1"])
})
