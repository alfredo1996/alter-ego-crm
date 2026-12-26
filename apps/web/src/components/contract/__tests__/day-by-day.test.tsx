/**
 * Day by Day on the contract's page, over the mock backend: what it shows and what its form writes. The
 * grouping is lib/__tests__/day-by-day.test.ts.
 */
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useSyncExternalStore } from "react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { LocaleProvider } from "@/components/locale-provider"
import { getBackend } from "@/lib/backend"
import { useSettingsStore } from "@/stores/settings-store"

import { ContractPage } from "../contract-page"

import type { CreateEngagementInput, CreateJournalEntryInput, Engagement } from "@/types"

const TODAY = "2026-12-20"
const user = vi.hoisted(() => ({ id: "" }))
const address = vi.hoisted(() => new Set<() => void>())

vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user }) }))
// The address bar, read back after the page writes it.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/contracts/e1",
  useSearchParams: () => {
    const search = useSyncExternalStore((tell) => (address.add(tell), () => address.delete(tell)), () => window.location.search)
    return new URLSearchParams(search)
  },
}))

const replaceState = window.history.replaceState.bind(window.history)
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`))
  window.history.replaceState = (...args) => {
    replaceState(...args)
    address.forEach((tell) => tell())
  }
})
afterAll(() => {
  vi.useRealTimers()
  window.history.replaceState = replaceState
})

const db = () => getBackend().db
let clientId: string
let contract: Engagement
let users = 0

const LONG = `The load retries.\n\n${"One missed file is normal on Mondays. ".repeat(8)}The end of the long text.`
const add = (input: Partial<CreateJournalEntryInput> & { date: string; text: string }) =>
  db().createJournalEntry(user.id, { clientId, engagementId: contract.id, ...input })
const journal = () => db().getJournal(user.id)
const hours = async () => (await db().getTimecards(user.id)).map((t) => [t.date, t.collaboratorId ? "them" : "you", t.hours]).sort()

beforeEach(async () => {
  user.id = `day-${++users}`
  replaceState(null, "", "/contracts/e1")
  clientId = (await db().createClient(user.id, { name: "Nordwind" })).id
  contract = await db().createEngagement(user.id, {
    clientId, name: "Product Graph", dailyRate: 520, vatApplicable: true, contractedDays: 80, defaultDaysPerMonth: 8, startMonth: "2026-10",
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useSettingsStore.setState({ language: "en" })
})

async function show(language: "en" | "it" = "en") {
  useSettingsStore.setState({ language })
  render(
    <LocaleProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ContractPage contractId={contract.id} />
        <Toaster />
      </QueryClientProvider>
    </LocaleProvider>,
  )
  return within(await screen.findByRole("region", { name: language === "it" ? "Giorno per giorno" : "Day by Day" }))
}
type Section = Awaited<ReturnType<typeof show>>

const press = (within_: Pick<Section, "getByRole">, name: string | RegExp) => fireEvent.click(within_.getByRole("button", { name }))
const type = (within_: Pick<Section, "getByRole">, name: string | RegExp, value: string) =>
  fireEvent.change(within_.getByRole("textbox", { name }), { target: { value } })
const form = (section: Section, name = "Add to a Day") => within(section.getByRole("group", { name }))
const openForm = (section: Section) => {
  // The section's own header button comes first; a contract with nothing logged has a second one.
  fireEvent.click(section.getAllByRole("button", { name: "Add to a Day" })[0])
  return form(section)
}
async function choose(within_: Pick<Section, "getByRole">, label: string, option: string | RegExp) {
  fireEvent.keyDown(within_.getByRole("combobox", { name: label }), { key: "Enter" })
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
}
const TEXT = /^Text\./
const closed = (section: Section) => waitFor(() => expect(section.queryByRole("group", { name: "Add to a Day" })).not.toBeInTheDocument())

describe("Day by Day", () => {
  it("folds a long text until Read All, and Show Full Texts opens them all", async () => {
    await add({ date: "2026-12-16", text: LONG })
    await add({ date: "2026-12-17", text: LONG.replace("The end of", "Another end of") })
    const section = await show()
    expect(section.queryByText(/end of the long text/)).not.toBeInTheDocument()
    fireEvent.click(section.getAllByRole("button", { name: "Read All" })[1])
    expect(section.getByText(/The end of the long text/)).toBeInTheDocument()
    expect(section.queryByText(/Another end of/)).not.toBeInTheDocument()
    press(section, "Show Full Texts")
    expect(section.getByText(/Another end of/)).toBeInTheDocument()
    expect(section.queryByRole("button", { name: "Read All" })).not.toBeInTheDocument()
  })

  it("Continue opens the form linked to that entry, and saving it closes the thread", async () => {
    const left = await add({ date: "2026-11-18", text: "Category tree", next: "Review the tree" })
    const section = await show()
    expect(section.getByText("Still open, 32 days")).toBeInTheDocument()
    press(section, "Continue")
    const dialog = form(section)
    expect(dialog.getByRole("combobox", { name: "Continues" })).toHaveTextContent("18 Nov: Category tree")
    type(dialog, TEXT, "Reviewed with merchandising")
    press(dialog, "Save")
    await closed(section)
    expect((await journal()).find((e) => e.id !== left.id)).toMatchObject({
      follows: left.id, date: TODAY, engagementId: contract.id, clientId, solutionId: null, kind: "work", text: "Reviewed with merchandising",
    })
    await waitFor(() => expect(section.queryByText("Still open, 32 days")).not.toBeInTheDocument())
  })

  it("Drop It clears the next step", async () => {
    await add({ date: "2026-11-18", text: "Category tree", next: "Review the tree" })
    const section = await show()
    press(section, "Drop It")
    await waitFor(() => expect(section.queryByRole("button", { name: "Drop It" })).not.toBeInTheDocument())
    expect((await journal())[0].next).toBeNull()
  })

  it("Edit changes an entry, and Delete Entry asks first and joins the thread", async () => {
    const first = await add({ date: "2026-12-02", text: "First" })
    const second = await add({ date: "2026-12-03", text: "Second", follows: first.id, links: ["PR #7"] })
    const third = await add({ date: "2026-12-04", text: "Third", follows: second.id })
    const section = await show()
    press(section, "Edit Second")
    let dialog = form(section, "Edit Entry")
    expect(dialog.getByRole("combobox", { name: "Type" })).toBeDisabled()
    type(dialog, TEXT, "Second, corrected")
    press(dialog, "Save")
    await waitFor(() => expect(section.queryByRole("group", { name: "Edit Entry" })).not.toBeInTheDocument())
    expect((await journal()).find((e) => e.id === second.id)).toMatchObject({ text: "Second, corrected", links: ["PR #7"], follows: first.id })

    press(section, "Edit Second, corrected")
    dialog = form(section, "Edit Entry")
    press(dialog, "Delete Entry")
    const confirm = within(await screen.findByRole("alertdialog", { name: "Delete Entry" }))
    expect(await journal()).toHaveLength(3)
    press(confirm, "Delete Entry")
    await waitFor(async () => expect(await journal()).toHaveLength(2))
    expect((await journal()).find((e) => e.id === third.id)!.follows).toBe(first.id)
  })

  it("says the hours a day already has, and replaces that person's total", async () => {
    const giulia = await db().createCollaborator(user.id, { name: "Giulia Neri", type: "freelancer" })
    await db().setTimecard(user.id, { engagementId: contract.id, date: TODAY, hours: 4, notes: "Loader" })
    await db().setTimecard(user.id, { engagementId: contract.id, date: TODAY, hours: 3, collaboratorId: giulia.id })
    const section = await show()
    const dialog = openForm(section)
    expect(dialog.getByText(/This day already has 4 h/)).toBeInTheDocument()
    type(dialog, "Hours", "6")
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual([[TODAY, "them", 3], [TODAY, "you", 6]])
    expect((await db().getTimecards(user.id)).find((t) => !t.collaboratorId)!.notes).toBe("Loader")
    expect(await journal()).toEqual([])
  })

  it("writes nothing when the hours are refused, and keeps both", async () => {
    const section = await show()
    const dialog = openForm(section)
    type(dialog, "Hours", "9")
    type(dialog, TEXT, "A long day")
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent("That makes 9 h on this client in one day: more than 8.")
    expect(await hours()).toEqual([])
    expect(await journal()).toEqual([])
    expect(dialog.getByRole("textbox", { name: "Hours" })).toHaveValue("9")
    expect(dialog.getByRole("textbox", { name: TEXT })).toHaveValue("A long day")
  })

  it.each([
    ["createJournalEntry", "The hours are saved. What happened was not: try again."],
    ["setTimecard", "What happened is saved. The hours were not: try again."],
  ] as const)("when %s fails, says what was saved and writes it once", async (method, message) => {
    const spies = { setTimecard: vi.spyOn(db(), "setTimecard"), createJournalEntry: vi.spyOn(db(), "createJournalEntry") }
    spies[method].mockRejectedValueOnce(new Error("offline"))
    const section = await show()
    const dialog = openForm(section)
    type(dialog, "Hours", "8")
    type(dialog, TEXT, "ERP export restarted")
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent(message)
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual([[TODAY, "you", 8]])
    expect((await journal()).map((e) => e.text)).toEqual(["ERP export restarted"])
    const other = method === "setTimecard" ? spies.createJournalEntry : spies.setTimecard
    expect(other).toHaveBeenCalledTimes(1)
    expect(spies[method]).toHaveBeenCalledTimes(2)
  })

  it("asks for hours or what happened, and Save and Add Another keeps the date", async () => {
    const section = await show()
    const dialog = openForm(section)
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent("Add hours, what happened, or both.")
    fireEvent.change(dialog.getByLabelText("Date"), { target: { value: "2026-12-01" } })
    await choose(dialog, "Type", "Decision")
    type(dialog, TEXT, "Retry three times")
    press(dialog, "Save and Add Another")
    await waitFor(() => expect(dialog.getByRole("textbox", { name: TEXT })).toHaveValue(""))
    expect(dialog.getByLabelText("Date")).toHaveValue("2026-12-01")
    expect((await journal())[0]).toMatchObject({ kind: "decision", date: "2026-12-01", engagementId: contract.id })
  })

  it("files a call with the meetings, never in the journal, and Edit opens its dialog", async () => {
    const section = await show()
    const dialog = openForm(section)
    await choose(dialog, "Type", "Call")
    expect(dialog.queryByRole("combobox", { name: "Continues" })).not.toBeInTheDocument()
    await choose(dialog, "Contract status", "Green")
    type(dialog, TEXT, "Weekly status")
    press(dialog, "Save")
    await closed(section)
    expect((await db().getMeetings(user.id))[0]).toMatchObject({ engagementId: contract.id, clientId, health: "green", text: "Weekly status" })
    expect(await journal()).toEqual([])
    press(section, "Edit Weekly status")
    expect(await screen.findByRole("dialog", { name: /20 Dec/ })).toBeInTheDocument()
  })

  it("files an entry on the solution the contract builds", async () => {
    const solution = await db().createSolution(user.id, { name: "Knowledge Graph", clientId, engagementId: contract.id })
    const section = await show()
    const dialog = openForm(section)
    type(dialog, TEXT, "Kickoff")
    press(dialog, "Save")
    await closed(section)
    expect((await journal())[0]).toMatchObject({ solutionId: solution.id, engagementId: contract.id })
  })

  it("keeps what is typed when the form is asked for again", async () => {
    await add({ date: "2026-12-02", text: "First" })
    const section = await show()
    const dialog = openForm(section)
    type(dialog, TEXT, "Half written")
    press(section, "Edit First")
    expect(section.getByRole("alert")).toHaveTextContent("Save or cancel what you typed first.")
    expect(dialog.getByRole("textbox", { name: TEXT })).toHaveValue("Half written")
  })

  it("draws the open month, searches every month and opens one from Numbers", async () => {
    await add({ date: "2026-11-18", text: "Category tree" })
    await add({ date: "2026-12-02", text: "Loader" })
    const section = await show()
    expect(section.getByRole("heading", { name: "December 2026 · 8 days planned · 1 entry" })).toBeInTheDocument()
    expect(section.queryByText("Category tree")).not.toBeInTheDocument()
    fireEvent.change(section.getByRole("searchbox"), { target: { value: "categ" } })
    expect(section.getByRole("heading", { name: "“categ” in every month · 1" })).toBeInTheDocument()
    expect(section.getByRole("article", { name: "Wed 18 Nov" })).toHaveTextContent("Category tree")
    expect(window.location.search).not.toContain("categ")
    fireEvent.change(section.getByRole("searchbox"), { target: { value: "" } })

    const numbers = within(screen.getByRole("region", { name: "Numbers" }))
    fireEvent.click(numbers.getByRole("link", { name: /November/ }))
    expect(window.location.search).toBe("?month=2026-11")
    expect(section.getByText("Category tree")).toBeInTheDocument()
    expect(section.queryByText("Loader")).not.toBeInTheDocument()
    press(section, "Events")
    expect(window.location.search).toBe("?month=2026-11&kind=events")
    expect(section.getByText("Nothing matches.")).toBeInTheDocument()
  })

  it("says a decision was replaced, with a way to the one that stands", async () => {
    const old = await add({ date: "2026-11-02", text: "Link to categories", kind: "decision" })
    await add({ date: "2026-12-02", text: "Link to products", kind: "decision", replaces: old.id })
    replaceState(null, "", "/contracts/e1?month=2026-11")
    const section = await show()
    press(section, "Replaced by 2 Dec: Link to products")
    expect(window.location.search).toBe("?month=2026-12")
    expect(section.getByRole("article", { name: "Wed 2 Dec" })).toHaveTextContent("Link to products")
  })

  it("a contract with nothing logged says so and offers Add to a Day", async () => {
    const section = await show()
    expect(section.getByText("Nothing is logged on this contract yet.")).toBeInTheDocument()
    expect(section.getAllByRole("button", { name: "Add to a Day" })).toHaveLength(2)
  })

  it("reads in Italian", async () => {
    await add({ date: "2026-12-02", text: "Caricatore", next: "Rivedere l’albero" })
    const section = await show("it")
    for (const name of ["Continua", "Lascia perdere", "Mostra i testi interi", "Modifica Caricatore"]) {
      expect(section.getByRole("button", { name })).toBeInTheDocument()
    }
    fireEvent.click(section.getByRole("button", { name: "Aggiungi a un giorno" }))
    const dialog = within(section.getByRole("group", { name: "Aggiungi a un giorno" }))
    press(dialog, "Salva")
    expect(await dialog.findByRole("alert")).toHaveTextContent("Aggiungi le ore, cosa è successo, o entrambi.")
  })
})

const clear = (within_: Pick<Section, "getByRole">) => type(within_, "Hours", "")
const date = (dialog: ReturnType<typeof form>, value: string) => fireEvent.change(dialog.getByLabelText("Date"), { target: { value } })
const timecard = (day: string, h: number, collaboratorId?: string) => db().setTimecard(user.id, { engagementId: contract.id, date: day, hours: h, collaboratorId })
const giulia = async (from: string, until: string | null = null) => {
  const person = await db().createCollaborator(user.id, { name: "Giulia Neri", type: "freelancer" })
  await db().createAssignment(user.id, { collaboratorId: person.id, engagementId: contract.id, dailyRate: 300, defaultDays: 4, from, until })
  return person
}

describe("Day by Day's form", () => {
  it("an edit whose hours fail keeps them in the field, and the second Save writes them once", async () => {
    await add({ date: "2026-12-16", text: "First" })
    const spy = vi.spyOn(db(), "setTimecard")
    spy.mockRejectedValueOnce(new Error("offline"))
    const section = await show()
    press(section, "Edit First")
    const dialog = form(section, "Edit Entry")
    type(dialog, "Hours", "6")
    type(dialog, TEXT, "First, corrected")
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent("What happened is saved. The hours were not: try again.")
    expect(dialog.getByRole("textbox", { name: "Hours" })).toHaveValue("6")
    await waitFor(() => expect(dialog.getByRole("alert").closest("ul")).toHaveFocus())
    press(dialog, "Save")
    await waitFor(() => expect(section.queryByRole("group", { name: "Edit Entry" })).not.toBeInTheDocument())
    expect(await hours()).toEqual([["2026-12-16", "you", 6]])
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it("writes a collaborator's hours on their own row, beside the owner's", async () => {
    const person = await giulia("2026-10")
    await timecard(TODAY, 4)
    await timecard(TODAY, 3, person.id)
    const section = await show()
    const dialog = openForm(section)
    await choose(dialog, "Who", "Giulia Neri")
    expect(dialog.getByText(/This day already has 3 h/)).toBeInTheDocument()
    type(dialog, "Hours", "2")
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual([[TODAY, "them", 2], [TODAY, "you", 4]])
  })

  // Hours are of whoever Who shows when they are typed or cleared: any change of date or person drops them.
  describe.each<[string, string[], "set" | "delete" | null]>([
    ["untouched", [], null],
    ["typed", ["5"], "set"],
    ["cleared", [""], "delete"],
    ["typed then cleared", ["5", ""], "delete"],
  ])("with the Hours field %s", (_, typed, op) => {
    // Giulia is on the contract until November: ON is another of her days, OFF is not.
    const [DAY, ON, OFF] = ["2026-11-27", "2026-11-20", "2026-12-08"]
    type Dialog = ReturnType<typeof form>
    const field = (d: Dialog) => typed.forEach((value) => type(d, "Hours", value))
    const to = (day: string) => (d: Dialog) => date(d, day)
    const who = (name: string) => (d: Dialog) => choose(d, "Who", name)

    it.each<[string, ((d: Dialog) => unknown)[], [string, "you" | "them"] | null]>([
      ["saved as is", [field], [DAY, "them"]],
      ["then another day she is on", [field, to(ON)], null],
      ["then a day she is off, so Who falls back", [field, to(OFF)], null],
      ["then another person", [field, who("You")], null],
      ["then another day and back", [field, to(ON), to(DAY)], null],
      ["then a day she is off and back", [field, to(OFF), to(DAY)], null],
      ["then another person and back", [field, who("You"), who("Giulia Neri")], null],
      ["after Who fell back", [to(OFF), field], [OFF, "you"]],
      ["after Who fell back, then back", [to(OFF), field, to(DAY)], null],
    ])("%s", async (_, steps, target) => {
      const person = await giulia("2026-10", "2026-11")
      for (const [day, h] of [[DAY, 8], [ON, 4], [OFF, 6]] as const) await timecard(day, h)
      for (const [day, h] of [[DAY, 3], [ON, 2]] as const) await timecard(day, h, person.id)
      const set = vi.spyOn(db(), "setTimecard")
      const del = vi.spyOn(db(), "deleteTimecard")
      const section = await show()
      const dialog = openForm(section)
      date(dialog, DAY)
      await choose(dialog, "Who", "Giulia Neri")
      for (const step of steps) await step(dialog)
      type(dialog, TEXT, "Note")
      press(dialog, "Save")
      await closed(section)

      const written = [
        ...set.mock.calls.map(([, t]) => ["set", t.date, t.collaboratorId ? "them" : "you", t.hours]),
        ...del.mock.calls.map(([, , day, collaborator]) => ["delete", day, collaborator ? "them" : "you"]),
      ]
      expect(written).toEqual(target && op ? [[op, ...target, ...(op === "set" ? [5] : [])]] : [])
    })
  })

  it("drops typed hours when the person is taken off the contract elsewhere", async () => {
    await giulia("2026-10")
    await timecard(TODAY, 8)
    const section = await show()
    const dialog = openForm(section)
    await choose(dialog, "Who", "Giulia Neri")
    type(dialog, "Hours", "3")
    const [assignment] = await db().getAssignments(user.id)
    await db().deleteAssignment(user.id, assignment.id)
    fireEvent(window, new Event("visibilitychange"))
    await waitFor(() => expect(dialog.getByRole("combobox", { name: "Who" })).toHaveTextContent("You"))
    expect(dialog.getByRole("textbox", { name: "Hours" })).toHaveValue("8")
    type(dialog, TEXT, "Note")
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual([[TODAY, "you", 8]])
  })

  it("offers who is on the contract that ISO week, as the Hours page does", async () => {
    await giulia("2026-12")
    const section = await show()
    const dialog = openForm(section)
    date(dialog, "2026-11-30")
    await choose(dialog, "Who", "Giulia Neri")
    expect(dialog.getByRole("combobox", { name: "Who" })).toHaveTextContent("Giulia Neri")
  })

  it.each<[string, (dialog: ReturnType<typeof form>) => void, unknown[], string]>([
    ["emptied alone", clear, [], ""],
    ["typed as 0", (d) => type(d, "Hours", "0"), [], ""],
    ["emptied with an entry", (d) => { clear(d); type(d, TEXT, "Off") }, [], "Off"],
  ])("hours %s are deleted, as on the Hours page", async (_, fill, left, text) => {
    await timecard(TODAY, 8)
    const section = await show()
    const dialog = openForm(section)
    fill(dialog)
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual(left)
    expect((await journal()).map((e) => e.text).join()).toBe(text)
    // The day is gone when nothing else is on it: the month's heading takes the focus.
    await waitFor(() =>
      expect(text ? document.getElementById(`day-${TODAY}`) : section.getByRole("heading", { level: 3, name: /December 2026/ })).toHaveFocus(),
    )
  })

  it("a blank left over from one day never deletes another day's hours", async () => {
    await timecard(TODAY, 8)
    await timecard("2026-12-18", 4)
    const section = await show()
    const dialog = openForm(section)
    clear(dialog)
    date(dialog, "2026-12-18")
    expect(dialog.getByRole("textbox", { name: "Hours" })).toHaveValue("4")
    type(dialog, TEXT, "Note")
    press(dialog, "Save")
    await closed(section)
    expect(await hours()).toEqual([["2026-12-18", "you", 4], [TODAY, "you", 8]])
  })

  it.each<[string, (dialog: ReturnType<typeof form>) => Promise<void> | void, string]>([
    ["a date before the start month", (d) => { date(d, "2026-09-30"); type(d, "Hours", "1") }, "The contract has not started on this day."],
    ["4 h on the client's other contract plus 5", (d) => type(d, "Hours", "5"), "That makes 9 h on this client in one day: more than 8."],
    ["a call dated tomorrow", async (d) => { await choose(d, "Type", "Call"); date(d, "2026-12-21"); type(d, TEXT, "Later") }, "A future call is a task with a due date"],
    ["a half-typed time", (d) => { Object.defineProperty(d.getByLabelText("Time"), "validity", { value: { badInput: true } }); type(d, TEXT, "x") }, "Time: invalid"],
    ["no date", (d) => { date(d, ""); type(d, TEXT, "x") }, "Date: invalid date"],
  ])("refuses %s and writes nothing", async (_, fill, message) => {
    const other = await db().createEngagement(user.id, { clientId, name: "Support", dailyRate: 400, vatApplicable: true, contractedDays: 10, defaultDaysPerMonth: 4, startMonth: "2026-10" })
    await db().setTimecard(user.id, { engagementId: other.id, date: TODAY, hours: 4 })
    const section = await show()
    const dialog = openForm(section)
    await fill(dialog)
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent(message)
    expect((await hours()).filter(([, , h]) => h !== 4)).toEqual([])
    expect(await journal()).toEqual([])
    expect(await db().getMeetings(user.id)).toEqual([])
  })

  it("saves hours past the month's plan, with the warning", async () => {
    contract = await db().createEngagement(user.id, { clientId, name: "Small", dailyRate: 500, vatApplicable: true, contractedDays: 20, defaultDaysPerMonth: 1, startMonth: "2026-10" })
    await timecard("2026-12-01", 8)
    const section = await show()
    const dialog = openForm(section)
    type(dialog, "Hours", "8")
    press(dialog, "Save")
    await closed(section)
    expect(await screen.findByText(/plan/i, { selector: "[role=status] *, li *" })).toBeInTheDocument()
    expect(await hours()).toHaveLength(2)
  })

  it("a call keeps no next step or link: Continue then Call is refused until they are cleared", async () => {
    await add({ date: "2026-11-18", text: "Tree", next: "Review" })
    const section = await show()
    press(section, "Continue")
    const dialog = form(section)
    type(dialog, "Next step, if any", "Send offer")
    await choose(dialog, "Type", "Call")
    type(dialog, TEXT, "Talked")
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent("A call keeps no next step or link: clear them or pick another type.")
    expect(await db().getMeetings(user.id)).toEqual([])
    type(dialog, "Next step, if any", "")
    await choose(dialog, "Continues", "Nothing")
    expect(dialog.queryByRole("combobox", { name: "Continues" })).not.toBeInTheDocument()
    press(dialog, "Save")
    await closed(section)
    expect((await db().getMeetings(user.id)).map((m) => m.text)).toEqual(["Talked"])
    expect((await journal()).map((e) => [e.text, e.next])).toEqual([["Tree", "Review"]])
  })

  it("takes no typing and no Cancel while it saves, then puts the focus back in the text", async () => {
    let release = () => {}
    const real = db().createJournalEntry.bind(db())
    vi.spyOn(db(), "createJournalEntry").mockImplementationOnce(async (...args) => {
      await new Promise<void>((done) => (release = done))
      return real(...args)
    })
    const section = await show()
    const dialog = openForm(section)
    type(dialog, TEXT, "Third")
    press(dialog, "Save and Add Another")
    await waitFor(() => expect(dialog.getByRole("textbox", { name: TEXT })).toBeDisabled())
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled()
    ;(document.activeElement as HTMLElement).blur()
    release()
    await waitFor(() => expect(dialog.getByRole("textbox", { name: TEXT })).toHaveFocus())
  })

  it("Cancel goes back to the entry it edited, or to the month", async () => {
    await add({ date: "2026-12-02", text: "First" })
    const section = await show()
    press(section, "Edit First")
    press(form(section, "Edit Entry"), "Cancel")
    await waitFor(() => expect(section.getByRole("heading", { level: 4, name: "First" }).closest("[id^=entry-]")).toHaveFocus())
    press(openForm(section), "Cancel")
    await waitFor(() => expect(section.getByRole("heading", { level: 3, name: /December 2026/ })).toHaveFocus())
  })

  it("Cancel after the month changed goes to the month, and nothing takes the focus later", async () => {
    await add({ date: "2026-12-02", text: "First" })
    await add({ date: "2026-11-02", text: "Older" })
    const section = await show()
    press(section, "Edit First")
    press(section, /^Nov/)
    await waitFor(() => expect(section.getByRole("heading", { level: 3, name: /November 2026/ })).toBeInTheDocument())
    press(form(section, "Edit Entry"), "Cancel")
    await waitFor(() => expect(section.getByRole("heading", { level: 3, name: /November 2026/ })).toHaveFocus())
    const search = section.getByRole("searchbox")
    search.focus()
    fireEvent.change(search, { target: { value: "f" } })
    await waitFor(() => expect(section.getByRole("heading", { level: 4, name: "First" })).toBeInTheDocument())
    expect(search).toHaveFocus()
  })

  it("deleting a day's only entry, or dropping a next step, leaves the focus on the month", async () => {
    await add({ date: "2026-12-02", text: "Only" })
    await add({ date: "2026-12-03", text: "Open one", next: "Do it" })
    const section = await show()
    press(section, "Edit Only")
    press(form(section, "Edit Entry"), "Delete Entry")
    press(within(await screen.findByRole("alertdialog")), "Delete Entry")
    const heading = () => section.getByRole("heading", { level: 3, name: /December 2026/ })
    await waitFor(() => expect(heading()).toHaveFocus())
    heading().blur()
    press(section, "Drop It")
    await waitFor(() => expect(heading()).toHaveFocus())
    press(await screen.findByRole("region", { name: /Notifications/ }).then((r) => within(r)), "Undo")
    await waitFor(async () => expect((await journal()).find((e) => e.text === "Open one")!.next).toBe("Do it"))
  })

  it("keeps the search after saving an entry found by it", async () => {
    await add({ date: "2026-11-18", text: "Category tree" })
    const section = await show()
    fireEvent.change(section.getByRole("searchbox"), { target: { value: "tree" } })
    press(section, "Edit Category tree")
    type(form(section, "Edit Entry"), TEXT, "Category tree, again")
    press(form(section, "Edit Entry"), "Save")
    await waitFor(() => expect(section.queryByRole("group", { name: "Edit Entry" })).not.toBeInTheDocument())
    expect(section.getByRole("searchbox")).toHaveValue("tree")
    await waitFor(() => expect(section.getByRole("heading", { level: 4, name: "Category tree, again" }).closest("[id^=entry-]")).toHaveFocus())
    // Edited out of the results, the month is shown instead.
    press(section, "Edit Category tree, again")
    type(form(section, "Edit Entry"), TEXT, "Shelves")
    press(form(section, "Edit Entry"), "Save")
    await waitFor(() => expect(section.getByRole("searchbox")).toHaveValue(""))
    expect(window.location.search).toBe("?month=2026-11")
  })

  it("asks before a link leaves the page with something typed, and a reload too", async () => {
    const section = await show()
    const link = screen.getByRole("link", { name: "Edit Plan" })
    const followed = vi.fn((e: Event) => e.preventDefault())
    link.addEventListener("click", followed)
    const unload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }))
    const dialog = openForm(section)
    expect(unload()).toBe(false)
    type(dialog, TEXT, "Half written")
    expect(unload()).toBe(true)
    fireEvent.click(link)
    let ask = within(await screen.findByRole("alertdialog", { name: "Discard Changes" }))
    expect(followed).not.toHaveBeenCalled()
    press(ask, "Keep Editing")
    expect(dialog.getByRole("textbox", { name: TEXT })).toHaveValue("Half written")
    fireEvent.click(link)
    ask = within(await screen.findByRole("alertdialog", { name: "Discard Changes" }))
    press(ask, "Discard Changes")
    expect(followed).toHaveBeenCalledTimes(1)
  })
})

/** A contract of its own, with what was worked (date, days) and planned (month, days) on it. */
async function other(terms: Partial<CreateEngagementInput> & { isActive?: boolean }, worked: [string, number][] = [], plan: [string, number][] = []) {
  contract = await db().createEngagement(user.id, {
    clientId, name: "Short Of Plan", dailyRate: 500, vatApplicable: true, contractedDays: 20, defaultDaysPerMonth: 5, startMonth: "2026-09", ...terms,
  })
  // A contract is opened active: closing it is an update.
  if (terms.isActive === false) await db().updateEngagement(user.id, contract.id, { isActive: false })
  for (const [day, days] of worked) await timecard(day, days * 8)
  for (const [yearMonth, days] of plan) await db().createAllocation(user.id, { engagementId: contract.id, yearMonth, days })
}
const SHORT: Parameters<typeof other> = [{ endMonth: "2026-12" }, [["2026-09-01", 2], ["2026-10-01", 2], ["2026-11-02", 2], ["2026-12-01", 1]]]

describe("what is left, in one line", () => {
  // Days with no month and days over plan are Hours' and Projections' own (contractRemaining).
  it.each([
    ["ended months worked under plan", SHORT, "13 days left, 9 days to plan", "of 20"],
    [
      // Open-ended, Hours fills its default months: nothing to plan there, yet the months here hold 24 of the 38.
      "months from now hold less than what is left",
      [{ contractedDays: 40 }, [["2026-10-01", 1], ["2026-12-01", 1]]],
      "38 days left · runs out Apr 2027", "of 40 · runs out Apr 2027",
    ],
    [
      "more planned than left",
      [{ startMonth: "2026-12" }, [["2026-11-02", 5]], [["2026-12", 8], ["2027-01", 8], ["2027-02", 8]]],
      "15 days left, 9 days over plan · runs out Feb 2027", "of 20 · runs out Feb 2027",
    ],
    ["behind its plan, run-out month past", [{ startMonth: "2026-08", endMonth: "2027-03" }, [["2026-12-10", 1]]], "19 days left · ran out Nov 2026", "of 20 · ran out Nov 2026"],
    [
      "closed, run-out month past",
      [{ contractedDays: 10, startMonth: "2026-06", endMonth: "2026-10", isActive: false }, [["2026-09-01", 1], ["2026-10-01", 1]]],
      "8 days left · ran out Jul 2026", "of 10 · ran out Jul 2026",
    ],
    ["all worked, run-out month still to come", [{ contractedDays: 2, startMonth: "2027-01" }, [["2026-12-01", 1], ["2026-12-02", 1]]], "0 days left", "of 2"],
    ["closed, run-out month still to come", [{ startMonth: "2026-12", endMonth: "2027-03", isActive: false }], "20 days left", "of 20"],
  ] as [string, Parameters<typeof other>, string, string][])("%s", async (_, args, line, card) => {
    await other(...args)
    await show()
    expect(document.querySelector("#day .text-sm.flex span.text-muted-foreground")!.textContent).toBe(line)
    const figures = screen.getByRole("region", { name: "Contract figures" })
    expect(within(figures).getByText("Days left").parentElement!.querySelector("[data-slot=stat-value] + *")!.textContent).toBe(card)
  })

  it("in Italian too", async () => {
    await other(...SHORT)
    const section = await show("it")
    expect(section.getByText("Restano 13 giorni, 9 giorni da pianificare", { exact: true })).toBeInTheDocument()
  })
})

describe("Day by Day's walk fixes", () => {
  it("shows a picked-up step and what a decision replaces", async () => {
    const step = await add({ date: "2026-12-01", text: "Retry loop", next: "Alert after three" })
    await add({ date: "2026-12-03", text: "Alert is live", follows: step.id })
    const old = await add({ date: "2026-12-04", text: "Retry three times", kind: "decision" })
    await add({ date: "2026-12-05", text: "Retry five times", kind: "decision", replaces: old.id })
    const section = await show()
    expect(section.getByRole("article", { name: "Tue 1 Dec" })).toHaveTextContent("Next: Alert after three Picked up")
    expect(section.getByRole("article", { name: "Sat 5 Dec" })).toHaveTextContent("Replaces 4 Dec: Retry three times")
  })

  it.each([
    ["with something typed, asks to finish first", true],
    ["on an untouched form, closes it", false],
  ])("Drop It on the entry open in Edit, %s", async (_, typed) => {
    await add({ date: "2026-12-02", text: "Third piece", next: "Finish the third" })
    const section = await show()
    press(section, "Edit Third piece")
    if (typed) type(form(section, "Edit Entry"), TEXT, "Third piece started")
    press(section, "Drop It")
    if (typed) {
      expect(section.getByRole("alert")).toHaveTextContent("Save or cancel what you typed first.")
      expect((await journal())[0].next).toBe("Finish the third")
    } else {
      await waitFor(async () => expect((await journal())[0].next).toBeNull())
      expect(section.queryByRole("group", { name: "Edit Entry" })).not.toBeInTheDocument()
    }
  })

  it("says the year a step was left in when it is not this one", async () => {
    await add({ date: "2025-11-01", text: "Old", next: "a" })
    const section = await show()
    expect(section.getByText("Left as the next step on 1 Nov 2025. No entry has picked it up.")).toBeInTheDocument()
  })

  it.each([
    ["an entry", async () => {}, () => openForm],
    ["an entry being edited", () => add({ date: "2026-12-02", text: "Short" }), () => (s: Section) => (press(s, "Edit Short"), form(s, "Edit Entry"))],
  ])("refuses a text over the limit of %s, and keeps it", async (_, seed, open) => {
    await seed()
    const section = await show()
    const dialog = open()(section)
    const box = dialog.getByRole("textbox", { name: TEXT })
    expect(box).not.toHaveAttribute("maxlength")
    const long = `${"a".repeat(20_000)} THE END`
    fireEvent.change(box, { target: { value: long } })
    press(dialog, "Save")
    expect(await dialog.findByRole("alert")).toHaveTextContent("What happened: at most 20,000 characters")
    expect(box).toHaveValue(long)
  })

  it("refuses a call's text over the limit in its dialog, and keeps it", async () => {
    await db().createMeeting(user.id, { clientId, engagementId: contract.id, date: "2026-12-10", time: null, health: "green", text: "Status" })
    const section = await show()
    press(section, "Edit Status")
    const dialog = within(await screen.findByRole("dialog"))
    const box = dialog.getByDisplayValue("Status")
    expect(box).not.toHaveAttribute("maxlength")
    const long = "a".repeat(20_001)
    fireEvent.change(box, { target: { value: long } })
    fireEvent.click(dialog.getByRole("button", { name: /^Save/ }))
    expect(await dialog.findByRole("alert")).toHaveTextContent(/20000|20,000/)
    expect(box).toHaveValue(long)
    expect((await db().getMeetings(user.id))[0].text).toBe("Status")
  })

  it.each([
    ["en", "day", "December 2026 · 0.5 days worked, 4 h · 1 entry"],
    ["en", "hour", "December 2026 · 4 hours worked · 1 entry"],
    ["it", "day", "dicembre 2026 · 0,5 giorni di lavoro, 4 h · 1 voce"],
    ["it", "hour", "dicembre 2026 · 4 ore di lavoro · 1 voce"],
  ] as const)("heads a month in %s, contract in %ss", async (language, unit, heading) => {
    await other({ unit, startMonth: "2026-12" })
    await add({ date: TODAY, text: "Work" })
    await timecard(TODAY, 4)
    const section = await show(language)
    expect(section.getByRole("heading", { level: 3 }).textContent!.toLowerCase()).toBe(heading.toLowerCase())
  })

  it.each([
    ["en", "2 entries on the solution Knowledge graph, filed with no contract."],
    ["it", "2 voci sulla soluzione Knowledge graph, senza contratto."],
  ] as const)("says in %s what sits on its solution with no contract, with a link to it", async (language, line) => {
    const solution = await db().createSolution(user.id, { clientId, engagementId: contract.id, name: "Knowledge graph" })
    for (const date of ["2026-12-01", "2026-12-02"]) await add({ date, text: "Old session", solutionId: solution.id, engagementId: null })
    const section = await show(language)
    const link = section.getByRole("link", { name: "Knowledge graph" })
    expect(link).toHaveAttribute("href", `/solutions/${solution.id}`)
    expect(link.closest("p")).toHaveTextContent(line)
  })
})

describe("Day by Day's page", () => {
  it("marks the open month in Numbers and takes a clicked one to its days", async () => {
    await db().updateEngagement(user.id, contract.id, { startMonth: "2026-07" })
    await add({ date: "2026-09-18", text: "Early" })
    await add({ date: "2026-12-02", text: "Now" })
    const section = await show()
    const numbers = within(screen.getByRole("region", { name: "Numbers" }))
    expect(numbers.getByRole("link", { name: /December/ })).toHaveAttribute("aria-current", "true")
    expect(numbers.getByRole("link", { name: /December/ }).closest("tr")).toHaveClass("bg-area-soft")
    fireEvent.click(numbers.getByRole("link", { name: /November/ }))
    await waitFor(() => expect(section.getByRole("heading", { level: 3, name: /November 2026/ })).toHaveFocus())
    expect(numbers.getByRole("link", { name: /November/ })).toHaveAttribute("aria-current", "true")
    expect(numbers.getByRole("link", { name: /December/ })).not.toHaveAttribute("aria-current")
    // A month of another quarter, picked in the bar, opens that quarter.
    fireEvent.click(section.getByRole("button", { name: /^September 2026:/ }))
    expect(await numbers.findByRole("link", { name: /September/ })).toHaveAttribute("aria-current", "true")
  })

  it("scrolls the month bar to the open month", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { left: (this as HTMLElement).dataset.month === "2026-12" ? 500 : 0, width: (this as HTMLElement).dataset.month ? 56 : 271 } as DOMRect
    })
    const section = await show()
    expect(section.getByRole("group", { name: "Months of the contract" }).scrollLeft).toBe(392.5)
  })

  it("counts the hour notes a search finds", async () => {
    await db().setTimecard(user.id, { engagementId: contract.id, date: TODAY, hours: 4, notes: "Stores loader" })
    const section = await show()
    fireEvent.change(section.getByRole("searchbox"), { target: { value: "stores" } })
    expect(section.getByRole("heading", { name: "“stores” in every month · 1" })).toBeInTheDocument()
  })

  it("says what is left is all in the plan", async () => {
    contract = await db().createEngagement(user.id, { clientId, name: "Planned", dailyRate: 500, vatApplicable: true, contractedDays: 20, defaultDaysPerMonth: 8, startMonth: "2026-12" })
    const section = await show()
    expect(section.getByText("20 days left, all in the plan · runs out Feb 2027")).toBeInTheDocument()
  })

  it("writes a half day with the language's comma", async () => {
    await timecard(TODAY, 4)
    const section = await show("it")
    expect(section.getByText(/^Lavoro: 0,5 su 80 giorni/)).toBeInTheDocument()
    expect(section.getByRole("button", { name: /^dicembre 2026:/i })).toHaveTextContent("0,5 su 8")
  })

  it("shows every field of an entry, and only this contract's threads", async () => {
    const before = await add({ date: "2026-12-01", text: "Kickoff" })
    const other = await db().createEngagement(user.id, { clientId, name: "Support", dailyRate: 400, vatApplicable: true, contractedDays: 10, defaultDaysPerMonth: 4, startMonth: "2026-10" })
    await db().createJournalEntry(user.id, { clientId, engagementId: other.id, date: "2026-11-01", text: "Elsewhere", next: "Not here" })
    await add({
      date: "2026-12-02", time: "10:30", text: "Retries\nThree of them.", decisions: ["Alert after three"],
      next: "Write the alert", follows: before.id, links: ["https://example.com/pr/7", "PR #7"], source: "chat",
    })
    const section = await show()
    const article = section.getByRole("article", { name: "Wed 2 Dec" })
    expect(article.textContent).toBe(
      "Wed 2 Dec AddWorkRetries10:30Open, 18 daysEditThree of them.Decided: Alert after threeNext: Write the alertContinues 1 Dec: Kickoffhttps://example.com/pr/7PR #7Filed from chat",
    )
    expect(within(article).getByRole("link", { name: "https://example.com/pr/7" })).toHaveClass("pointer-coarse:min-h-11")
    expect(section.queryByText("Not here")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "1 thread open for 18 days" })).toBeInTheDocument()
  })

  it("adds from the header and from a day, on that day", async () => {
    await add({ date: "2026-12-02", text: "First" })
    const section = await show()
    const header = screen.getAllByRole("button", { name: "Add to a Day" }).find((b) => !b.closest("section"))!
    fireEvent.click(header)
    expect(form(section).getByLabelText("Date")).toHaveValue(TODAY)
    press(section, "Add to 2 Dec")
    expect(form(section).getByLabelText("Date")).toHaveValue("2026-12-02")
  })

  it("saves a time and a next step, and goes to the saved day's month", async () => {
    const section = await show()
    const dialog = openForm(section)
    date(dialog, "2026-11-05")
    fireEvent.change(dialog.getByLabelText("Time"), { target: { value: "09:15" } })
    type(dialog, TEXT, "Call list")
    type(dialog, "Next step, if any", "Ring them")
    press(dialog, "Save")
    await closed(section)
    expect((await journal())[0]).toMatchObject({ date: "2026-11-05", time: "09:15", next: "Ring them" })
    expect(window.location.search).toBe("?month=2026-11")
    await waitFor(() => expect(section.getByRole("article", { name: "Thu 5 Nov" })).toHaveFocus())
  })

  it("opens on the last month with something in it", async () => {
    await add({ date: "2026-11-05", text: "Call list" })
    const section = await show()
    expect(section.getByRole("heading", { level: 3, name: /^November 2026/ })).toBeInTheDocument()
  })

  it("signals the open threads and the last call above the page", async () => {
    await add({ date: "2026-11-14", text: "One", next: "a" })
    await add({ date: "2026-12-19", text: "Two", next: "b" })
    await db().createMeeting(user.id, { clientId, engagementId: contract.id, date: "2026-12-10", time: null, health: "green", text: "Status" })
    await show()
    expect(await screen.findByRole("link", { name: "2 threads open, the oldest for 36 days" })).toHaveAttribute("href", "#day")
    expect(screen.getByRole("link", { name: /Green.*10 Dec/ })).toHaveAttribute("href", "#day")
  })
})
