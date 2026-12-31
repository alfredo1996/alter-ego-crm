/**
 * The contract's page over the shared fixtures (lib/__tests__/contract-fixtures), on their day. The
 * figures' maths is lib/__tests__/contract-page.test.ts; this is what the page shows and writes.
 */
import { useCurrentRecordTitle } from "@alter-ego/ui/record-title"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { ClientPage } from "@/components/crm/client-page"
import { LocaleProvider } from "@/components/locale-provider"
import { HoursWaiting } from "@/components/plan/hours-waiting"
import { ContractsSection } from "@/components/projections/contracts-section"
import { ASSIGNMENTS, CLOSED, COLLABORATORS, FUTURE, GRAPH, INVOICES, RETAINER, TIMECARDS, TODAY } from "@/lib/__tests__/contract-fixtures"
import { engagementLabel } from "@/lib/engagements"
import { planCells } from "@/lib/timecards"
import { useSettingsStore } from "@/stores/settings-store"

import { ContractPage } from "../contract-page"

const at = new Date(2026, 0, 1)
const DATA: Record<string, unknown> = {}
const writes = vi.hoisted(() => [] as unknown[][])
const off = vi.hoisted(() => new Set<string>())
const push = vi.hoisted(() => vi.fn())

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/contracts/e1", useSearchParams: () => new URLSearchParams() }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy({}, {
      get: (_db, method) => (...args: unknown[]) => {
        if (/^(update|delete)/.test(String(method))) writes.push([method, ...args])
        return Promise.resolve(DATA[String(method)] ?? [])
      },
    }),
  }),
}))
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: (id: string) => !off.has(id) }))

const PARAGRAPHS = "Rebuild the graph.\n\nTwo releases.\n\nThe third paragraph is folded."

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`))
})
afterAll(() => {
  vi.useRealTimers()
})
beforeEach(() => {
  Object.assign(DATA, {
    getClients: [{ id: "c1", userId: "u1", name: "Acme", isActive: true, createdAt: at, updatedAt: at }],
    getEngagements: [{ ...GRAPH, notes: PARAGRAPHS, summaryUpdatedAt: new Date(2026, 10, 30) }, RETAINER, FUTURE, CLOSED],
    getTimecards: TIMECARDS,
    getInvoices: INVOICES,
    getAssignments: ASSIGNMENTS,
    getCollaborators: COLLABORATORS,
  })
})
afterEach(() => {
  cleanup()
  useSettingsStore.setState({ language: "en" })
  off.clear()
  writes.length = 0
  push.mockClear()
  for (const k of Object.keys(DATA)) delete DATA[k]
})

function mount(ui: React.ReactNode, language: "en" | "it" = "en") {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </LocaleProvider>,
  )
}
async function show(id: string, locale?: "en" | "it") {
  mount(<ContractPage contractId={id} />, locale)
  return within(await screen.findByRole("region", { name: locale === "it" ? "Numeri del contratto" : "Contract figures" }))
}
/** A StatCard's text, label first. */
const card = (region: Awaited<ReturnType<typeof show>>, label: string) => region.getByText(label).parentElement!.textContent

describe("ContractPage", () => {
  it.each([
    ["capped", "e1", ["Days left77 daysof 90 · runs out", "To invoice€1,820.00November · net", "Invoiced€3,900.002 invoices · 1 unpaid", "Margin so far91%€6,120.00 on €6,760.00 worked"]],
    ["with no cap", "e2", ["Worked in December0 daysof 10 days planned", "To invoice€675.00November · net", "Invoiced€675.001 invoice · 1 unpaid", "Margin so far100%€1,350.00 on €1,350.00 worked"]],
    ["not started", "e3", ["Days left60 daysof 60", "To invoice€0.00Starts in February", "Invoiced€0.00No invoices yet", "Contract value€32,40060 days × €540/day"]],
    ["closed", "e4", ["Days left4 daysof 5", "To invoice€500.00September · net", "Invoiced€0.00No invoices yet", "Margin so far100%€500.00 on €500.00 worked"]],
  ])("a contract %s shows its four numbers", async (_, id, expected) => {
    const figures = await show(id)
    const text = document.querySelector("[aria-label='Contract figures']")!.textContent
    expect(figures).toBeDefined()
    for (const part of expected) expect(text).toContain(part)
  })

  it("days left, to invoice and the quarter's margin are the client page's", async () => {
    DATA.getEngagements = [GRAPH]
    DATA.getInvoices = INVOICES.slice(0, 1)
    mount(<ClientPage clientId="c1" />)
    const summary = await screen.findByRole("region", { name: "Summary" })
    const theirs = {
      left: within(summary).getByText(/days left/i).parentElement!.querySelector("[data-slot=stat-value]")!.textContent,
      toInvoice: within(summary).getByText("Next invoice").parentElement!.querySelector("[data-slot=stat-value]")!.textContent,
      margin: document.body.textContent!.match(/(€[\d,.]+) on (€[\d,.]+) revenue/)!.slice(1),
    }
    cleanup()

    const figures = await show("e1")
    expect(card(figures, "Days left")).toContain(theirs.left)
    expect(card(figures, "To invoice")).toContain(theirs.toInvoice)
    const quarter = screen.getByRole("button", { name: "Q4 2026" }).closest("tr")!
    const cells = within(quarter).getAllByRole("cell").map((c) => c.textContent)
    // The table rounds to euros; the client page's line does not.
    const [margin, revenue] = theirs.margin.map((s) => `€${Math.round(Number(s.slice(1).replace(/,/g, ""))).toLocaleString("en-US")}`)
    expect(cells).toContain(revenue)
    expect(cells.some((c) => c!.startsWith(margin))).toBe(true)
  })

  // Graph: 90 d, 13 worked, 6 + 8 planned to January. Projections and Hours draw the same two lines' component.
  it.each([
    ["en", "Summary", "Days left on contracts", "77 days", "Days left", ["77 d left of 90", "13 spent · 14 planned", "63 d to plan"], "To plan"],
    ["it", "Riepilogo", "Giorni rimasti sui contratti", "77 giorni", "Giorni rimasti", ["77 gg rimasti su 90", "13 usati · 14 pianificati", "63 gg da pianificare"], "Da pianificare"],
  ] as const)("in %s every page says the same days left, and calls the rest to plan", async (language, summary, label, left, figure, lines, legend) => {
    const graph = { ...GRAPH, endMonth: "2027-01" }
    DATA.getEngagements = [graph]
    mount(<ClientPage clientId="c1" />, language)
    expect(within(await screen.findByRole("region", { name: summary })).getByText(label).parentElement!.textContent).toContain(left)
    cleanup()
    expect(card(await show("e1", language), figure)).toContain(left)
    cleanup()
    const cells = [...planCells([graph], [], "2026-12").values()]
    mount(<ContractsSection today={TODAY} rows={[{ id: "e1", name: "Graph", client: "Acme", clientId: "c1", lastPlanned: null, unit: "day", input: { engagement: graph, timecards: TIMECARDS, cells, allocations: [] } }]} />, language)
    expect([...document.querySelectorAll("li div[title]")].map((el) => el.textContent)).toEqual(lines)
    // The bar's empty part is the days with no month, not the days left.
    expect(screen.getByText(legend)).toBeInTheDocument()
  })

  // October logged 4 d and November 7 d against 8 planned: both wait for Use until the plan holds them.
  it.each([
    ["en", "October and November hours are not in the plan yet.", "Edit Plan"],
    ["it", "Le ore di ottobre e novembre non sono ancora nel piano.", "Modifica piano"],
  ] as const)("in %s says which hours wait for Use, on the contract and on the client's card, until they are used", async (language, line, link) => {
    DATA.getEngagements = [GRAPH]
    for (const ui of [<ContractPage key="p" contractId="e1" />, <ClientPage key="c" clientId="c1" />]) {
      mount(ui, language)
      const note = await screen.findByText(line, { exact: false })
      expect(within(note).getByRole("link", { name: link })).toHaveAttribute("href", "/projections?edit=1")
      cleanup()
    }
    DATA.getAllocations = [["2026-10", 4], ["2026-11", 7]].map(([yearMonth, days]) => ({ id: `e1_${yearMonth}`, userId: "u1", engagementId: "e1", yearMonth, days }))
    for (const ui of [<ContractPage key="p" contractId="e1" />, <ClientPage key="c" clientId="c1" />]) {
      mount(ui, language)
      await screen.findAllByText("Graph", { exact: false })
      expect(screen.queryByText(line, { exact: false })).toBeNull()
      cleanup()
    }
  })

  const note = (months: { plan?: string[]; monthEnd?: string[] }) =>
    mount(<HoursWaiting plan={[]} monthEnd={[]} {...months} currentMonth="2026-12" />)
  const lines = () => [...document.querySelectorAll("p")].map((p) => [p.textContent, p.querySelector("a")?.getAttribute("href")])

  it("links the months Edit Plan no longer shows to Month End, with the year when it is another", () => {
    note({ plan: ["2026-10"], monthEnd: ["2025-11", "2026-05"] })
    expect(lines()).toEqual([
      ["October hours are not in the plan yet. Edit Plan", "/projections?edit=1"],
      ["November 2025 and May hours are not in the plan yet. Month End", "/month-end?month=2025-11"],
    ])
  })

  it("with Accounting off does not name the months only Month End could fill", () => {
    off.add("accounting")
    note({ monthEnd: ["2026-05"] })
    expect(lines()).toEqual([])
  })

  it("says the contract's name for the tab's title", async () => {
    await show("e1")
    expect(renderHook(() => useCurrentRecordTitle()).result.current).toBe(engagementLabel(GRAPH))
  })

  it("folds a long summary until Read All", async () => {
    await show("e1")
    expect(screen.queryByText(/third paragraph/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Read All" }))
    expect(screen.getByText(/third paragraph/)).toBeInTheDocument()
    // Written on 30 November: the two days of 2 December came after.
    expect(screen.getByText("Updated 30 Nov 2026 · 2 days worked since")).toBeInTheDocument()
  })

  it.each([
    [20_000, 1],
    [20_001, 0],
  ])("a summary of %i characters writes %i times", async (length, times) => {
    await show("e2")
    fireEvent.click(screen.getByRole("button", { name: "Write Summary" }))
    const dialog = within(screen.getByRole("dialog", { name: "Write Summary" }))
    fireEvent.change(dialog.getByRole("textbox", { name: "Summary" }), { target: { value: "a".repeat(length) } })
    fireEvent.submit(dialog.getByRole("textbox", { name: "Summary" }).closest("form")!)
    if (times) await waitFor(() => expect(writes).toHaveLength(1))
    else expect(await dialog.findByRole("alert")).toHaveTextContent("The summary is too long: 20001 of 20000 characters")
    expect(writes).toHaveLength(times)
  })

  const menu = async (name: string, item: string) => {
    fireEvent.pointerDown(screen.getByRole("button", { name: `More actions for ${name}` }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: item }))
  }

  it("Close asks to close even a contract with no hours, and does not offer to delete it", async () => {
    await show("e3")
    await menu("Phase 2", "Close Contract")
    const dialog = within(await screen.findByRole("alertdialog", { name: "Close Contract" }))
    expect(dialog.getByText("“Phase 2” takes no new hours after its last day.")).toBeInTheDocument()
    expect(dialog.getByRole("button", { name: "Close Contract" })).toBeInTheDocument()
  })

  it("Close on a contract with hours does not talk of deleting it", async () => {
    DATA.getEngagements = [{ ...RETAINER, amendments: [{ from: "2026-11", dailyRate: 600, addedDays: null, lastDay: null, lastDayBefore: null, note: null }] }]
    await show("e2")
    // The header says the rate in force, not the signed one.
    expect(document.body.textContent).toContain("10 days/month × €600/day")
    await menu("Retainer", "Close Contract")
    const dialog = await screen.findByRole("alertdialog", { name: "Close Contract" })
    expect(dialog).toHaveTextContent("“Retainer” takes no new hours after its last day.")
    expect(dialog).not.toHaveTextContent(/delete/i)
  })

  it("Close is refused where it would strand a later amendment", async () => {
    DATA.getEngagements = [{ ...RETAINER, amendments: [{ from: "2027-02", dailyRate: 600, addedDays: null, lastDay: null, lastDayBefore: null, note: null }] }]
    await show("e2")
    await menu("Retainer", "Close Contract")
    expect(await screen.findByRole("alertdialog", { name: "Close Contract" })).toHaveTextContent(
      "The end moves before the Feb 2027 amendment: it would never apply. Remove it with Amend Contract first.",
    )
  })

  it("Delete goes back to Contracts", async () => {
    await show("e3")
    await menu("Phase 2", "Delete Contract")
    const dialog = within(await screen.findByRole("alertdialog", { name: "Delete Contract" }))
    fireEvent.click(dialog.getByRole("button", { name: "Delete" }))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/contracts"))
  })

  it("an invoice from the row starts from the client's whole month, and the row says so", async () => {
    DATA.getInvoices = []
    await show("e1")
    const billing = within(screen.getByRole("region", { name: "Billing" }))
    // November: 3,640 of the client's 4,990.
    expect(billing.getByText("Of the client’s €4,990.00: the invoice covers every contract")).toBeInTheDocument()
    expect(billing.getByRole("link", { name: "All Invoices" })).toHaveAttribute("href", "/invoices?customer=c1#invoices")
  })

  it("shows its part of a provisional month in words, with no Create Invoice for it", async () => {
    DATA.getInvoices = [INVOICES[0], { ...INVOICES[0], id: "q", number: "5/2026", fromMonth: "2026-11", yearMonth: "2026-12", amount: 4990, vat: 0 }]
    // Nothing logged in December yet: its hours would keep their part of the invoice.
    DATA.getTimecards = TIMECARDS.filter((t) => t.date < "2026-12")
    const figures = await show("e1")
    const line = "Provisional: €1,820.00 to come from 5/2026 (Nov–Dec 2026)"
    expect(card(figures, "To invoice")).toBe(`To invoice€0.00${line}`)
    const billing = screen.getByRole("region", { name: "Billing" })
    expect(billing).toHaveTextContent(line)
    expect(billing).toHaveTextContent("Final once December 2026 ends")
    expect(within(billing).queryByRole("button", { name: "Create Invoice for November 2026" })).toBeNull()
    expect(document.body.textContent).not.toContain("All ended months invoiced")
  })

  // July to September at €500 a day, 4 days logged in September: €2,000. October has no contract.
  const summer = (invoices: [yearMonth: string, amount: number][], timecards = [{ ...TIMECARDS[0], engagementId: "e2", date: "2026-09-10", hours: 32 }]) =>
    Object.assign(DATA, {
      getEngagements: [{ ...RETAINER, dailyRate: 500, startMonth: "2026-07", endMonth: "2026-09", endDate: "2026-09-30" }],
      getTimecards: timecards,
      getInvoices: invoices.map(([yearMonth, amount]) => ({ ...INVOICES[0], id: yearMonth, number: yearMonth, yearMonth, amount, fromMonth: null, paidDate: null })),
      getAssignments: [],
    })
  const NOTHING_HERE =
    "Nothing to invoice and no invoice on this contract. An invoice for a month in which none of the client’s contracts was running or had hours logged stays on the client."
  const NIENTE_QUI =
    "Niente da fatturare e nessuna fattura su questo contratto. Una fattura per un mese in cui nessun contratto del cliente era in corso né aveva ore registrate resta sul cliente."

  it.each([
    ["en", NOTHING_HERE],
    ["it", NIENTE_QUI],
  ] as const)("with hours logged and their invoice on a month no contract ran, says where it is (%s)", async (locale, text) => {
    summer([["2026-10", 2000]])
    await show("e2", locale)
    expect(document.querySelector("#billing")!.textContent).toContain(text)
  })

  it("with no hours and nothing billed, says the first month comes with the hours", async () => {
    summer([], [])
    await show("e2")
    expect(screen.getByText("Nothing to invoice yet. The first month appears here once its hours are logged.")).toBeDefined()
  })

  // A credit note on October, which no contract takes, leaves the client €2,000 to invoice again.
  it.each([
    ["not while the client has money to invoice that no contract holds", [["2026-09", 2000], ["2026-10", -2000]], false],
    ["when nothing is left over", [["2026-09", 2000]], true],
  ] as const)("says the ended months are all invoiced %s", async (_, invoices, said) => {
    summer(invoices.map(([ym, amount]) => [ym, amount]))
    await show("e2")
    expect(screen.queryByText("All ended months invoiced") !== null).toBe(said)
  })

  it("says both what is to invoice and what is still provisional", async () => {
    DATA.getInvoices = [INVOICES[0], { ...INVOICES[0], id: "q", number: "5/2026", fromMonth: "2026-11", yearMonth: "2026-12", amount: 3000, vat: 0 }]
    DATA.getTimecards = TIMECARDS.filter((t) => t.date < "2026-12")
    const figures = await show("e1")
    const line = "Provisional: €1,094.19 to come from 5/2026 (Nov–Dec 2026)"
    expect(card(figures, "To invoice")).toBe(`To invoice€1,451.62November · net · ${line}`)
    expect(screen.getByRole("region", { name: "Billing" })).toHaveTextContent(line)
  })

  it("says the months ahead are at plan", async () => {
    await show("e1")
    expect(screen.getByText(/From this month on, at plan/)).toBeInTheDocument()
    cleanup()
    // Closed in September: no month of its table is still to come.
    await show("e4")
    expect(screen.queryByText(/From this month on, at plan/)).not.toBeInTheDocument()
  })

  it("Escape keeps a changed summary and closes an unchanged one", async () => {
    await show("e2")
    const escape = () => fireEvent.keyDown(screen.getByRole("textbox", { name: "Summary" }), { key: "Escape" })
    fireEvent.click(screen.getByRole("button", { name: "Write Summary" }))
    escape()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Write Summary" }))
    fireEvent.change(screen.getByRole("textbox", { name: "Summary" }), { target: { value: "Half written" } })
    escape()
    expect(screen.getByRole("textbox", { name: "Summary" })).toHaveValue("Half written")
    // The dialog listens for outside presses from the next tick on.
    await new Promise((r) => setTimeout(r))
    fireEvent.pointerDown(document.body)
    expect(screen.getByRole("textbox", { name: "Summary" })).toHaveValue("Half written")
  })

  it("Save on an untouched summary writes nothing and closes", async () => {
    await show("e1")
    fireEvent.click(within(screen.getByRole("article", { name: "Summary" })).getByRole("button", { name: "Edit" }))
    fireEvent.submit(screen.getByRole("textbox", { name: "Summary" }).closest("form")!)
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(writes).toHaveLength(0)
  })

  it("Show Less brings the fold back into view", async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    await show("e1")
    fireEvent.click(screen.getByRole("button", { name: "Read All" }))
    expect(scroll).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Show Less" }))
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" })
    // The card, below the sticky bar by its own margin: not the button.
    const card = screen.getByRole("article", { name: "Summary" })
    expect(scroll.mock.contexts).toEqual([card])
    expect(card).toHaveClass("scroll-mt-20")
  })

  it("with no start month and hours logged, the Total has no plan, value or margin", async () => {
    DATA.getEngagements = [{ ...GRAPH, startMonth: null }]
    await show("e1")
    const total = screen.getByRole("rowheader", { name: "Total" }).closest("tr")!
    // Planned, logged, the phone's both, value, collaborators, margin, invoiced, to invoice.
    expect(within(total).getAllByRole("cell").map((c) => c.textContent)).toEqual(["–", "13", "13/–", "–", "–", "–", "€4,575", "€1,145"])
  })

  // 80 d at 520: ended months logged 8 + 12 + 12 and the plan ahead still 56 days.
  it.each([
    ["more worked than the plan counted", [], "Total803232/80––––€16,640"],
    ["the months used", ["2026-10", "2026-11"], "Total803232/80€41,600–€41,600100%–€16,640"],
  ])("the Total row, with %s", async (_, used, row) => {
    const graph = { ...GRAPH, amendments: [], contractedDays: 80 }
    DATA.getEngagements = [graph]
    DATA.getAssignments = []
    DATA.getInvoices = []
    DATA.getAllocations = used.map((yearMonth) => ({ engagementId: graph.id, yearMonth, days: 12 }))
    DATA.getTimecards = [["2026-09-07", 64], ["2026-10-06", 96], ["2026-11-03", 96]].map(([date, hours]) => ({ ...TIMECARDS[1], date, hours }))
    await show("e1")
    const total = screen.getByRole("rowheader", { name: "Total" }).closest("tr")!
    expect(total.textContent).toContain(row)
  })

  // 20 d at 500, one quarter: 19 d logged in ended months and December still 6 d in the plan.
  it("a quarter that counts more than the contract is worth has no value or margin either", async () => {
    DATA.getEngagements = [{ ...GRAPH, amendments: [], contractedDays: 20, dailyRate: 500, defaultDaysPerMonth: 7, startMonth: "2026-10", endMonth: "2026-12" }]
    DATA.getAssignments = []
    DATA.getInvoices = []
    DATA.getTimecards = [["2026-10-06", 96], ["2026-11-03", 56]].map(([date, hours]) => ({ ...TIMECARDS[1], date, hours }))
    await show("e1")
    const row = screen.getByRole("rowheader", { name: /Q4 2026/ }).closest("tr")!
    // Planned, logged, the phone's both, value, collaborators, margin.
    expect(within(row).getAllByRole("cell").slice(3, 6).map((c) => c.textContent)).toEqual(["–", "–", "–"])
  })

  it("gives a start month in another year its year on the pill, the signal and the card", async () => {
    DATA.getEngagements = [{ ...FUTURE, startMonth: "2028-03" }]
    await show("e3")
    expect(screen.getAllByText("Starts in March 2028")).toHaveLength(3)
  })

  it("writes its decimals with the language's comma", async () => {
    DATA.getEngagements = [{ ...GRAPH, amendments: [], contractedDays: 12.5 }]
    DATA.getTimecards = [{ ...TIMECARDS[2], hours: 6.5 }]
    DATA.getInvoices = []
    DATA.getAssignments = []
    const figures = await show("e1", "it")
    expect(card(figures, "Giorni rimasti")).toContain("su 12,5")
    expect(screen.getByText("0,81 di 0,81 giorni")).toBeInTheDocument()
  })

  it("counts more than three months to invoice instead of naming them, and names another year's", async () => {
    DATA.getInvoices = []
    DATA.getEngagements = [{ ...RETAINER, startMonth: "2025-12" }]
    const hours = (dates: string[]) => dates.map((date) => ({ ...TIMECARDS[4], date }))
    DATA.getTimecards = hours(["2025-12-01", "2026-11-10"])
    expect(card(await show("e2"), "To invoice")).toContain("December 2025, November · net")
    cleanup()
    DATA.getTimecards = hours(["2025-12-01", "2026-09-10", "2026-10-09", "2026-11-10"])
    expect(card(await show("e2"), "To invoice")).toContain("4 months to invoice")
  })

  it("with its client gone, says so and drops the call signal", async () => {
    DATA.getClients = []
    await show("e1")
    expect(screen.getByText(/^Unknown client · /)).toBeInTheDocument()
    expect(screen.queryByText("No calls yet")).not.toBeInTheDocument()
  })

  it("Reopen opens the contract with Active already on, writing nothing yet", async () => {
    await show("e4")
    await menu("Pilot", "Reopen Contract")
    const dialog = within(await screen.findByRole("dialog"))
    expect(dialog.getByRole("switch", { name: "Active" })).toBeChecked()
    expect(writes).toHaveLength(0)
  })

  it("shows the solution it pays a step of, with who pays each step; without one, only the link", async () => {
    DATA.getSolutions = [{
      id: "s1", userId: "u1", clientId: "c1", engagementId: null, name: "Guest 360", kind: "product", status: "building",
      target: "One record per guest.", sections: {},
      steps: [
        { title: "Matching", state: "now", fromMonth: "2026-09", toMonth: "2026-12", paidBy: { type: "contract", id: "e1" } },
        { title: "Loyalty", state: "later", fromMonth: "2027-01", toMonth: null, paidBy: null },
      ],
    }]
    await show("e1")
    const section = within(screen.getByRole("region", { name: "Solution" }))
    expect(section.getByRole("link", { name: "Guest 360" })).toHaveAttribute("href", "/solutions/s1")
    expect(section.getByText("Step 1 of 2")).toBeInTheDocument()
    expect(section.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Matching.*This contract/),
      expect.stringContaining("Nobody pays for it yet"),
    ])
    cleanup()

    await show("e2")
    expect(screen.queryByRole("heading", { name: "Solution" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Create a Solution" })).toBeInTheDocument()
  })

  it("an unknown id is not found, with the way back", async () => {
    mount(<ContractPage contractId="gone" />)
    expect(await screen.findByText("Contract not found")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to Contracts" })).toHaveAttribute("href", "/contracts")
  })

  it("reads in Italian", async () => {
    await show("e1", "it")
    for (const name of ["Riepilogo", "Numeri", "Fatturazione", "Attività", "Condizioni"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument()
    }
    expect(screen.getByRole("button", { name: "Leggi tutto" })).toBeInTheDocument()
  })

  it("with Accounting off says nothing of invoices", async () => {
    off.add("accounting")
    await show("e1")
    expect(screen.queryByRole("heading", { name: "Billing" })).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/invoice/i)
  })
})
