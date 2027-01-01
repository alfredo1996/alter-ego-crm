/**
 * Edit and Close Contract are checked on the contract, the hours and the plan as stored at the
 * click (#276): each change is made in the backend BEHIND the open window, as chat does. The
 * client and contract pages over the real mock backend, on a fixed clock (7 Oct 2026).
 */
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ContractPage } from "@/components/contract/contract-page"
import { ClientPage } from "@/components/crm/client-page"
import { getBackend } from "@/lib/backend"
import { __resetMockState } from "@/lib/backend/mock"

import type { ContractAmendment, CreateEngagementInput, Engagement, UpdateEngagementInput } from "@/types"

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

const CHANGED = "This contract changed while this window was open, so nothing was saved."
const AGAIN = "Check it, then save again."
const LOCKED = "Hours were logged on this contract while this window was open, so its signed rate is locked and nothing was saved."
const LATE = "The hours or planned days after the last day changed while this window was open, so nothing was saved."
const STRANDED = "The end moves before the Mar 2027 amendment: it would never apply. Remove it with Amend Contract first."
const UNREAD = "The saved record couldn’t be read again, so nothing was saved. Reload the page."

const db = () => getBackend().db
/** What the app's cache-level handler would toast. */
let failed: string[]
let clientId: string
let contract: Engagement

const amendment = (x: Partial<ContractAmendment>): ContractAmendment => ({
  from: "2027-03", dailyRate: null, addedDays: null, lastDay: null, lastDayBefore: null, note: null, ...x,
})
const stored = async () => (await db().getEngagements("u1")).find((e) => e.id === contract.id)!
/** As chat writes it: the adapter, never through the page. */
const chat = (input: UpdateEngagementInput) => db().updateEngagement("u1", contract.id, input)
const hours = (date: string, h = 8) => db().setTimecard("u1", { engagementId: contract.id, date, hours: h })
const planned = (yearMonth: string, days: number) => db().createAllocation("u1", { engagementId: contract.id, yearMonth, days })
const ends = (date: string) => ({ endMonth: date.slice(0, 7), endDate: date })

const make = async (over: Partial<CreateEngagementInput> = {}, then: UpdateEngagementInput = ends("2027-06-30")) => {
  contract = await db().createEngagement("u1", {
    clientId, name: "Migration", dailyRate: 700, vatApplicable: false, contractedDays: 80, defaultDaysPerMonth: 10, startMonth: "2026-01", ...over,
  })
  await chat(then)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 9, 7, 12))
  __resetMockState()
  failed = []
  clientId = (await db().createClient("u1", { name: "Lumon" })).id
  await make()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const page = (node: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ mutationCache: new MutationCache({ onError: (e) => void failed.push(e.message) }), defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })}
    >
      {node}
    </QueryClientProvider>,
  )
const menu = async (name: RegExp, item: RegExp) => {
  const button = (await screen.findAllByRole("button", { name }))[0]
  button.focus()
  fireEvent.keyDown(button, { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: item }))
}
const edit = async () => {
  page(<ClientPage clientId={clientId} />)
  await menu(/More actions for/, /^Edit/)
  return screen.findByRole("dialog", { name: "Edit Contract" })
}
const onContractPage = async (item: RegExp, role: "dialog" | "alertdialog", name: string) => {
  page(<ContractPage contractId={contract.id} />)
  await menu(/^More actions/, item)
  return screen.findByRole(role, { name })
}
const field = (dialog: HTMLElement, label: string | RegExp) => within(dialog).getByLabelText(label) as HTMLInputElement
const type = (dialog: HTMLElement, label: string | RegExp, value: string) => fireEvent.change(field(dialog, label), { target: { value } })
const active = (dialog: HTMLElement) => within(dialog).getByRole("switch", { name: "Active" })
/** jsdom's own step check refuses 700 at step 0.01, which no browser does. */
const save = (dialog: HTMLElement) => {
  dialog.querySelector("form")!.noValidate = true
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
}
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
const alertSays = (dialog: HTMLElement, text: string) => waitFor(() => expect(within(dialog).getByRole("alert").textContent?.trim()).toBe(text))
const spy = () => vi.spyOn(db(), "updateEngagement")

describe("Edit Contract, changed in chat while its window is open", () => {
  it.each([
    {
      row: "an end before an amendment added meanwhile",
      meanwhile: () => chat({ amendments: [amendment({ dailyRate: 900 })] }),
      typed: (d: HTMLElement) => type(d, "End date", "2026-12-31"),
      alert: CHANGED,
      says: STRANDED,
      kept: (d: HTMLElement) => expect(field(d, "End date")).toHaveValue("2026-12-31"),
      fix: (d: HTMLElement) => type(d, "End date", "2027-04-30"),
      written: { endDate: "2027-04-30", amendments: [amendment({ dailyRate: 900 })] },
    },
    {
      row: "Active switched off before an amendment added meanwhile",
      meanwhile: () => chat({ amendments: [amendment({ dailyRate: 900 })] }),
      typed: (d: HTMLElement) => fireEvent.click(active(d)),
      alert: CHANGED,
      says: STRANDED,
      kept: (d: HTMLElement) => expect(active(d)).not.toBeChecked(),
      fix: (d: HTMLElement) => {
        fireEvent.click(active(d))
        type(d, "Name", "Move")
      },
      written: { isActive: true, name: "Move", endDate: "2027-06-30", amendments: [amendment({ dailyRate: 900 })] },
    },
    {
      row: "the budget emptied under days added meanwhile",
      meanwhile: () => chat({ amendments: [amendment({ addedDays: 10 })] }),
      typed: (d: HTMLElement) => type(d, "Signed days", ""),
      alert: CHANGED,
      says: "Amendments add 10 days to this budget, so it can't become time and materials. Remove them with Amend Contract first.",
      kept: (d: HTMLElement) => expect(field(d, "Signed days")).toHaveValue(null),
      fix: (d: HTMLElement) => type(d, "Signed days", "90"),
      written: { contractedDays: 90, amendments: [amendment({ addedDays: 10 })] },
    },
    {
      row: "a start after an end set meanwhile",
      meanwhile: () => chat(ends("2026-10-31")),
      typed: (d: HTMLElement) => type(d, /^Start/, "2026-11"),
      alert: CHANGED,
      says: "The end date cannot be before the start month",
      kept: (d: HTMLElement) => {
        expect(field(d, /^Start/)).toHaveValue("2026-11")
        // Left alone, so it is the stored one.
        expect(field(d, "End date")).toHaveValue("2026-10-31")
      },
      fix: (d: HTMLElement) => type(d, /^Start/, "2026-02"),
      written: { startMonth: "2026-02", endDate: "2026-10-31" },
    },
  ])("refuses $row, and saves the correction in one click", async ({ meanwhile, typed, alert, says, kept, fix, written }) => {
    const dialog = await edit()
    typed(dialog)
    await meanwhile()
    const before = await stored()
    const write = spy()
    save(dialog)
    await alertSays(dialog, alert)
    expect(await within(dialog).findByText(says)).toBeInTheDocument()
    expect(write).not.toHaveBeenCalled()
    expect(await stored()).toEqual(before)
    kept(dialog)
    fix(dialog)
    // A message about the last click does not outlive the next change.
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument()
    save(dialog)
    await closed()
    expect(write).toHaveBeenCalledOnce()
    expect(await stored()).toMatchObject(written)
  })

  it("locks a rate typed before the first hours were logged, keeps the rest, and saves it on the next click", async () => {
    const dialog = await edit()
    type(dialog, "Day rate", "950")
    type(dialog, "Name", "Move")
    fireEvent.click(within(dialog).getByRole("switch", { name: "VAT applicable" }))
    await hours("2026-10-01")
    const write = spy()
    save(dialog)
    await alertSays(dialog, `${LOCKED} ${AGAIN}`)
    expect(write).not.toHaveBeenCalled()
    expect(field(dialog, "Day rate")).toHaveValue("€700/day signed")
    expect(field(dialog, "Name")).toHaveValue("Move")
    // Still compared with what is stored, so the typed change is still warned about.
    expect(dialog).toHaveTextContent("Changes VAT on every month since the start")
    save(dialog)
    await closed()
    expect(write.mock.calls.map((c) => c[2])).toEqual([{ clientId, name: "Move", vatApplicable: true }])
    expect(await stored()).toMatchObject({ dailyRate: 700, name: "Move" })
  })

  it.each([
    ["a note", () => chat({ notes: "Agreed on the call" }), { notes: "Agreed on the call" }],
    ["an amendment before the typed end", () => chat({ amendments: [amendment({ dailyRate: 900 })] }), { amendments: [amendment({ dailyRate: 900 })] }],
  ])("saves in one click beside %s added meanwhile, and keeps both", async (_, meanwhile, theirs) => {
    const dialog = await edit()
    type(dialog, "End date", "2027-04-30")
    await meanwhile()
    const write = spy()
    save(dialog)
    await closed()
    expect(write).toHaveBeenCalledOnce()
    expect(await stored()).toMatchObject({ ...theirs, endDate: "2027-04-30" })
  })

  it.each([
    ["a rename", (d: HTMLElement) => type(d, "Name", "Move"), { name: "Move" }],
    ["a rate", (d: HTMLElement) => type(d, "Day rate", "800"), { dailyRate: 800 }],
    ["an end", (d: HTMLElement) => type(d, "End date", "2027-05-31"), { ...ends("2027-05-31"), isActive: true }],
    ["the Active switch", (d: HTMLElement) => fireEvent.click(active(d)), { ...ends("2026-10-07"), isActive: false }],
  ])("writes %s in one click when nothing changed meanwhile", async (_, typed, input) => {
    const dialog = await edit()
    typed(dialog)
    const write = spy()
    save(dialog)
    await closed()
    expect(write.mock.calls.map((c) => c[2])).toStrictEqual([{ clientId, ...input }])
  })

  it.each([
    ["typing an end over a close made meanwhile", (d: HTMLElement) => type(d, "End date", "2027-05-31"), { isActive: false, ...ends("2026-09-30") }, { isActive: false, ...ends("2027-05-31") }],
    ["switching Active off over an earlier end set meanwhile", (d: HTMLElement) => fireEvent.click(active(d)), ends("2026-09-30"), { isActive: false, ...ends("2026-09-30") }],
  ])("asks again when %s", async (_, typed, theirs, second) => {
    const dialog = await edit()
    typed(dialog)
    await chat(theirs)
    const write = spy()
    save(dialog)
    await alertSays(dialog, `${CHANGED} ${AGAIN}`)
    expect(write).not.toHaveBeenCalled()
    save(dialog)
    await closed()
    expect(await stored()).toMatchObject(second)
  })

  it("asks again when Reopen would take away an end given meanwhile, then reopens", async () => {
    await chat({ isActive: false, endMonth: null, endDate: null })
    const dialog = await onContractPage(/^Reopen/, "dialog", "Edit Contract")
    await chat(ends("2026-09-30"))
    const write = spy()
    save(dialog)
    await alertSays(dialog, `${CHANGED} ${AGAIN}`)
    expect(write).not.toHaveBeenCalled()
    expect(active(dialog)).toBeChecked()
    save(dialog)
    await closed()
    expect(await stored()).toMatchObject({ isActive: true, endMonth: null, endDate: null })
  })

  it("reopens in one click when nothing changed meanwhile", async () => {
    await chat({ isActive: false, ...ends("2026-09-30") })
    const dialog = await onContractPage(/^Reopen/, "dialog", "Edit Contract")
    const write = spy()
    save(dialog)
    await closed()
    expect(write.mock.calls.map((c) => c[2])).toStrictEqual([{ clientId, isActive: true, endMonth: null, endDate: null }])
  })

  it.each([
    ["hours", () => hours("2027-05-10"), "8 h logged after the end date (10 May) stay: clear them on Hours if they won't happen."],
    ["planned days", () => planned("2027-05", 4), "4 days planned after the end month (May 2027) still count as revenue: zero them in Edit Plan on Projections if they won't happen."],
  ])("asks again when %s land after the typed end, and shows them", async (_, meanwhile, warning) => {
    const dialog = await edit()
    type(dialog, "End date", "2027-04-30")
    await meanwhile()
    const write = spy()
    save(dialog)
    await alertSays(dialog, `${LATE} ${AGAIN}`)
    expect(write).not.toHaveBeenCalled()
    expect(dialog).toHaveTextContent(warning)
    save(dialog)
    await closed()
    expect(await stored()).toMatchObject({ endDate: "2027-04-30" })
  })

  it("does not ask for hours and planned days before the typed end", async () => {
    const dialog = await edit()
    type(dialog, "End date", "2027-04-30")
    await hours("2026-10-01")
    await planned("2027-04", 4)
    save(dialog)
    await closed()
    expect(await stored()).toMatchObject({ endDate: "2027-04-30" })
  })

  it("lays an hourly contract over in days and shows it in hours", async () => {
    await db().deleteEngagement("u1", contract.id)
    await make({ unit: "hour", dailyRate: 600, contractedDays: 12.5, defaultDaysPerMonth: 5 })
    const dialog = await edit()
    type(dialog, "Signed hours", "")
    await chat({ amendments: [amendment({ addedDays: 10 })], dailyRate: 640 })
    save(dialog)
    await alertSays(dialog, CHANGED)
    expect(await within(dialog).findByText("Amendments add 80 hours to this budget, so it can't become time and materials. Remove them with Amend Contract first.")).toBeInTheDocument()
    expect(field(dialog, "Hourly rate")).toHaveValue(80)
    type(dialog, "Signed hours", "120")
    const write = spy()
    save(dialog)
    await closed()
    expect(write.mock.calls.map((c) => c[2])).toStrictEqual([{ clientId, contractedDays: 15 }])
  })

  it.each([
    ["the contract", () => vi.spyOn(db(), "getEngagements").mockResolvedValue([]), (d: HTMLElement) => type(d, "Name", "Move")],
    ["the hours", () => vi.spyOn(db(), "getTimecards").mockRejectedValue(new Error("offline")), (d: HTMLElement) => type(d, "End date", "2027-04-30")],
    ["a refused, empty list of hours", () => vi.spyOn(db(), "getTimecards").mockResolvedValue([]), (d: HTMLElement) => type(d, "End date", "2027-04-30")],
    ["the plan", () => vi.spyOn(db(), "getAllocations").mockRejectedValue(new Error("offline")), (d: HTMLElement) => type(d, "End date", "2027-04-30")],
  ])("writes nothing and says so when %s cannot be read again", async (_, refuse, typed) => {
    // Hours on another contract, so an empty read of them is a refused one.
    await db().setTimecard("u1", { engagementId: "other", date: "2026-10-01", hours: 8 })
    const dialog = await edit()
    typed(dialog)
    refuse()
    const write = spy()
    save(dialog)
    await waitFor(() => expect(failed).toEqual([UNREAD]))
    expect(write).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  /** Holds the next read of the hours until released. */
  const holdHours = () => {
    let release = () => {}
    const read = db().getTimecards.bind(db())
    const held = vi.spyOn(db(), "getTimecards").mockImplementationOnce(
      (u) => new Promise((resolve) => (release = () => void read(u).then(resolve))),
    )
    return { held, release: () => release() }
  }

  it("writes nothing once Cancel is clicked while it reads", async () => {
    const dialog = await edit()
    type(dialog, "End date", "2027-04-30")
    const { held, release } = holdHours()
    const write = spy()
    save(dialog)
    await waitFor(() => expect(held).toHaveBeenCalled())
    expect(within(dialog).getByRole("button", { name: "Saving…" })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    release()
    await closed()
    await new Promise((r) => setTimeout(r, 300))
    expect(write).not.toHaveBeenCalled()
  })

  it("leaves a window opened since alone when an earlier save lands", async () => {
    const dialog = await edit()
    type(dialog, "Name", "Move")
    let land = () => {}
    const real = db().updateEngagement.bind(db())
    const write = spy().mockImplementationOnce((...args) => new Promise((resolve) => (land = () => void real(...args).then(resolve))))
    save(dialog)
    await waitFor(() => expect(write).toHaveBeenCalled())
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await closed()
    await menu(/More actions for/, /^Edit/)
    await screen.findByRole("dialog", { name: "Edit Contract" })
    land()
    await waitFor(async () => expect((await stored()).name).toBe("Move"))
    await new Promise((r) => setTimeout(r, 300))
    expect(screen.getByRole("dialog", { name: "Edit Contract" })).toBeInTheDocument()
  })
})

describe("Close Contract, with hours or planned days logged while it is open", () => {
  const close = async () => onContractPage(/^Close Contract/, "alertdialog", "Close Contract")
  const confirm = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Close Contract" }))
  const gone = () => waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())

  it.each([
    ["the first hour, a late one", false, () => hours("2026-10-20"), "8 h dated after its last day (20 Oct)"],
    ["a later hour", true, () => hours("2026-10-20"), "8 h dated after its last day (20 Oct)"],
    ["planned days", false, () => planned("2026-11", 4), "4 days planned after Oct 2026"],
  ])("asks again for %s, then closes", async (_, worked, meanwhile, warning) => {
    if (worked) await hours("2026-10-01")
    const dialog = await close()
    await meanwhile()
    const write = spy()
    confirm(dialog)
    await alertSays(dialog, `${LATE} Check what closing does now, then confirm again.`)
    expect(write).not.toHaveBeenCalled()
    expect(dialog).toHaveTextContent(warning)
    confirm(dialog)
    await gone()
    expect(await stored()).toMatchObject({ isActive: false, endDate: "2026-10-07" })
  })

  it("closes in one click beside hours and planned days before its last day", async () => {
    const dialog = await close()
    await hours("2026-10-01")
    await planned("2026-10", 4)
    confirm(dialog)
    await gone()
    expect(await stored()).toMatchObject({ isActive: false, endDate: "2026-10-07" })
  })

  it("writes nothing when the planned days cannot be read again", async () => {
    await planned("2026-10", 4)
    const dialog = await close()
    vi.spyOn(db(), "getAllocations").mockResolvedValue([])
    const write = spy()
    confirm(dialog)
    await waitFor(() => expect(failed).toEqual([UNREAD]))
    expect(write).not.toHaveBeenCalled()
  })
})
