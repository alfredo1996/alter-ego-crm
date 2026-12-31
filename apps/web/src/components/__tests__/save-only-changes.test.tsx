/**
 * #246: a form left open while chat writes the same record. Each case opens the edit form, replaces the
 * record behind it, changes one field and saves: the write holds that field (and its group) only.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AccountsDialog } from "@/components/cash-book/accounts-dialog"
import { MovementDialog } from "@/components/cash-book/movement-dialog"
import { CompanyExpenseFormDialog } from "@/components/company-expenses/company-expense-form-dialog"
import { LoanFormDialog } from "@/components/company-expenses/loan-form-dialog"
import { ClientFormDialog } from "@/components/crm/client-form-dialog"
import { CollaboratorFormDialog } from "@/components/crm/collaborator-form-dialog"
import { EngagementFormDialog } from "@/components/crm/engagement-form-dialog"
import { OpportunityFormDialog } from "@/components/crm/opportunity-form-dialog"
import { DeadlineFormDialog } from "@/components/deadlines/deadline-form-dialog"

import type {
  Client, Collaborator, CompanyAccount, CompanyDeadline, CompanyExpense, CompanyLoan, CompanyMovement, Engagement, Opportunity,
} from "@/types"
import type { ReactElement } from "react"

const writes: [string, unknown][] = []
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy({}, {
      get: (_db, method) => (...args: unknown[]) => {
        const name = String(method)
        if (name.startsWith("update")) writes.push([name, args[2]])
        return Promise.resolve(name.startsWith("get") ? [] : { id: "x" })
      },
    }),
  }),
}))

const at = new Date(2026, 0, 1)
const stamp = { userId: "u1", createdAt: at, updatedAt: at }
const day = (iso: string) => new Date(`${iso}T00:00:00`)
const ACCOUNT: CompanyAccount = {
  id: "main", name: "Main Bank", openingBalance: 1000, openingDate: day("2026-01-01"), statementBalance: null, statementDate: null, importRef: null, ...stamp,
}
const COST: CompanyExpense = {
  id: "c1", description: "Accountant", category: "accountant", amount: 1769, vat: 0, date: day("2026-10-05"), isRecurring: false,
  recurrenceMonths: null, notes: null, accountId: "main", paidByOwner: false, documentRef: null, project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], ...stamp,
}
const PAY: CompanyMovement = {
  id: "m1", kind: "compensation", direction: "out", amount: 2200, date: day("2026-10-07"), accountId: "main", toAccountId: null,
  expenseId: null, description: "Director's pay", documentRef: null, project: null, counterparty: null, notes: null,
  dateEstimated: false, importRef: null, ...stamp,
}
const LOAN: CompanyLoan = {
  id: "l1", description: "Shareholder loan", direction: "to_company", amount: 5000, date: day("2026-10-02"), notes: null,
  accountId: "main", dateEstimated: false, importRef: null, ...stamp,
}
const DEADLINE: CompanyDeadline = { id: "d1", title: "File F24", date: day("2026-11-16"), kind: "tax", amount: 100, notes: null, isDone: false, ...stamp }
const CLIENT: Client = { id: "cl1", name: "Lumen Srl", vatNumber: null, email: null, contactName: null, contactPhone: null, notes: null, isActive: true, ...stamp }
const CONTRACT = {
  id: "e1", clientId: "cl1", name: "Migration", opportunityId: null, unit: "day", dailyRate: 700, vatApplicable: true, contractedDays: 80,
  defaultDaysPerMonth: 10, startMonth: "2026-01", endMonth: "2026-06", endDate: "2026-06-30", isActive: false, notes: null, ...stamp,
} as Engagement
const COLLABORATOR: Collaborator = {
  id: "co1", name: "Studio Verdi", type: "company", notes: null, isActive: true, fee: { amount: 2400, from: "2026-01", until: null, changes: [] }, ...stamp,
}
const DEAL: Opportunity = {
  id: "o1", clientId: "cl1", title: "Graph Assistant", stage: "proposal", probability: 40, dailyRate: 520, estimatedDaysPerMonth: 8,
  estimatedDurationMonths: 4, expectedStartMonth: null, vatApplicable: true, nextActionDate: day("2026-11-20"), nextActionNote: null,
  notes: null, lostReason: null, closedAt: null, engagementId: null, ...stamp,
}

beforeEach(() => {
  writes.length = 0
})

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
/** Opens on `before`, then the record behind the open form becomes `after`. */
function openThenChange(form: (record: never) => ReactElement, before: unknown, after: unknown) {
  cleanup()
  const tree = (record: unknown) => <QueryClientProvider client={client}>{form(record as never)}</QueryClientProvider>
  const view = render(tree(before))
  view.rerender(tree(after))
}
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const save = () => {
  // jsdom's own step check refuses amounts a browser takes.
  document.querySelector("form")!.noValidate = true
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Save( Changes)?$/ }))
}

const costForm = (expense: CompanyExpense) => (
  <CompanyExpenseFormDialog userId="u1" state={{ kind: "edit", expense }} onClose={vi.fn()} accounts={[ACCOUNT]} expenses={[expense]} movements={[]} costCentres={[]} />
)

describe("a cost left open", () => {
  it.each([
    ["a note", /^Notes/, "checked", { notes: "checked" }],
    ["the amount, with its VAT", /^Amount/, "1800", { amount: 1800, vat: 0 }],
  ])("writes only %s", async (_, label, value, expected) => {
    openThenChange(costForm, COST, { ...COST, amount: 2000, description: "Accountant, Q4" })
    type(label, value)
    save()
    await waitFor(() => expect(writes).toStrictEqual([["updateCompanyExpense", expected]]))
  })

  it("writes nothing when nothing changed", async () => {
    const onClose = vi.fn()
    render(
      <QueryClientProvider client={client}>
        <CompanyExpenseFormDialog userId="u1" state={{ kind: "edit", expense: COST }} onClose={onClose} accounts={[ACCOUNT]} expenses={[COST]} movements={[]} costCentres={[]} />
      </QueryClientProvider>,
    )
    save()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(writes).toStrictEqual([])
  })
})

it("a movement left open writes only the note", async () => {
  openThenChange(
    (movement: CompanyMovement) => (
      <MovementDialog userId="u1" open onOpenChange={vi.fn()} movement={movement} accounts={[ACCOUNT]} movements={[movement]} expenses={[]} loans={[]} invoices={[]} engagements={[]} clients={[]} />
    ),
    PAY,
    { ...PAY, amount: 2300 },
  )
  type(/^Notes/, "November")
  save()
  await waitFor(() => expect(writes).toStrictEqual([["updateCompanyMovement", { notes: "November" }]]))
})

it("a loan left open writes only the description", async () => {
  openThenChange(
    (loan: CompanyLoan) => (
      <LoanFormDialog userId="u1" open onOpenChange={vi.fn()} loan={loan} direction="to_company" accounts={[ACCOUNT]} loans={[loan]} expenses={[]} />
    ),
    LOAN,
    { ...LOAN, amount: 6000 },
  )
  type(/^Description/, "Bridge")
  save()
  await waitFor(() => expect(writes).toStrictEqual([["updateCompanyLoan", { description: "Bridge" }]]))
})

it("a company account left open writes only the name", async () => {
  openThenChange(
    (account: CompanyAccount) => <AccountsDialog userId="u1" open onOpenChange={vi.fn()} accounts={[account]} inUse={() => false} />,
    ACCOUNT,
    ACCOUNT,
  )
  fireEvent.click(screen.getByRole("button", { name: "Edit" }))
  cleanup()
  const tree = (account: CompanyAccount) => (
    <QueryClientProvider client={client}>
      <AccountsDialog userId="u1" open onOpenChange={vi.fn()} accounts={[account]} inUse={() => false} />
    </QueryClientProvider>
  )
  const view = render(tree(ACCOUNT))
  fireEvent.click(screen.getByRole("button", { name: "Edit" }))
  view.rerender(tree({ ...ACCOUNT, openingBalance: 1500 }))
  type("Name", "Bank One")
  fireEvent.click(screen.getByRole("button", { name: "Save Account" }))
  await waitFor(() => expect(writes).toStrictEqual([["updateCompanyAccount", { name: "Bank One" }]]))
})

// The CRM dialogs hand their caller two things: every value, and what the caller writes on an edit.
const onSubmit = vi.fn()
const common = { open: true, onOpenChange: vi.fn(), isPending: false, onSubmit }
const crm = { clients: [CLIENT], onCreateClient: vi.fn() }

it.each([
  [
    "deadline",
    (d: CompanyDeadline) => <DeadlineFormDialog {...common} deadline={d} />,
    DEADLINE, { ...DEADLINE, amount: 250 }, "Notes", "ask the accountant", { notes: "ask the accountant" },
  ],
  [
    "client",
    (c: Client) => <ClientFormDialog {...common} client={c} />,
    CLIENT, { ...CLIENT, email: "admin@lumen.example" }, "Contact person", "Paolo", { contactName: "Paolo" },
  ],
  [
    "contract",
    (e: Engagement) => <EngagementFormDialog {...common} {...crm} engagement={e} />,
    CONTRACT, { ...CONTRACT, dailyRate: 800 }, "Name", "Migration 2", { name: "Migration 2" },
  ],
  [
    "collaborator",
    (c: Collaborator) => <CollaboratorFormDialog {...common} collaborator={c} planNet={() => 0} />,
    COLLABORATOR, { ...COLLABORATOR, notes: "Front-end" }, "Name", "Studio Rosa", { name: "Studio Rosa" },
  ],
  [
    "opportunity",
    (o: Opportunity) => <OpportunityFormDialog {...common} {...crm} opportunity={o} />,
    DEAL, { ...DEAL, probability: 70 }, "Title", "Graph Search", { title: "Graph Search" },
  ],
])("a %s left open hands on only what was changed", async (_, form, before, after, label, value, changed) => {
  onSubmit.mockClear()
  openThenChange(form as (record: never) => ReactElement, before, after)
  type(label, value)
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(onSubmit.mock.calls[0][1]).toStrictEqual(changed)
})

// Reopen opens with Active on and no end, as the switch leaves it: that IS the change.
it("a contract opened to reopen writes the reopening", async () => {
  onSubmit.mockClear()
  openThenChange((e: Engagement) => <EngagementFormDialog {...common} {...crm} reopen engagement={e} />, CONTRACT, CONTRACT)
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(onSubmit.mock.calls[0][1]).toStrictEqual({ isActive: true, startMonth: "2026-01", endMonth: null, endDate: null })
})
