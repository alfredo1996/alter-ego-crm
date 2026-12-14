/**
 * A text box stops at the length its schema accepts. Zod's own "too long" sentence is English and carries no catalog
 * words, so the box refuses the extra characters instead of letting a form show it.
 */
import { cleanup, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearMockFinance, mockFinance } from "../adapter-mock"
import { AccountFormDialog } from "../components/accounts/account-form-dialog"
import { BudgetFormDialog } from "../components/budgets/budget-form-dialog"
import { CategoryFormDialog } from "../components/categories/category-form-dialog"
import { RecurringFormDialog } from "../components/recurring/recurring-form-dialog"
import { SavingsGoalFormDialog } from "../components/savings-goals/savings-goal-form-dialog"
import { NewTransactionDialog } from "../components/transactions/new-transaction-dialog"
import english from "../messages/en.json"
import { showIn } from "./helpers/language"

vi.mock("@alter-ego/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("../host", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuth: () => ({ user: { id: "u1", displayName: "Elena" } }),
  getBackend: () => ({ db: mockFinance }),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}))

beforeEach(() => {
  localStorage.clear()
  clearMockFinance()
})
afterEach(cleanup)

const f = english.finance
const noop = () => {}
const common = { open: true, onOpenChange: noop, onSubmit: noop, isPending: false }

describe("the length a text box takes", () => {
  it.each([
    { form: "account name", ui: <AccountFormDialog {...common} />, placeholder: f.accounts.form.namePlaceholder, max: "100" },
    { form: "budget name", ui: <BudgetFormDialog {...common} categories={[]} defaultCurrency="USD" />, placeholder: f.budgets.form.namePlaceholder, max: "100" },
    { form: "category name", ui: <CategoryFormDialog {...common} />, placeholder: f.categories.form.namePlaceholder, max: "100" },
    { form: "goal name", ui: <SavingsGoalFormDialog {...common} defaultCurrency="USD" />, placeholder: f.goals.form.namePlaceholder, max: "100" },
    { form: "recurring description", ui: <RecurringFormDialog {...common} accounts={[]} categories={[]} defaultCurrency="USD" />, placeholder: f.recurring.form.descriptionPlaceholder, max: "500" },
    { form: "transaction description", ui: <NewTransactionDialog open onOpenChange={noop} />, placeholder: f.transactions.form.descriptionPlaceholder, max: "500" },
    { form: "transaction notes", ui: <NewTransactionDialog open onOpenChange={noop} />, placeholder: f.transactions.form.notesPlaceholder, max: "1000" },
  ])("$form stops at $max", async ({ ui, placeholder, max }) => {
    showIn("en", ui)
    expect(await screen.findByPlaceholderText(placeholder)).toHaveAttribute("maxlength", max)
  })
})
