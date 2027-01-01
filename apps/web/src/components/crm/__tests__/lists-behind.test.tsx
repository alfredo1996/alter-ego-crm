/**
 * Lists are stored whole (#266): the record changes in the backend BEHIND an open window, as chat does,
 * and nothing chat added may be lost. Each page over the real mock backend, on a fixed clock (7 Oct 2026).
 */
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CompanyExpensesShell } from "@/components/company-expenses/company-expenses-shell"
import { ClientPage } from "@/components/crm/client-page"
import { CollaboratorsShell } from "@/components/crm/collaborators-shell"
import { SolutionPage } from "@/components/crm/solution-page"
import { getBackend } from "@/lib/backend"
import { __resetMockState } from "@/lib/backend/mock"

import type { CreateCompanyExpenseInput, SolutionStep } from "@/types"

const toasts = vi.hoisted(() => [] as { title?: string; description?: string }[])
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

const U = "u1"
const db = () => getBackend().db
let clientId = ""
/** What the app-wide error toast would say of a refused write. */
const refused: string[] = []

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 9, 7, 12))
  __resetMockState()
  toasts.length = 0
  refused.length = 0
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  clientId = (await db().createClient(U, { name: "Lumon" })).id
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const page = (node: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
        mutationCache: new MutationCache({ onError: (e) => void refused.push(e.message) }),
      })}
    >
      {node}
    </QueryClientProvider>,
  )
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } })
const click = (scope: HTMLElement, name: string | RegExp) => fireEvent.click(within(scope).getByRole("button", { name }))
const openMenu = async (name: RegExp, item: RegExp) => {
  const button = (await screen.findAllByRole("button", { name }))[0]
  button.focus()
  fireEvent.keyDown(button, { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: item }))
}
const dialogNamed = (name: string) => screen.findByRole("dialog", { name })
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())

describe("Edit Recurring Cost while chat writes the same cost", () => {
  let id = ""
  const price = (from: string, amount: number) => ({ from, amount })
  const DEC = price("2026-12", 110)
  const APRIL = price("2027-04", 150)
  const cost = async (more: Partial<CreateCompanyExpenseInput> = {}) => {
    id = (await db().createCompanyExpense(U, { description: "Hosting", category: "software", amount: 100, date: new Date(2026, 0, 1), isRecurring: true, recurrenceMonths: 1, priceChanges: [DEC], ...more })).id
    page(<CompanyExpensesShell />)
    await openMenu(/^More for Hosting/, /Edit Recurring Cost/)
    return dialogNamed("Edit Recurring Cost")
  }
  const chat = (priceChanges: { from: string; amount: number }[]) => db().updateCompanyExpense(U, id, { priceChanges })
  const stored = async () => (await db().getCompanyExpenses(U)).find((x) => x.id === id)!
  const addPrice = (dialog: HTMLElement) => {
    click(dialog, "Add Change")
    type(within(dialog).getByLabelText("Change From"), "2027-01")
    type(within(dialog).getByLabelText("New Amount Each Time"), "120")
    click(dialog, "Save Change")
  }

  it("keeps the price chat added beside the one added on the page", async () => {
    const dialog = await cost()
    await chat([DEC, APRIL])
    addPrice(dialog)
    click(dialog, "Save Changes")
    await closed()
    expect((await stored()).priceChanges).toEqual([DEC, price("2027-01", 120), APRIL])
  })

  it("removes the price removed on the page and keeps the one chat added", async () => {
    const dialog = await cost()
    await chat([DEC, APRIL])
    click(dialog, "Remove the change from Dec 2026")
    click(dialog, "Save Changes")
    await closed()
    expect((await stored()).priceChanges).toEqual([APRIL])
  })

  it.each([
    ["an end typed before chat's price", "Ends After (optional)", "2027-02", "A price change falls after this end: remove it first."],
    ["a start moved past chat's price", "Starts On", "2027-06-01", "A price change starts before this date: remove it first."],
  ])("refuses %s and writes nothing", async (_, label, value, message) => {
    const dialog = await cost({ priceChanges: [] })
    await chat([APRIL])
    const write = vi.spyOn(db(), "updateCompanyExpense")
    type(within(dialog).getByLabelText(label), value)
    click(dialog, "Save Changes")
    await waitFor(() => expect(refused).toEqual([message]))
    expect(write).not.toHaveBeenCalled()
    expect(dialog).toBeInTheDocument()
  })

  it("writes once, and what it wrote before, when nothing changed meanwhile", async () => {
    const dialog = await cost()
    const write = vi.spyOn(db(), "updateCompanyExpense")
    addPrice(dialog)
    click(dialog, "Save Changes")
    await closed()
    expect(write.mock.calls.map((c) => c[2])).toEqual([{ priceChanges: [DEC, price("2027-01", 120)] }])
  })

  it("writes nothing when the window is closed while it reads", async () => {
    const dialog = await cost()
    const write = vi.spyOn(db(), "updateCompanyExpense")
    const real = db().getCompanyExpenses.bind(db())
    let release = () => {}
    vi.spyOn(db(), "getCompanyExpenses").mockImplementationOnce(async (u) => {
      await new Promise<void>((resolve) => (release = resolve))
      return real(u)
    })
    addPrice(dialog)
    click(dialog, "Save Changes")
    await waitFor(() => expect(db().getCompanyExpenses).toHaveBeenCalled())
    click(dialog, "Cancel")
    await closed()
    release()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(write).not.toHaveBeenCalled()
  })
})

describe("Edit Collaborator while chat writes the same fee", () => {
  const FEE = { amount: 2400, from: "2026-01", until: null, changes: [{ from: "2026-12", amount: 2500 }] }
  const APRIL = { from: "2027-04", amount: 3000 }
  let id = ""
  const edit = async () => {
    id = (await db().createCollaborator(U, { name: "Studio Verdi", type: "company", fee: FEE })).id
    page(<CollaboratorsShell />)
    await openMenu(/^More actions for Studio Verdi/, /Edit Collaborator/)
    return dialogNamed("Edit Collaborator")
  }
  const chat = (fee: typeof FEE | null) => db().updateCollaborator(U, id, { fee })
  const stored = async () => (await db().getCollaborators(U))[0].fee

  it("keeps chat's fee change beside the one added on the page", async () => {
    const dialog = await edit()
    await chat({ ...FEE, changes: [...FEE.changes, APRIL] })
    click(dialog, "Add Change")
    type(within(dialog).getByLabelText("Change From"), "2027-01")
    type(within(dialog).getByLabelText("New Amount a Month"), "2600")
    click(dialog, "Save Change")
    click(dialog, "Save")
    await closed()
    expect(await stored()).toEqual({ ...FEE, changes: [...FEE.changes, { from: "2027-01", amount: 2600 }, APRIL] })
  })

  it("keeps chat's change and amount when only Until is typed", async () => {
    const dialog = await edit()
    await chat({ ...FEE, amount: 2450, changes: [...FEE.changes, APRIL] })
    type(within(dialog).getByLabelText("Until"), "2027-12")
    click(dialog, "Save")
    await closed()
    expect(await stored()).toEqual({ amount: 2450, from: "2026-01", until: "2027-12", changes: [...FEE.changes, APRIL] })
  })

  it("removes the change removed on the page and keeps chat's", async () => {
    const dialog = await edit()
    await chat({ ...FEE, changes: [...FEE.changes, APRIL] })
    click(dialog, "Remove the change from Dec 2026")
    click(dialog, "Save")
    await closed()
    expect(await stored()).toEqual({ ...FEE, changes: [APRIL] })
  })

  it.each([
    ["an end before chat's change", () => ({ ...FEE, changes: [APRIL] }), "Until", "2027-02", "A change falls after the end"],
    ["a part of a fee chat removed", () => null, "Until", "2027-12", "The fixed fee was removed while this window was open, so nothing was saved. Close this window and open it again."],
  ])("refuses %s and writes nothing", async (_, fee, label, value, message) => {
    const dialog = await edit()
    await chat(fee())
    const write = vi.spyOn(db(), "updateCollaborator")
    type(within(dialog).getByLabelText(label), value)
    click(dialog, "Save")
    await waitFor(() => expect(refused).toEqual([message]))
    expect(write).not.toHaveBeenCalled()
  })

  it("switches the fee off whatever chat added to it", async () => {
    const dialog = await edit()
    await chat({ ...FEE, changes: [...FEE.changes, APRIL] })
    fireEvent.click(within(dialog).getByRole("switch", { name: "A fee every month" }))
    click(dialog, "Save")
    await closed()
    expect(await stored()).toBeNull()
  })

  it("writes once, the fee as the window has it, when nothing changed meanwhile", async () => {
    const dialog = await edit()
    const write = vi.spyOn(db(), "updateCollaborator")
    type(within(dialog).getByLabelText("A month"), "2700")
    click(dialog, "Save")
    await closed()
    expect(write.mock.calls.map((c) => c[2])).toEqual([{ fee: { ...FEE, amount: 2700 } }])
  })
})

const step = (title: string, more: Partial<SolutionStep> = {}): SolutionStep => ({
  title, state: "later", fromMonth: "2026-11", toMonth: null, paidBy: null, goal: null, outcome: null, doneOn: null, ...more,
})
const entity = (name: string, notes: string | null = null) => ({ name, source: null, notes })

let solutionId = ""
const solution = async () => {
  solutionId = (await db().createSolution(U, { clientId, name: "Graph", stack: ["neo4j"], steps: [step("One"), step("Two")], entities: [entity("Product")], relations: [] })).id
  page(<SolutionPage id={solutionId} />)
  await screen.findByRole("button", { name: "Add Step" })
}
const chatSolution = (input: Parameters<ReturnType<typeof db>["updateSolution"]>[2]) => db().updateSolution(U, solutionId, input)
const storedSolution = async () => (await db().getSolutions(U))[0]
const road = async () => (await storedSolution()).steps.map((s) => [s.title, s.goal])
const CHANGED = "The roadmap changed while this window was open, so nothing was saved."

describe("a solution's road while chat writes it", () => {
  const openStep = async (title: string) => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`${title}`) }))
    return dialogNamed("Edit Step")
  }
  const title = (dialog: HTMLElement) => within(dialog).getByRole("textbox", { name: "Title" }) as HTMLInputElement
  const goal = (dialog: HTMLElement) => within(dialog).getByRole("textbox", { name: "Goal" }) as HTMLTextAreaElement

  it("asks again before adding a step, then adds it after chat's", async () => {
    await solution()
    fireEvent.click(screen.getByRole("button", { name: "Add Step" }))
    const dialog = await dialogNamed("Add Step")
    await chatSolution({ steps: [step("One", { goal: "By chat" }), step("Two"), step("Chat step")] })
    const write = vi.spyOn(db(), "updateSolution")
    type(title(dialog), "Page step")
    click(dialog, "Save Step")
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${CHANGED} Check it, then save again.`)
    expect(write).not.toHaveBeenCalled()
    expect(title(dialog).value).toBe("Page step")
    click(dialog, "Save Step")
    await closed()
    expect(await road()).toEqual([["One", "By chat"], ["Two", null], ["Chat step", null], ["Page step", null]])
  })

  it("drops the message at the next keystroke", async () => {
    await solution()
    fireEvent.click(screen.getByRole("button", { name: "Add Step" }))
    const dialog = await dialogNamed("Add Step")
    await chatSolution({ steps: [step("One")] })
    type(title(dialog), "Page step")
    click(dialog, "Save Step")
    await within(dialog).findByRole("alert")
    type(title(dialog), "Page step 2")
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument()
  })

  it("follows the step it opened on, and keeps what chat wrote in a field left alone", async () => {
    await solution()
    const dialog = await openStep("Two")
    await chatSolution({ steps: [step("Chat step"), step("One"), step("Two", { goal: "By chat" })] })
    type(title(dialog), "Two, renamed")
    click(dialog, "Save Step")
    await within(dialog).findByRole("alert")
    expect(goal(dialog).value).toBe("By chat")
    click(dialog, "Save Step")
    await closed()
    expect(await road()).toEqual([["Chat step", null], ["One", null], ["Two, renamed", "By chat"]])
  })

  it("says a step renamed and changed meanwhile is gone, and writes nothing", async () => {
    await solution()
    const dialog = await openStep("Two")
    await chatSolution({ steps: [step("One"), step("Other", { goal: "x" })] })
    const write = vi.spyOn(db(), "updateSolution")
    type(goal(dialog), "By page")
    click(dialog, "Save Step")
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent("This step was removed or renamed in the meantime"))
    click(dialog, "Save Step")
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(write).not.toHaveBeenCalled()
    expect(goal(dialog).value).toBe("By page")
  })

  it("does not ask when chat wrote something else of the solution", async () => {
    await solution()
    const dialog = await openStep("Two")
    await chatSolution({ stack: ["neo4j", "kafka"], sections: { purpose: "By chat" } })
    const write = vi.spyOn(db(), "updateSolution")
    type(goal(dialog), "By page")
    click(dialog, "Save Step")
    await closed()
    expect(write).toHaveBeenCalledTimes(1)
    expect((await storedSolution()).stack).toEqual(["neo4j", "kafka"])
  })

  it("moves nothing on a road chat changed, and says so in a toast", async () => {
    await solution()
    const dialog = await openStep("Two")
    await chatSolution({ steps: [step("One"), step("Two"), step("Chat step")] })
    const write = vi.spyOn(db(), "updateSolution")
    click(dialog, "Move Earlier")
    await waitFor(() => expect(toasts.map((t) => t.title)).toEqual(["The roadmap changed in the meantime, so nothing was moved."]))
    expect(write).not.toHaveBeenCalled()
    click(dialog, "Move Earlier")
    await waitFor(async () => expect((await road()).map(([t]) => t)).toEqual(["Two", "One", "Chat step"]))
  })

  it("deletes the step picked, not the one now at its place, after asking again", async () => {
    await solution()
    click(await openStep("Two"), "Delete Step")
    const confirm = await screen.findByRole("alertdialog")
    await chatSolution({ steps: [step("One"), step("Chat step"), step("Two")] })
    const write = vi.spyOn(db(), "updateSolution")
    click(confirm, "Delete Step")
    await waitFor(() => expect(within(confirm).getByRole("alert")).toHaveTextContent(`${CHANGED} Check it, then confirm again.`))
    expect(write).not.toHaveBeenCalled()
    expect(confirm).toHaveTextContent('"Two" is removed')
    click(confirm, "Delete Step")
    await closed()
    expect((await road()).map(([t]) => t)).toEqual(["One", "Chat step"])
  })

  it("has nothing to delete once the step is gone", async () => {
    await solution()
    click(await openStep("Two"), "Delete Step")
    const confirm = await screen.findByRole("alertdialog")
    await chatSolution({ steps: [step("One"), step("Other", { goal: "x" })] })
    const write = vi.spyOn(db(), "updateSolution")
    click(confirm, "Delete Step")
    await waitFor(() => expect(within(confirm).getByRole("alert")).toHaveTextContent("This step was removed or renamed in the meantime"))
    expect(within(confirm).queryByRole("button", { name: "Delete Step" })).not.toBeInTheDocument()
    expect(write).not.toHaveBeenCalled()
  })
})

describe("the data model while chat writes it", () => {
  const BRAND = { entities: [entity("Product"), entity("Brand")], relations: [{ from: "Product", to: "Brand", type: "OF" }] }
  const ASK = "The data model changed while this page was open, so nothing was saved. Your edits are on top of what is stored: check them, then save again."
  const model = async () => {
    const s = await storedSolution()
    return [s.entities.map((e) => [e.name, e.notes]), s.relations.map((r) => `${r.from} ${r.type} ${r.to}`)]
  }
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save Data Model" }))

  it("lays the edit over what chat added, asks, and then writes both", async () => {
    await solution()
    type(screen.getByRole("textbox", { name: "Entity 1 notes" }), "One per SKU")
    await chatSolution(BRAND)
    const write = vi.spyOn(db(), "updateSolution")
    save()
    expect(await screen.findByRole("alert")).toHaveTextContent(ASK)
    expect(write).not.toHaveBeenCalled()
    expect((screen.getByRole("textbox", { name: "Entity 2 name" }) as HTMLInputElement).value).toBe("Brand")
    save()
    await waitFor(async () => expect(await model()).toEqual([[["Product", "One per SKU"], ["Brand", null]], ["Product OF Brand"]]))
    expect(write).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("removes what was removed on the page while chat added", async () => {
    await solution()
    fireEvent.click(screen.getByRole("button", { name: "Remove entity 1" }))
    await chatSolution({ entities: [entity("Product"), entity("Brand")] })
    save()
    await screen.findByRole("alert")
    save()
    await waitFor(async () => expect(await model()).toEqual([[["Brand", null]], []]))
  })
})

describe("Edit Solution's stack while chat writes it", () => {
  const edit = async () => {
    await solution()
    fireEvent.click((await screen.findAllByRole("button", { name: "Edit Details" }))[0])
    return dialogNamed("Edit Solution")
  }
  const add = (dialog: HTMLElement, tag: string) => type(dialog.querySelector("#solution-stack")!, tag)

  it("keeps chat's tag beside the one added on the page", async () => {
    const dialog = await edit()
    await chatSolution({ stack: ["neo4j", "kafka"] })
    add(dialog, "Python")
    click(dialog, "Save Changes")
    await closed()
    expect((await storedSolution()).stack).toEqual(["neo4j", "kafka", "python"])
  })

  it("removes the tag removed on the page and keeps chat's", async () => {
    const dialog = await edit()
    await chatSolution({ stack: ["neo4j", "kafka"] })
    click(dialog, "Remove neo4j")
    click(dialog, "Save Changes")
    await closed()
    expect((await storedSolution()).stack).toEqual(["kafka"])
  })

  it("refuses more technologies than the cap, and drops none", async () => {
    const dialog = await edit()
    const many = Array.from({ length: 30 }, (_, i) => `t${i}`)
    await chatSolution({ stack: many })
    const write = vi.spyOn(db(), "updateSolution")
    add(dialog, "Python")
    click(dialog, "Save Changes")
    await waitFor(() => expect(refused).toEqual(["With what was added in the meantime this is 31 technologies, and the most is 30. Remove some and save again."]))
    expect(write).not.toHaveBeenCalled()
  })
})

describe("a task's labels while chat writes them", () => {
  let id = ""
  const open = async () => {
    id = (await db().createTask(U, { clientId, title: "Call Mark", labels: ["sales"] })).id
    page(<ClientPage clientId={clientId} />)
    fireEvent.click((await screen.findAllByRole("button", { name: /Call Mark/ }))[0])
    return screen.findByRole("dialog")
  }
  const chat = (labels: string[]) => db().updateTask(U, id, { labels })
  const stored = async () => (await db().getTasks(U)).find((x) => x.id === id)!.labels
  const add = (dialog: HTMLElement, label: string) => type(dialog.querySelector("#task-detail-label")!, label)

  it("keeps chat's label beside the one added on the page", async () => {
    const dialog = await open()
    await chat(["sales", "by chat"])
    add(dialog, "urgent")
    click(dialog, "Save")
    await closed()
    expect(await stored()).toEqual(["sales", "by chat", "urgent"])
  })

  it("removes the label removed on the page and keeps chat's", async () => {
    const dialog = await open()
    await chat(["sales", "by chat"])
    click(dialog, "Remove Label sales")
    click(dialog, "Save")
    await closed()
    expect(await stored()).toEqual(["by chat"])
  })

  it("refuses more labels than the cap, and drops none", async () => {
    const dialog = await open()
    await chat(["sales", ...Array.from({ length: 9 }, (_, i) => `l${i}`)])
    const write = vi.spyOn(db(), "updateTask")
    add(dialog, "urgent")
    click(dialog, "Save")
    await waitFor(() => expect(refused).toEqual(["With what was added in the meantime this is 11 labels, and the most is 10. Remove some and save again."]))
    expect(write).not.toHaveBeenCalled()
  })
})
