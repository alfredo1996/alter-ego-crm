import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { addMonths, format } from "date-fns"
import { it as italian } from "date-fns/locale"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"
import { goTo } from "@/test-utils/next-address"

import { ProjectionsShell } from "../projections-shell"

const now = new Date()
const ym = (n: number) => format(addMonths(now, n), "yyyy-MM")
const longMonth = (n: number) => format(addMonths(now, n), "MMMM")
const at = (n: number) => format(addMonths(now, n), "MMMM yyyy")

// One contract at €500 × 10 days a month = €5,000 billed, a pipeline deal at 100% that adds €10,000, and one collaborator on the contract.
const data = vi.hoisted(() => ({ current: {} as Record<string, unknown[]> }))
const reads = vi.hoisted(() => [] as string[])
const floorWrites = vi.hoisted(() => [] as unknown[][])
const off = vi.hoisted(() => new Set<string>())
const hold = vi.hoisted(() => new Map<string, Promise<void>>())
const failing = vi.hoisted(() => new Set<string>())
const fresh = () => ({
  getClients: [{ id: "c1", userId: "u1", name: "Acme", isActive: true, createdAt: now, updatedAt: now }],
  getEngagements: [
    {
      id: "e1", userId: "u1", clientId: "c1", name: "Platform", opportunityId: null, dailyRate: 500, vatApplicable: true,
      contractedDays: null, defaultDaysPerMonth: 10, startMonth: null, endMonth: null, endDate: null, isActive: true,
      notes: null, createdAt: now, updatedAt: now,
    },
  ],
  getOpportunities: [
    {
      id: "o1", userId: "u1", clientId: "c1", title: "Next", stage: "proposal", probability: 100, dailyRate: 1000,
      estimatedDaysPerMonth: 10, estimatedDurationMonths: 36, expectedStartMonth: null, vatApplicable: true,
      createdAt: now, updatedAt: now,
    },
  ],
  getCollaborators: [{ id: "g", userId: "u1", name: "Giulia Neri", type: "freelancer", notes: null, isActive: true, fee: null, createdAt: now, updatedAt: now }],
  getAssignments: [
    { id: "a1", userId: "u1", collaboratorId: "g", engagementId: "e1", dailyRate: 320, from: ym(0), until: null, defaultDays: 4, monthDays: {}, createdAt: now, updatedAt: now },
  ],
  getAllocations: [] as unknown[],
  getCompanyAccounts: [] as unknown[],
})

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy(
      {},
      {
        get: (_db, method) => async (...args: unknown[]) => {
          reads.push(String(method))
          await hold.get(String(method))
          if (failing.has(String(method))) throw new Error(`${String(method)} is unreadable`)
          // The plan's own write: a typed month becomes an allocation row the next read returns.
          if (method === "setCompanyCashFloor") return void floorWrites.push(args)
          if (method === "createAllocation") {
            const [, input] = args as [string, { engagementId: string; yearMonth: string; days: number }]
            data.current.getAllocations.push({ id: `al${data.current.getAllocations.length}`, userId: "u1", ...input, createdAt: now, updatedAt: now })
            return
          }
          if (method === "updateAllocation") {
            const [, id, patch] = args as [string, string, { days: number }]
            Object.assign(data.current.getAllocations.find((a) => (a as { id: string }).id === id)!, patch)
            return
          }
          if (method === "deleteAllocation") {
            const [, id] = args as [string, string]
            data.current.getAllocations = data.current.getAllocations.filter((a) => (a as { id: string }).id !== id)
            return
          }
          return data.current[String(method)] ?? (String(method).endsWith("Settings") ? null : [])
        },
      },
    ),
  }),
}))
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: (id: string) => !off.has(id) }))

beforeEach(() => {
  data.current = fresh()
})
afterEach(() => {
  useSettingsStore.setState({ language: "en" })
  floorWrites.length = 0
  off.clear()
  hold.clear()
  failing.clear()
  reads.length = 0
})

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProjectionsShell />
      <Toaster />
    </QueryClientProvider>,
  )
const money = (n: number) => `€${n.toLocaleString("en-IE")}`
// The summary region only: the sheet's footer repeats the net, and an open sheet hides the page from the role queries.
const card = (label: string | RegExp) => within(document.querySelector<HTMLElement>('[aria-label="Summary"]')!).getByText(label).parentElement!
const valueOf = (label: string | RegExp) => within(card(label)).getByText((_, el) => el?.getAttribute("data-slot") === "stat-value").textContent

// Six months of €5,000 billed, less Giulia's 4 days at €320 each month.
const SIX = 6 * 5000 - 6 * 4 * 320

// The plan holds every day, past the 12 months of the table: "last planned" reads as far as "to plan" does.
it.each([
  ["a contract longer than a year", 240, 0, 23],
  ["a contract starting more than a year ahead", 40, 13, 16],
])("%s has nothing to plan, and its last planned month is its last billed one", async (_, days, first, last) => {
  Object.assign(data.current.getEngagements[0] as object, { contractedDays: days, startMonth: ym(first), endMonth: ym(23) })
  renderPage()
  const contracts = (await screen.findByRole("heading", { level: 2, name: "Contracts" })).closest("section")!
  const row = within(contracts).getByText("Platform").closest("li")!
  await waitFor(() => expect(row).toHaveTextContent(`${days} d left of ${days}`))
  expect(row).toHaveTextContent(`0 spent · ${days} planned`)
  expect(row).not.toHaveTextContent("to plan")
  expect(row).toHaveTextContent(format(addMonths(now, last), "MMM yyyy"))
})

it("shows the three cards, both charts, Contracts, and Month by Month folded", async () => {
  data.current.getCompanyAccounts = [
    { id: "a1", userId: "u1", name: "Bank", openingBalance: 8000, openingDate: new Date(2020, 0, 1), statementBalance: null, statementDate: null, importRef: null, createdAt: now, updatedAt: now },
  ]
  renderPage()
  expect(await screen.findByRole("heading", { level: 1, name: "Projections" })).toBeInTheDocument()
  expect(valueOf("Net, next 6 months")).toBe(money(SIX))
  expect(card("Net, next 6 months")).toHaveTextContent(`${money(30000)} billed − ${money(7680)} collaborators − €0 other costs`)
  // The balance starts from the accounts and adds each month after this one (the engine's own runway).
  await screen.findByText(`Balance at end of ${longMonth(5)}`)
  const balance = card(`Balance at end of ${longMonth(5)}`)
  expect(within(balance).getByText(money(8000 + 5 * (5000 - 4 * 320)))).toBeInTheDocument()
  expect(within(balance).getByText(/^From €8,000 today/)).toBeInTheDocument()
  expect(valueOf("Billing falls off")).toBe("Not in view")
  expect(screen.getByRole("heading", { level: 2, name: "Money Ahead" })).toBeInTheDocument()
  expect(screen.getByRole("heading", { level: 2, name: "Balance" })).toBeInTheDocument()
  const contracts = screen.getByRole("heading", { level: 2, name: "Contracts" }).closest("section")!
  expect(within(contracts).getByText("Platform")).toBeInTheDocument()
  expect(within(contracts).getByText("Acme")).toBeInTheDocument()
  const byMonth = screen.getByRole("button", { name: /^Month by Month/ })
  expect(byMonth).toHaveAttribute("aria-expanded", "false")
  expect(screen.queryByRole("table")).toBeNull()
  fireEvent.click(byMonth)
  const table = screen.getByRole("table", { name: /^The plan by month/ })
  expect(within(table).getAllByRole("row")).toHaveLength(1 + 6)
  expect(within(table).getByRole("columnheader", { name: "Balance" })).toBeInTheDocument()
})

it("the horizon moves every figure and the pipeline switch counts the weighted deals", async () => {
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  fireEvent.click(screen.getByRole("button", { name: "3 months" }))
  expect(valueOf("Net, next 3 months")).toBe(money(3 * 5000 - 3 * 4 * 320))
  fireEvent.click(screen.getByRole("button", { name: "12 months" }))
  expect(valueOf("Net, next 12 months")).toBe(money(12 * 5000 - 12 * 4 * 320))
  fireEvent.click(screen.getByRole("button", { name: "With Pipeline" }))
  expect(valueOf("Net, next 12 months")).toBe(money(12 * 15000 - 12 * 4 * 320))
})

const bank = { id: "a1", userId: "u1", name: "Bank", openingBalance: 8000, openingDate: new Date(2020, 0, 1), statementBalance: null, statementDate: null, importRef: null, createdAt: now, updatedAt: now }
const endOf = (n: number) => `Balance at end of ${longMonth(n)}`

it("With Pipeline moves the Balance too: today's money plus each later month's net, and the card says how", async () => {
  data.current.getCompanyAccounts = [bank]
  renderPage()
  await screen.findByText(endOf(5))
  expect(valueOf(endOf(5))).toBe(money(8000 + 5 * (5000 - 4 * 320)))
  expect(card(endOf(5))).toHaveTextContent(`From €8,000 today, adding the months after ${longMonth(0)}`)
  fireEvent.click(screen.getByRole("button", { name: "With Pipeline" }))
  await waitFor(() => expect(valueOf(endOf(5))).toBe(money(8000 + 5 * (15000 - 4 * 320))))
})

it("Billing falls off names the month in sentence case in Italian", async () => {
  // The contract ends in two months: billing is 5,000 until then and 0 after.
  data.current.getEngagements = [{ ...(data.current.getEngagements[0] as object), endMonth: ym(2) }]
  data.current.getOpportunities = []
  useSettingsStore.setState({ language: "it" })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocaleProvider>
        <ProjectionsShell />
      </LocaleProvider>
    </QueryClientProvider>,
  )
  const name = format(addMonths(now, 3), "MMMM", { locale: italian })
  const falls = await screen.findByText("La fatturazione cala")
  const value = within(falls.parentElement!).getByText((_, el) => el?.getAttribute("data-slot") === "stat-value")
  expect(value).toHaveTextContent(name.charAt(0).toUpperCase() + name.slice(1))
})

it("a contract that ended last month, over its budget, is not listed and not counted as needing attention", async () => {
  const e1 = data.current.getEngagements[0] as object
  data.current.getEngagements = [
    // Over budget: 5 days worked against 3.
    { ...e1, contractedDays: 3, startMonth: ym(-1) },
    { ...e1, id: "e2", name: "Closed", contractedDays: 2, startMonth: ym(-3), endMonth: ym(-1), endDate: null },
  ]
  const worked = (id: string, engagementId: string) => ({ id, userId: "u1", engagementId, collaboratorId: null, date: `${ym(-1)}-05`, hours: 40, notes: null, createdAt: now, updatedAt: now })
  data.current.getTimecards = [worked("t1", "e1"), worked("t2", "e2")]
  renderPage()
  const contracts = (await screen.findByRole("heading", { level: 2, name: "Contracts" })).closest("section")!
  expect(within(contracts).getByText("Platform")).toBeInTheDocument()
  expect(within(contracts).queryByText("Closed")).toBeNull()
  expect(within(contracts).getByText("1 needs attention")).toBeInTheDocument()
})

it("Edit Plan opens the sheet with the contract's and the collaborator's cells, and a typed month changes the page's net", async () => {
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  expect(screen.queryByRole("dialog")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Edit Plan" }))
  const sheet = await screen.findByRole("dialog", { name: "Edit Plan" })
  expect(within(sheet).getByRole("button", { name: new RegExp(`^of which Giulia Neri · €320/day, ${at(1)}: 4 d planned`) })).toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole("button", { name: new RegExp(`^Acme · Platform, ${at(0)}: 10 d planned`) }))
  fireEvent.change(within(sheet).getByRole("spinbutton"), { target: { value: "20" } })
  fireEvent.keyDown(within(sheet).getByRole("spinbutton"), { key: "Enter" })
  // 10 more days at €500: the sheet's own footer and the card behind it agree.
  await waitFor(() => expect(valueOf("Net, next 6 months")).toBe(money(SIX + 5000)))
  expect(within(sheet).getByText(money(SIX + 5000))).toBeInTheDocument()
})

it("Balance is Accounting's: without it the page has no balance card, no chart and no read of the accounts", async () => {
  off.add("accounting")
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  expect(screen.queryByRole("heading", { level: 2, name: "Balance" })).toBeNull()
  expect(screen.queryByText(/^Balance at end of/)).toBeNull()
  expect(reads.filter((r) => ["getCompanyExpenses", "getInvoices", "getCompanyAccounts"].includes(r))).toEqual([])
  expect(valueOf("Net, next 6 months")).toBe(money(SIX))
})

it("with no company account the Balance card asks for one and offers no floor", async () => {
  renderPage()
  expect(await screen.findByRole("link", { name: "Add one in the Cash Book" })).toHaveAttribute("href", "/cash-book")
  expect(screen.queryByRole("button", { name: /Floor/ })).toBeNull()
})

it("Set Floor stays on the Balance card: a typed amount is saved for the company", async () => {
  data.current.getCompanyAccounts = [
    { id: "a1", userId: "u1", name: "Bank", openingBalance: 1000, openingDate: new Date(2020, 0, 1), statementBalance: null, statementDate: null, importRef: null, createdAt: now, updatedAt: now },
  ]
  renderPage()
  fireEvent.click(await screen.findByRole("button", { name: "Set Floor" }))
  const dialog = await screen.findByRole("dialog", { name: "Set Floor" })
  fireEvent.change(within(dialog).getByLabelText("Floor"), { target: { value: "750" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
  await waitFor(() => expect(floorWrites).toEqual([["u1", 750]]))
})

const openCell = async () => {
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  fireEvent.click(screen.getByRole("button", { name: "Edit Plan" }))
  const sheet = await screen.findByRole("dialog", { name: "Edit Plan" })
  fireEvent.click(within(sheet).getByRole("button", { name: new RegExp(`^Acme · Platform, ${at(0)}: 10 d planned`) }))
  return { sheet, input: within(sheet).getByRole("spinbutton") }
}

it("Escape in a cell cancels what was typed and leaves the sheet open; the next Escape closes it", async () => {
  const { sheet, input } = await openCell()
  fireEvent.change(input, { target: { value: "20" } })
  fireEvent.keyDown(input, { key: "Escape" })
  expect(screen.getByRole("dialog", { name: "Edit Plan" })).toBeInTheDocument()
  expect(within(sheet).getByRole("button", { name: new RegExp(`^Acme · Platform, ${at(0)}: 10 d planned`) })).toBeInTheDocument()
  expect(valueOf("Net, next 6 months")).toBe(money(SIX))
  fireEvent.keyDown(sheet, { key: "Escape" })
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})

it("the sheet's Undo puts the last cell change back, from the keyboard", async () => {
  const { sheet, input } = await openCell()
  expect(within(sheet).queryByRole("button", { name: "Undo" })).toBeNull()
  fireEvent.change(input, { target: { value: "20" } })
  fireEvent.keyDown(input, { key: "Enter" })
  await waitFor(() => expect(valueOf("Net, next 6 months")).toBe(money(SIX + 5000)))
  const undo = await within(sheet).findByRole("button", { name: "Undo" })
  undo.focus()
  expect(undo).toHaveFocus()
  fireEvent.click(undo)
  await waitFor(() => expect(valueOf("Net, next 6 months")).toBe(money(SIX)))
  expect(within(sheet).queryByRole("button", { name: "Undo" })).toBeNull()
})

// Undo belongs to the contract cell's write: after another write it would revert the older edit, so it goes,
// in the sheet's footer and on its toast (outside the open sheet, so `hidden`).
const undoButtons = () => screen.queryAllByRole("button", { name: "Undo", hidden: true })
const undoFor = async () => {
  const { sheet, input } = await openCell()
  fireEvent.change(input, { target: { value: "20" } })
  fireEvent.keyDown(input, { key: "Enter" })
  return sheet
}

it.each([
  ["a collaborator's days", () => new RegExp(`^of which Giulia Neri .*, ${at(1)}:`)],
  ["time off", () => new RegExp(`^Time off, ${at(1)}`)],
])("the sheet's Undo is gone after %s change", async (_what, name) => {
  const sheet = await undoFor()
  await within(sheet).findByRole("button", { name: "Undo" })
  expect(undoButtons()).toHaveLength(2)
  fireEvent.click(within(sheet).getByRole("button", { name: name() }))
  fireEvent.change(within(sheet).getByRole("spinbutton"), { target: { value: "1" } })
  fireEvent.keyDown(within(sheet).getByRole("spinbutton"), { key: "Enter" })
  await waitFor(() => expect(undoButtons()).toHaveLength(0))
})

it("a contract cell's write that lands after a collaborator's change offers no Undo", async () => {
  let release = () => {}
  hold.set("createAllocation", new Promise<void>((resolve) => (release = resolve)))
  const sheet = await undoFor()
  fireEvent.click(within(sheet).getByRole("button", { name: new RegExp(`^of which Giulia Neri .*, ${at(1)}:`) }))
  fireEvent.change(within(sheet).getByRole("spinbutton"), { target: { value: "1" } })
  fireEvent.keyDown(within(sheet).getByRole("spinbutton"), { key: "Enter" })
  release()
  await waitFor(() => expect(valueOf("Net, next 6 months")).toBe(money(SIX + 5000)))
  // The late write still says it saved, with nothing to undo.
  expect(await screen.findByText("Days saved")).toBeInTheDocument()
  expect(undoButtons()).toHaveLength(0)
})

// ─── Rent (#85): its own line, from the leases' signed dates ─────────────────
const day = (n: number, d = "01") => `${ym(n)}-${d}`
// Rent 500 + 100 contribution = 600 a month, from last month to three months ahead: it runs in the shown months 0, 1, 2 and 3.
const lease = { id: "l1", userId: "u1", tenantId: "t1", property: "Via Esempio 1", room: null, rent: 500, contribution: 100, startDate: day(-1), endDate: day(3, "28"), paidBy: null, agreedMonths: {}, createdAt: now, updatedAt: now }
const received = (n: number, amount: number) => ({
  id: `m${n}`, userId: "u1", kind: "income", direction: "in", amount, accountId: "a1", date: new Date(), description: "Rent", leaseId: "l1", rentMonth: ym(n), rentPart: "rent",
  createdAt: now, updatedAt: now,
})
const openByMonth = async () => {
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  fireEvent.click(screen.getByRole("button", { name: /^Month by Month/ }))
  return screen.getByRole("table", { name: /^The plan by month/ })
}
const rentColumn = (table: HTMLElement) => {
  const col = within(table).getAllByRole("columnheader").findIndex((h) => h.textContent === "Rent")
  return within(table).getAllByRole("row").slice(1).map((r) => (col < 0 ? null : within(r).getAllByRole("cell")[col - 1].textContent))
}

it("with Rent on, rent is its own column for each month the lease runs and none after it ends", async () => {
  data.current.getLeases = [lease]
  const table = await openByMonth()
  expect(rentColumn(table)).toEqual(["€600", "€600", "€600", "€600", "€0", "€0"])
  expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Month", "Billed", "Rent", "Collaborators", "Other costs", "Net"])
})

it("rent counts in Net and its line, never in Billed, and billing falls off whatever the rent", async () => {
  data.current.getLeases = [lease]
  data.current.getOpportunities = []
  // The contract ends in two months, so billing falls off in month 3, with rent still coming in.
  data.current.getEngagements = [{ ...(data.current.getEngagements[0] as object), endMonth: ym(2) }]
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  const billed = 3 * 5000
  const collaborators = 3 * 4 * 320 // only while the contract bills
  expect(valueOf("Net, next 6 months")).toBe(money(billed + 4 * 600 - collaborators))
  expect(card("Net, next 6 months")).toHaveTextContent(`${money(billed)} billed + ${money(2400)} rent − ${money(collaborators)} collaborators − €0 other costs`)
  expect(valueOf("Billing falls off")).toBe(format(addMonths(now, 3), "MMMM"))
})

it("the Balance adds the rent expected after this month, and only what is still to come for a month paid ahead", async () => {
  data.current.getCompanyAccounts = [bank]
  data.current.getLeases = [lease]
  // 400 of next month's rent is already in the bank: today's balance is 8,400.
  data.current.getCompanyMovements = [received(1, 400)]
  renderPage()
  await screen.findByText(endOf(5))
  // Months 1 to 5 each add 5,000 less 1,280 of collaborators; months 1 to 3 add 600 of rent, month 1 less the 400 received.
  expect(valueOf(endOf(5))).toBe(money(8400 + 5 * (5000 - 1280) + 3 * 600 - 400))
  expect(valueOf(endOf(5))).not.toBe(money(8400 + 5 * (5000 - 1280)))
  fireEvent.click(screen.getByRole("button", { name: /^Month by Month/ }))
  const table = screen.getByRole("table", { name: /^The plan by month/ })
  expect(screen.getByText(`${longMonth(1)}'s rent: €400 of €600 was paid in advance and is already in today's balance, so ${longMonth(1)} adds ${money(5000 - 1280 + 200)} to the balance, not ${money(5000 - 1280 + 600)}.`)).toBeInTheDocument()
  expect(table).toBeInTheDocument()
})

it("with Rent off the same data shows no rent column, no band and the old figures", async () => {
  off.add("rent")
  data.current.getLeases = [lease]
  const table = await openByMonth()
  expect(within(table).queryByRole("columnheader", { name: "Rent" })).toBeNull()
  expect(valueOf("Net, next 6 months")).toBe(money(SIX))
  expect(card("Net, next 6 months")).toHaveTextContent(`${money(30000)} billed − ${money(7680)} collaborators − €0 other costs`)
  expect(screen.queryByText("Rent due")).toBeNull()
  expect(reads).not.toContain("getLeases")
})

it("with Rent on but no lease running in the shown months, the column, the band and the note stay hidden", async () => {
  data.current.getLeases = [{ ...lease, startDate: day(-8), endDate: day(-2, "28") }]
  const table = await openByMonth()
  expect(within(table).queryByRole("columnheader", { name: "Rent" })).toBeNull()
  expect(screen.queryByText("Rent due")).toBeNull()
  expect(valueOf("Net, next 6 months")).toBe(money(SIX))
})

it("names the rent column and the rent band in Italian", async () => {
  data.current.getLeases = [lease]
  useSettingsStore.setState({ language: "it" })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocaleProvider>
        <ProjectionsShell />
      </LocaleProvider>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole("button", { name: /^Mese per mese/ }))
  expect(await screen.findByRole("columnheader", { name: "Affitti" })).toBeInTheDocument()
  expect(screen.getByText("Affitti dovuti")).toBeInTheDocument()
})

it("waits while the leases load, so Net never shows contracts alone", async () => {
  let release!: () => void
  hold.set("getLeases", new Promise<void>((resolve) => (release = resolve)))
  data.current.getLeases = [lease]
  renderPage()
  await waitFor(() => expect(reads).toContain("getLeases"))
  // Everything else has answered by now.
  await waitFor(() => expect(reads).toContain("getTimecards"))
  expect(screen.queryByRole("heading", { level: 1, name: "Projections" })).toBeNull()
  release()
  expect(await screen.findByRole("heading", { level: 1, name: "Projections" })).toBeInTheDocument()
  expect(valueOf("Net, next 6 months")).toBe(money(SIX + 4 * 600))
})

it("shows the page error when the leases cannot be read, not contracts-only figures", async () => {
  failing.add("getLeases")
  renderPage()
  expect(await screen.findByText("getLeases is unreadable")).toBeInTheDocument()
  expect(screen.queryByRole("heading", { level: 1, name: "Projections" })).toBeNull()
})

it("does not take off a payment dated next month: it is not in today's balance yet", async () => {
  data.current.getCompanyAccounts = [bank]
  data.current.getLeases = [lease]
  data.current.getCompanyMovements = [{ ...received(1, 400), date: new Date(now.getFullYear(), now.getMonth() + 1, 1, 12) }]
  renderPage()
  await screen.findByText(endOf(5))
  expect(valueOf(endOf(5))).toBe(money(8000 + 5 * (5000 - 1280) + 3 * 600))
  fireEvent.click(screen.getByRole("button", { name: /^Month by Month/ }))
  expect(screen.queryByText(/was paid in advance/)).toBeNull()
})

const pressed = (name: string | RegExp) => screen.getByRole("button", { name })

it("keeps the horizon, what to count and Month by Month in the address, the default clean", async () => {
  goTo("/projections?from=0")
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  fireEvent.click(pressed("12 months"))
  fireEvent.click(pressed("With Pipeline"))
  fireEvent.click(pressed(/^Month by Month/))
  expect(window.location.search).toBe("?from=0&months=12&count=weighted&by=month")
  fireEvent.click(pressed("6 months"))
  fireEvent.click(pressed("Committed"))
  fireEvent.click(pressed(/^Month by Month/))
  expect(window.location.search).toBe("?from=0")
})

it.each([
  ["?months=12&count=weighted&by=month", "12 months", "With Pipeline", "true"],
  ["?months=7&count=all&by=week", "6 months", "Committed", "false"],
])("opens %s", async (search, months, count, unfolded) => {
  goTo(`/projections${search}`)
  renderPage()
  await screen.findByRole("heading", { level: 1, name: "Projections" })
  expect(pressed(months)).toHaveAttribute("aria-pressed", "true")
  expect(pressed(count)).toHaveAttribute("aria-pressed", "true")
  expect(pressed(/^Month by Month/)).toHaveAttribute("aria-expanded", unfolded)
})

it("a link with ?edit=1 opens Edit Plan and drops only that parameter", async () => {
  window.history.replaceState(null, "", "/projections?months=12&edit=1")
  renderPage()
  expect(await screen.findByRole("dialog", { name: "Edit Plan" })).toBeInTheDocument()
  expect(window.location.search).toBe("?months=12")
})

it("opens no Edit Plan for another value of edit", async () => {
  window.history.replaceState(null, "", "/projections?edit=0")
  renderPage()
  await screen.findByRole("heading", { name: "Contracts" })
  expect(screen.queryByRole("dialog")).toBeNull()
})

const hrefs = (scope: HTMLElement, name: string | RegExp) => within(scope).getAllByRole("link", { name }).map((l) => l.getAttribute("href"))

it("names each contract and its client as links, in the Contracts rows and in Edit Plan", async () => {
  renderPage()
  const rows = (await screen.findByRole("heading", { name: "Contracts" })).closest("section")!
  await within(rows).findByRole("link", { name: "Platform" })
  expect([hrefs(rows, "Platform"), hrefs(rows, "Acme")]).toEqual([["/contracts/e1"], ["/clients/c1"]])
  fireEvent.click(screen.getByRole("button", { name: "Edit Plan" }))
  const sheet = await screen.findByRole("dialog", { name: "Edit Plan" })
  expect(new Set(hrefs(sheet, "Platform"))).toEqual(new Set(["/contracts/e1"]))
  expect(new Set(hrefs(sheet, "Acme"))).toEqual(new Set(["/clients/c1"]))
})
