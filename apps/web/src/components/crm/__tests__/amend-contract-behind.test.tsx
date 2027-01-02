/**
 * Amend Contract writes the whole list of amendments (#259): the contract changes in the
 * backend BEHIND the open window, as chat does, and nothing it added may be lost. The
 * client page over the real mock backend, on a fixed clock (7 Oct 2026).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ContractPage } from "@/components/contract/contract-page"
import { ClientPage } from "@/components/crm/client-page"
import { getBackend } from "@/lib/backend"
import { __resetMockState } from "@/lib/backend/mock"

import type { ContractAmendment, Engagement } from "@/types"

const toasts = vi.hoisted(() => [] as { title?: string }[])
vi.mock("@alter-ego/ui/use-toast", () => ({ toast: (x: { title?: string }) => void toasts.push(x) }))
vi.mock("@/lib/backend", async () => {
  const { createMockAdapter } = await import("@/lib/backend/mock")
  const adapter = createMockAdapter()
  return { getBackend: () => adapter }
})
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}))

const amendment = (from: string, dailyRate: number): ContractAmendment => ({
  from, dailyRate, addedDays: null, lastDay: null, lastDayBefore: null, note: null,
})
const DEC = amendment("2026-12", 750)
const APRIL = amendment("2027-04", 900)
const CHANGED = "This contract changed while this window was open, so nothing was saved."

const db = () => getBackend().db
let contract: Engagement
let clientId: string
const stored = async () => (await db().getEngagements("u1")).find((e) => e.id === contract.id)?.amendments ?? []
const months = async () => (await stored()).map((a) => [a.from, a.dailyRate])
/** As chat writes it: the adapter, never through the page. */
const chat = (input: Parameters<ReturnType<typeof db>["updateEngagement"]>[2]) => db().updateEngagement("u1", contract.id, input)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 9, 7, 12))
  __resetMockState()
  toasts.length = 0
  clientId = (await db().createClient("u1", { name: "Lumon" })).id
  contract = await db().createEngagement("u1", {
    clientId, name: "Migration", dailyRate: 700, vatApplicable: false, contractedDays: 80, defaultDaysPerMonth: 10, startMonth: "2026-01",
  })
  await chat({ amendments: [DEC] })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function openAmend() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })}>
      <ClientPage clientId={clientId} />
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole("button", { name: "Amend Contract" }))
  return screen.findByRole("dialog", { name: "Amend Contract" })
}
const rateFrom = (dialog: HTMLElement, from: string, rate: string) => {
  fireEvent.change(within(dialog).getByLabelText("From"), { target: { value: from } })
  fireEvent.change(within(dialog).getByLabelText("New Day Rate"), { target: { value: rate } })
}
const save = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Save Amendment" }))
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
const askRemoval = async (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove the Dec 2026 amendment" }))
  return screen.findByRole("alertdialog")
}
const confirmRemoval = (confirm: HTMLElement) => fireEvent.click(within(confirm).getByRole("button", { name: "Remove Amendment" }))

describe("Amend Contract while chat writes the same contract", () => {
  it("shows an amendment added meanwhile before saving, then keeps both", async () => {
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    await chat({ amendments: [DEC, APRIL] })
    const write = vi.spyOn(db(), "updateEngagement")
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${CHANGED} Check the new outcome, then save again.`)
    expect(write).not.toHaveBeenCalled()
    expect(within(dialog).getByRole("region", { name: "History" })).toHaveTextContent("Apr 2027")
    expect(within(dialog).getByLabelText("New Day Rate")).toHaveValue(800)
    save(dialog)
    await closed()
    expect(await months()).toEqual([["2026-12", 750], ["2027-01", 800], ["2027-04", 900]])
    expect(write).toHaveBeenCalledTimes(1)
  })

  it("asks on the click after the hours could not be read", async () => {
    await db().setTimecard("u1", { engagementId: "other", date: "2026-10-01", hours: 8 })
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    await chat({ amendments: [DEC, APRIL] })
    vi.spyOn(db(), "getTimecards").mockRejectedValueOnce(new Error("offline"))
    const write = vi.spyOn(db(), "updateEngagement")
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The contract couldn't be read again")
    save(dialog)
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent(CHANGED))
    expect(write).not.toHaveBeenCalled()
  })

  it("says what an amendment for the same month added meanwhile reads now, and writes nothing", async () => {
    const dialog = await openAmend()
    rateFrom(dialog, "2027-04", "800")
    await chat({ amendments: [DEC, APRIL] })
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(CHANGED)
    expect(dialog).toHaveTextContent("The Apr 2027 amendment now reads €800/day (was €900/day).")
    expect(await months()).toEqual([["2026-12", 750], ["2027-04", 900]])
    // A message about the last click does not outlive the next keystroke.
    rateFrom(dialog, "2027-05", "800")
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument()
  })

  it("shows the refusal of a contract closed meanwhile, and writes nothing", async () => {
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    await chat({ isActive: false, endMonth: "2026-12", endDate: "2026-12-31" })
    save(dialog)
    await waitFor(() => expect(dialog).toHaveTextContent(`${CHANGED}`))
    expect(dialog).toHaveTextContent("The contract ends on 31 Dec 2026")
    expect(dialog).not.toHaveTextContent("then save again")
    expect(within(dialog).getByRole("button", { name: "Save Amendment" })).toBeDisabled()
    expect(await months()).toEqual([["2026-12", 750]])
  })

  it("closes on a contract deleted meanwhile, saying nothing was saved", async () => {
    await db().createEngagement("u1", { clientId, name: "Other", dailyRate: 500, vatApplicable: false, contractedDays: null, defaultDaysPerMonth: 5 })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ClientPage clientId={clientId} />
      </QueryClientProvider>,
    )
    const card = await screen.findByRole("article", { name: "Migration" })
    fireEvent.click(within(card).getByRole("button", { name: "Amend Contract" }))
    const dialog = await screen.findByRole("dialog", { name: "Amend Contract" })
    rateFrom(dialog, "2027-01", "800")
    await db().deleteEngagement("u1", contract.id)
    const write = vi.spyOn(db(), "updateEngagement")
    save(dialog)
    await closed()
    expect(toasts.map((x) => x.title)).toEqual(["This contract was deleted meanwhile, so nothing was saved."])
    expect(write).not.toHaveBeenCalled()
  })

  it.each([
    ["comes back empty", () => Promise.resolve([])],
    ["fails", () => Promise.reject(new Error("offline"))],
  ])("writes nothing when the read %s, and stays open", async (_label, answer) => {
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    vi.spyOn(db(), "getEngagements").mockImplementation(answer)
    const write = vi.spyOn(db(), "updateEngagement")
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The contract couldn't be read again, so nothing was saved. Reload the page.")
    expect(write).not.toHaveBeenCalled()
  })

  it("asks again before a removal when the contract changed, then keeps what chat added", async () => {
    const dialog = await openAmend()
    const confirm = await askRemoval(dialog)
    await chat({ amendments: [DEC, APRIL] })
    const write = vi.spyOn(db(), "updateEngagement")
    confirmRemoval(confirm)
    await waitFor(() => expect(confirm).toHaveTextContent(`${CHANGED} Check what removing does now, then confirm again.`))
    expect(write).not.toHaveBeenCalled()
    confirmRemoval(confirm)
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())
    await waitFor(async () => expect(await months()).toEqual([["2027-04", 900]]))
    expect(write).toHaveBeenCalledTimes(1)
  })

  it("says an amendment removed meanwhile is already gone, in its own words", async () => {
    const dialog = await openAmend()
    const confirm = await askRemoval(dialog)
    await chat({ amendments: [APRIL] })
    const write = vi.spyOn(db(), "updateEngagement")
    confirmRemoval(confirm)
    await waitFor(() => expect(confirm).toHaveTextContent("The Dec 2026 amendment has already been removed."))
    expect(confirm).not.toHaveTextContent("confirm again")
    expect(within(confirm).queryByRole("button", { name: "Remove Amendment" })).not.toBeInTheDocument()
    expect(confirm).toHaveAccessibleName("Remove Amendment")
    expect(within(confirm).getByRole("alert")).toHaveTextContent("The Dec 2026 amendment has already been removed.")
    await waitFor(() => expect(within(confirm).getByRole("button", { name: "OK" })).toHaveFocus())
    expect(write).not.toHaveBeenCalled()
  })

  it("words the confirm from the amendment as stored now, announcing only that it changed", async () => {
    const dialog = await openAmend()
    const confirm = await askRemoval(dialog)
    await chat({ amendments: [amendment("2026-12", 780)] })
    confirmRemoval(confirm)
    await waitFor(() => expect(confirm).toHaveTextContent("Removes the Dec 2026 amendment: €780/day."))
    expect(within(confirm).getByRole("alert").textContent).toBe(`${CHANGED} Check what removing does now, then confirm again.`)
  })

  it("while it reads: buttons off, Escape keeps the confirm, a closed window writes nothing", async () => {
    let dialog = await openAmend()
    const real = db().getEngagements.bind(db())
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    const read = vi.spyOn(db(), "getEngagements").mockImplementation(async (u) => (await held, real(u)))
    const write = vi.spyOn(db(), "updateEngagement")
    rateFrom(dialog, "2027-01", "800")
    save(dialog)
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Saving…" })).toBeDisabled())
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await closed()
    release()
    await held
    await new Promise((done) => setTimeout(done, 20))
    expect(write).not.toHaveBeenCalled()

    let answer = () => {}
    const again = new Promise<void>((done) => (answer = done))
    read.mockImplementation(async (u) => (await again, real(u)))
    fireEvent.click(screen.getByRole("button", { name: "Amend Contract" }))
    dialog = await screen.findByRole("dialog", { name: "Amend Contract" })
    const confirm = await askRemoval(dialog)
    confirmRemoval(confirm)
    await waitFor(() => expect(within(confirm).getByRole("button", { name: "Removing…" })).toBeDisabled())
    fireEvent.keyDown(confirm, { key: "Escape" })
    expect(confirm).toBeInTheDocument()
    answer()
    await waitFor(async () => expect(await months()).toEqual([]))
  })

  it("takes one click each for a removal and a new amendment in the same window", async () => {
    const dialog = await openAmend()
    const write = vi.spyOn(db(), "updateEngagement")
    confirmRemoval(await askRemoval(dialog))
    await waitFor(() => expect(dialog).toHaveTextContent("No amendments yet."))
    rateFrom(dialog, "2027-01", "800")
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Save Amendment" })).toBeEnabled())
    save(dialog)
    await closed()
    expect(write.mock.calls.map((c) => c[2])).toEqual([{ amendments: [] }, { amendments: [amendment("2027-01", 800)] }])
  })
})

const DATA_CHANGED = "Invoices, hours or planned days changed while this window was open, so nothing was saved."
const invoice = () => db().createInvoice("u1", { clientId, number: "7", yearMonth: "2026-09", amount: 700, vat: 0 })
const september = () => db().setTimecard("u1", { engagementId: contract.id, date: "2026-09-01", hours: 8 })

describe("Amend Contract while chat writes what its preview reads", () => {
  it("shows an invoice issued meanwhile, with Save and Reprice, before anything is written", async () => {
    await september()
    const dialog = await openAmend()
    rateFrom(dialog, "2026-09", "900")
    await invoice()
    const write = vi.spyOn(db(), "updateEngagement")
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${DATA_CHANGED} Check the new outcome, then save again.`)
    expect(dialog).toHaveTextContent("Sep 2026 is invoiced")
    expect(write).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and Reprice" }))
    await closed()
    expect(await months()).toEqual([["2026-09", 900], ["2026-12", 750]])
  })

  // What chat logs or plans moves only the preview's line, when the days run out: no effect changes.
  it.each([
    ["hours logged", 5, () => Promise.all(Array.from({ length: 8 }, (_, i) => db().setTimecard("u1", { engagementId: contract.id, date: `2026-01-0${i + 1}`, hours: 8 })))],
    ["days planned", 100, () => db().createAllocation("u1", { engagementId: contract.id, yearMonth: "2026-10", days: 1 })],
  ])("asks again when %s meanwhile moves only the preview", async (_, contractedDays, fromChat) => {
    await chat({ contractedDays })
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    await fromChat()
    const write = vi.spyOn(db(), "updateEngagement")
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(DATA_CHANGED)
    expect(write).not.toHaveBeenCalled()
  })

  it.each(["getInvoices", "getTimecards", "getAllocations"] as const)("writes nothing when %s comes back empty over rows the page holds", async (method) => {
    await invoice()
    await september()
    await db().createAllocation("u1", { engagementId: contract.id, yearMonth: "2026-11", days: 5 })
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    const write = vi.spyOn(db(), "updateEngagement")
    vi.spyOn(db(), method).mockResolvedValue([])
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The contract couldn't be read again")
    expect(write).not.toHaveBeenCalled()
  })

  it("does not ask again for an hour logged for another client", async () => {
    const other = await db().createEngagement("u1", {
      clientId: (await db().createClient("u1", { name: "Other" })).id, name: "Else", dailyRate: 500, vatApplicable: false, contractedDays: null, defaultDaysPerMonth: 5, startMonth: "2026-01",
    })
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    await db().setTimecard("u1", { engagementId: other.id, date: "2026-10-01", hours: 8 })
    save(dialog)
    await closed()
    expect(await months()).toEqual([["2026-12", 750], ["2027-01", 800]])
  })

  it("asks before removing an amendment whose months were invoiced meanwhile", async () => {
    await chat({ amendments: [amendment("2026-09", 900)] })
    await september()
    const dialog = await openAmend()
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove the Sep 2026 amendment" }))
    const confirm = await screen.findByRole("alertdialog")
    await invoice()
    const write = vi.spyOn(db(), "updateEngagement")
    confirmRemoval(confirm)
    await waitFor(() => expect(within(confirm).getByRole("alert")).toHaveTextContent(`${DATA_CHANGED} Check what removing does now, then confirm again.`))
    expect(write).not.toHaveBeenCalled()
    confirmRemoval(confirm)
    await waitFor(async () => expect(await months()).toEqual([]))
  })

  it.each(["getInvoices", "getTimecards", "getAllocations"] as const)("writes nothing when %s fails", async (method) => {
    const dialog = await openAmend()
    rateFrom(dialog, "2027-01", "800")
    const write = vi.spyOn(db(), "updateEngagement")
    vi.spyOn(db(), method).mockRejectedValue(new Error("offline"))
    save(dialog)
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The contract couldn't be read again")
    expect(write).not.toHaveBeenCalled()
  })
})

describe("Close Contract while chat writes the same contract", () => {
  const PAGE_CHANGED = "This contract changed while this window was open, so nothing was saved. Check what closing does now, then confirm again."
  const current = async () => (await db().getEngagements("u1")).find((e) => e.id === contract.id)!
  /** From the contract's page, which offers Close with or without hours. */
  async function askClose() {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })}>
        <ContractPage contractId={contract.id} />
      </QueryClientProvider>,
    )
    fireEvent.pointerDown(await screen.findByRole("button", { name: "More actions for Migration" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Close Contract" }))
    return screen.findByRole("alertdialog", { name: "Close Contract" })
  }
  const confirm = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Close Contract" }))
  beforeEach(() => chat({ amendments: [] }))

  it("refuses the close once an amendment past today was added, and leaves the contract open", async () => {
    const dialog = await askClose()
    await chat({ amendments: [DEC] })
    const write = vi.spyOn(db(), "updateEngagement")
    confirm(dialog)
    await waitFor(() => expect(dialog).toHaveTextContent("The end moves before the Dec 2026 amendment"))
    expect(within(dialog).getByRole("alert").textContent?.trim()).toBe(CHANGED)
    expect(within(dialog).queryByRole("button", { name: "Close Contract" })).not.toBeInTheDocument()
    expect(write).not.toHaveBeenCalled()
    expect((await current()).isActive).toBe(true)
  })

  it("asks again after any other change, then closes", async () => {
    const dialog = await askClose()
    await chat({ name: "Migration", dailyRate: 720 })
    const write = vi.spyOn(db(), "updateEngagement")
    confirm(dialog)
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent(PAGE_CHANGED))
    expect(write).not.toHaveBeenCalled()
    confirm(dialog)
    await waitFor(async () => expect((await current()).isActive).toBe(false))
    await closed()
  })

  it("never turns into Delete when chat closed the contract meanwhile", async () => {
    const dialog = await askClose()
    await chat({ isActive: false })
    const write = vi.spyOn(db(), "updateEngagement")
    const remove = vi.spyOn(db(), "deleteEngagement")
    confirm(dialog)
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("This contract was closed in the meantime. Nothing is left to confirm."))
    expect(within(dialog).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel"])
    expect(screen.queryByRole("alertdialog", { name: "Delete Contract" })).not.toBeInTheDocument()
    expect(write).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it("says only what changed when chat closed a contract with hours under Delete", async () => {
    await september()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })}>
        <ContractPage contractId={contract.id} />
      </QueryClientProvider>,
    )
    fireEvent.pointerDown(await screen.findByRole("button", { name: "More actions for Migration" }), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete Contract" }))
    const dialog = await screen.findByRole("alertdialog")
    const button = await within(dialog).findByRole("button", { name: "Close Contract" })
    await chat({ isActive: false })
    fireEvent.click(button)
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent?.trim()).toBe(CHANGED))
    expect(within(dialog).queryByRole("button", { name: "Close Contract" })).not.toBeInTheDocument()
  })

  it("closes on one click when nothing changed", async () => {
    const dialog = await askClose()
    const write = vi.spyOn(db(), "updateEngagement")
    confirm(dialog)
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())
    expect(write.mock.calls.map((c) => c[2])).toEqual([{ isActive: false, endDate: "2026-10-07", endMonth: "2026-10" }])
  })

  it("writes nothing when the window is cancelled while it reads", async () => {
    const dialog = await askClose()
    const real = db().getEngagements.bind(db())
    let release = () => {}
    const write = vi.spyOn(db(), "updateEngagement")
    const read = vi.spyOn(db(), "getEngagements").mockImplementationOnce(async (u) => (await new Promise<void>((done) => (release = done)), real(u)))
    confirm(dialog)
    await waitFor(() => expect(read).toHaveBeenCalled())
    fireEvent.keyDown(dialog, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())
    release()
    await new Promise((done) => setTimeout(done, 20))
    expect(write).not.toHaveBeenCalled()
  })
})
