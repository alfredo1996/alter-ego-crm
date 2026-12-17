import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { addMonths, format } from "date-fns"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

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
          // The plan's own write: a typed month becomes an allocation row the next read returns.
          if (method === "setCompanyCashFloor") return void floorWrites.push(args)
          if (method === "createAllocation") {
            const [, input] = args as [string, { engagementId: string; yearMonth: string; days: number }]
            data.current.getAllocations.push({ id: `al${data.current.getAllocations.length}`, userId: "u1", ...input, createdAt: now, updatedAt: now })
            return
          }
          return data.current[String(method)] ?? (String(method).endsWith("Settings") ? null : [])
        },
      },
    ),
  }),
}))
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: (id: string) => !off.has(id) }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}))

beforeEach(() => {
  data.current = fresh()
})
afterEach(() => {
  floorWrites.length = 0
  off.clear()
  reads.length = 0
})

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProjectionsShell />
    </QueryClientProvider>,
  )
const money = (n: number) => `€${n.toLocaleString("en-IE")}`
// The summary region only: the sheet's footer repeats the net, and an open sheet hides the page from the role queries.
const card = (label: string | RegExp) => within(document.querySelector<HTMLElement>('[aria-label="Summary"]')!).getByText(label).parentElement!
const valueOf = (label: string | RegExp) => within(card(label)).getByText((_, el) => el?.getAttribute("data-slot") === "stat-value").textContent

// Six months of €5,000 billed, less Giulia's 4 days at €320 each month.
const SIX = 6 * 5000 - 6 * 4 * 320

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
  fireEvent.click(screen.getByRole("button", { name: "With Weighted Pipeline" }))
  expect(valueOf("Net, next 12 months")).toBe(money(12 * 15000 - 12 * 4 * 320))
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
