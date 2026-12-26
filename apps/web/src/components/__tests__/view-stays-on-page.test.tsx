import { ReportsShell } from "@alter-ego/finance/components/reports/reports-shell"
import { TransactionsShell } from "@alter-ego/finance/components/transactions/transactions-shell"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { format, subDays, subMonths } from "date-fns"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { BillingShell } from "@/components/crm/billing-shell"
import { ClientsShell } from "@/components/crm/clients-shell"
import { PipelineShell } from "@/components/crm/pipeline-shell"
import { SolutionCatalog } from "@/components/crm/solution-catalog"
import { TimecardWeek } from "@/components/crm/timecard-week"
import { MonthEndShell } from "@/components/month-end/month-end-shell"
import { getBackend } from "@/lib/backend"
import { __resetMockState } from "@/lib/backend/mock"
import { weekMonday } from "@/lib/timecards"

import "@/lib/finance-host"

// A filter must ask the server for nothing: any call to the router is a fetch, and a failed one reloads the page.
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock("next/navigation", async () => ({ ...(await import("@/test-utils/next-address")), useRouter: () => router }))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))

const now = new Date()
const lastMonth = format(subMonths(now, 1), "yyyy-MM")
const monday = weekMonday(null, now)

beforeEach(async () => {
  __resetMockState()
  const { db } = getBackend()
  const client = await db.createClient("u1", { name: "Nordwind" })
  await db.createInvoice("u1", { clientId: client.id, yearMonth: lastMonth, fromMonth: null, number: "1", amount: 100, vat: 0, dueDate: subDays(now, 3), paidDate: null })
  await db.createOpportunity("u1", { clientId: client.id, title: "Deal", stage: "lead", probability: 20, dailyRate: 500, estimatedDaysPerMonth: 4, estimatedDurationMonths: 3, vatApplicable: true })
  await db.createEngagement("u1", { clientId: client.id, name: "Contract", dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5, startMonth: null })
  const account = await getBackend().db.createAccount("u1", { name: "Everyday", type: "checking", currency: "EUR", balance: 100 })
  await db.createTransaction("u1", { accountId: account.id, type: "expense", amount: 4, currency: "EUR", description: "Beans", date: now })
  await db.createSolution("u1", { clientId: client.id, name: "Search" })
  await db.createCompanyAccount("u1", { name: "Main", openingBalance: 0, openingDate: subMonths(now, 6) })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const tab = (name: RegExp) => async () => {
  const el = await screen.findByRole("tab", { name })
  fireEvent.mouseDown(el)
  fireEvent.click(el)
}
const click = (role: "button" | "link", name: string | RegExp) => async () => fireEvent.click((await screen.findAllByRole(role, { name }))[0])
// Two clicks before the page renders again: the second is on the address already there, and Back must not need two.
const clickTwice = (name: string) => async () => {
  const [link] = await screen.findAllByRole("link", { name })
  act(() => {
    link.click()
    link.click()
  })
}
const pick = (combobox: string, option: string) => async () => {
  fireEvent.keyDown(await screen.findByRole("combobox", { name: combobox }), { key: "ArrowDown" })
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
}
// Every filter a Transactions address can hold.
const FILTERS = "categoryId=c&accountId=a&type=expense&search=x&uncategorized=true&dateFrom=2026-01-01&dateTo=2026-01-31&minAmount=1&maxAmount=2&hasNote=true&tagIds=t&status=cleared"

const open = (Page: () => React.ReactNode, from: string) => {
  window.history.replaceState(null, "", from)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Page />
    </QueryClientProvider>,
  )
}

// page, its component, the address it opens on, what is chosen, the address then, and whether Back now undoes it.
it.each([
  ["Invoices, a tab", BillingShell, "/invoices?keep=1", tab(/^Paid/), "/invoices?keep=1&status=paid", 0],
  ["Invoices, the overdue link", BillingShell, "/invoices", clickTwice("1 overdue"), "/invoices?status=overdue#invoices", 1],
  ["Pipeline", PipelineShell, "/pipeline?keep=1", tab(/^Lead/), "/pipeline?keep=1&stage=lead", 0],
  ["Clients", ClientsShell, "/clients?keep=1", tab(/^Prospect/), "/clients?keep=1&status=prospect", 0],
  ["Solutions", SolutionCatalog, "/solutions?keep=1", tab(/^Delivered/), "/solutions?keep=1&status=delivered", 0],
  ["Present", SolutionCatalog, "/solutions?keep=1", click("button", "Present"), "/solutions?keep=1&present=1", 0],
  ["Stop Presenting", SolutionCatalog, "/solutions?present=1&keep=1", click("button", "Stop Presenting"), "/solutions?keep=1", 0],
  ["Month End", MonthEndShell, "/month-end?keep=1", click("button", "Previous month"), `/month-end?keep=1&month=${format(subMonths(now, 2), "yyyy-MM")}`, 0],
  ["Transactions", TransactionsShell, "/transactions?keep=1", tab(/^Expense/), "/transactions?keep=1&type=expense", 0],
  ["Transactions, Clear All", TransactionsShell, `/transactions?keep=1&${FILTERS}`, click("button", "Clear All"), "/transactions?keep=1", 0],
  ["Reports, another kind of period", ReportsShell, "/reports?keep=1&p=rolling&n=3", pick("Period type", "Last 12 months"), "/reports?keep=1&p=last12", 0],
  ["Reports, the period", ReportsShell, "/reports?keep=1&p=monthly&y=2026&m=3", click("button", /^Previous month/), "/reports?keep=1&p=monthly&y=2026&m=2", 0],
  ["Hours, a week back", TimecardWeek, `/hours?week=${monday}`, clickTwice("Previous week"), `/hours?week=${format(subDays(new Date(`${monday}T00:00:00`), 7), "yyyy-MM-dd")}`, 1],
  ["Hours, this week", TimecardWeek, "/hours?week=2026-01-05", clickTwice("This Week"), "/hours", 1],
])("%s: the address changes and the router is left alone", async (_page, Page, from, choose, to, pushed) => {
  open(Page, from)
  const entries = window.history.length
  await choose()
  expect(window.location.pathname + window.location.search + window.location.hash).toBe(to)
  expect(window.history.length - entries).toBe(pushed)
  expect([...router.push.mock.calls, ...router.replace.mock.calls]).toEqual([])
})

it("leaves a modified click on a view's link to the browser", async () => {
  open(BillingShell, "/invoices")
  const [link] = await screen.findAllByRole("link", { name: "1 overdue" })
  const search = screen.getByRole("searchbox", { name: "Search invoices" })
  fireEvent.change(search, { target: { value: "nord" } })
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView")
  // After React's handlers: what they left to the browser, which jsdom would otherwise follow.
  let prevented: boolean | undefined
  window.addEventListener("click", (e) => { prevented = e.defaultPrevented; e.preventDefault() }, { once: true })
  fireEvent.click(link, { metaKey: true })
  expect(prevented).toBe(false)
  expect(window.location.pathname + window.location.search).toBe("/invoices")
  expect(scroll).not.toHaveBeenCalled()
  expect(search).toHaveValue("nord")
})
