import { getCurrentMonthRange, isoDate } from "@alter-ego/kernel/dates"
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { showIn } from "../../../__tests__/helpers/language"
import { clearMockFinance, mockFinance } from "../../../adapter-mock"
import { CategoriesShell } from "../categories-shell"

vi.mock("../../../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1" } }),
  getBackend: () => ({ db: mockFinance }),
}))

beforeEach(() => {
  localStorage.clear()
  clearMockFinance()
  vi.restoreAllMocks()
})
afterEach(cleanup)

describe("CategoriesShell, drill-down", () => {
  it("links a category with a month amount to this month's expenses", async () => {
    const pet = await mockFinance.createCategory("u1", { name: "Pet Care", group: "other", icon: "HelpCircle", color: "#6b7280" })
    await mockFinance.createTransaction("u1", { accountId: "a1", categoryId: pet.id, type: "expense", amount: 40, currency: "EUR", description: "Vet", date: new Date() })
    showIn("en", <CategoriesShell />)
    const { from, to } = getCurrentMonthRange()
    const href = `/transactions?categoryId=${pet.id}&type=expense&dateFrom=${isoDate(from)}&dateTo=${isoDate(to)}`
    await waitFor(() => expect(screen.getByRole("link", { name: "Pet Care" })).toHaveAttribute("href", href))
  })
})

describe("CategoriesShell, names", () => {
  it.each([
    ["a new one repeating a name", " pet care ", 0],
    ["a new one with its own name", "Boats", 1],
  ])("%s", async (_, name, created) => {
    await mockFinance.createCategory("u1", { name: "Pet Care", group: "other", icon: "HelpCircle", color: "#6b7280" })
    const create = vi.spyOn(mockFinance, "createCategory")
    showIn("en", <CategoriesShell />)
    fireEvent.click(await screen.findByRole("button", { name: "New Category" }))
    const dialog = screen.getByRole("dialog")
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: name } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Create Category" }))
    if (created) await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    else expect(await within(dialog).findByText("A category with this name already exists")).toBeInTheDocument()
    expect(create).toHaveBeenCalledTimes(created)
  })

  // A built-in one is stored in English and shown in the app's language: both names are taken.
  it.each([
    ["en", "stored and shown", "groceries", "New Category", "Name", "Create Category", "A category with this name already exists"],
    ["it", "shown", "Spesa alimentare", "Nuova categoria", "Nome", "Crea categoria", "Esiste già una categoria con questo nome"],
    ["it", "stored", "Groceries", "Nuova categoria", "Nome", "Crea categoria", "Esiste già una categoria con questo nome"],
  ] as const)("in %s refuses a built-in one's %s name", async (lang, _, name, open, field, submit, error) => {
    const create = vi.spyOn(mockFinance, "createCategory")
    showIn(lang, <CategoriesShell />)
    fireEvent.click(await screen.findByRole("button", { name: open }))
    const dialog = screen.getByRole("dialog")
    fireEvent.change(within(dialog).getByRole("textbox", { name: field }), { target: { value: name } })
    fireEvent.click(within(dialog).getByRole("button", { name: submit }))
    expect(await within(dialog).findByText(error)).toBeInTheDocument()
    expect(create).not.toHaveBeenCalled()
  })

  it("saves one that already shares its name with another, when the name is left as it was", async () => {
    const pet = { name: "Pet Care", group: "other" as const, icon: "HelpCircle", color: "#6b7280" }
    await mockFinance.createCategory("u1", pet)
    await mockFinance.createCategory("u1", pet)
    const update = vi.spyOn(mockFinance, "updateCategory")
    showIn("en", <CategoriesShell />)
    fireEvent.keyDown((await screen.findAllByRole("button", { name: "Actions for Pet Care" }))[0]!, { key: "Enter" })
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }))
    fireEvent.click(await screen.findByRole("button", { name: "Save Changes" }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  })
})
