/**
 * #246: a form left open while chat writes the same record. Each case opens the edit form, replaces the
 * record behind it, changes one field and saves: the write holds that field (and its group) only.
 */
import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AccountsDialog } from "@/components/cash-book/accounts-dialog"
import { MovementDialog } from "@/components/cash-book/movement-dialog"
import { CompanyExpenseFormDialog } from "@/components/company-expenses/company-expense-form-dialog"
import { LoanFormDialog } from "@/components/company-expenses/loan-form-dialog"
import { DayForm, type DayFormData } from "@/components/contract/day-form"
import { ClientFormDialog } from "@/components/crm/client-form-dialog"
import { CollaboratorAssignments } from "@/components/crm/collaborator-assignments"
import { CollaboratorFormDialog } from "@/components/crm/collaborator-form-dialog"
import { EngagementFormDialog } from "@/components/crm/engagement-form-dialog"
import { LogWorkDialog } from "@/components/crm/log-work-dialog"
import { OpportunityFormDialog } from "@/components/crm/opportunity-form-dialog"
import { DeadlineFormDialog } from "@/components/deadlines/deadline-form-dialog"

import type {
  Assignment, Client, Collaborator, CompanyAccount, CompanyDeadline, CompanyExpense, CompanyLoan, CompanyMovement, Engagement,
  JournalEntry, Opportunity, Solution,
} from "@/types"
import type { ReactElement } from "react"

const writes: [string, unknown][] = []
const creates: [string, unknown][] = []
/** What a read answers, by method; anything else is an empty list. */
const DATA: Record<string, unknown> = {}
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy({}, {
      get: (_db, method) => (...args: unknown[]) => {
        const name = String(method)
        if (name.startsWith("update")) writes.push([name, args[2]])
        if (name.startsWith("create")) creates.push([name, args[1]])
        return Promise.resolve(name.startsWith("get") ? (DATA[name] ?? []) : { id: "x" })
      },
    }),
  }),
}))

// Rent on, for a payment's lease fields.
vi.mock("@/modules", async (actual) => ({ ...(await actual<Record<string, unknown>>()), isModuleOn: () => true }))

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
  creates.length = 0
  client.clear()
  for (const k of Object.keys(DATA)) delete DATA[k]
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
const crm = { clients: [CLIENT], onCreateClient: vi.fn(), onReread: async () => ({ timecards: [], allocations: [] }) }
/** What the caller writes. A contract edit hands on `save` instead: asked here on the contract as stored. */
const handedOn = (stored: unknown) => {
  const second = onSubmit.mock.calls[0][1]
  return typeof second === "function" ? second(stored, () => true) : second
}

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
    CONTRACT, { ...CONTRACT, dailyRate: 800 }, "Name", "Migration 2", { clientId: "cl1", name: "Migration 2" },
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
  expect(await handedOn(before)).toStrictEqual(changed)
})

// Reopen opens with Active on and no end, as the switch leaves it: that IS the change.
it("a contract opened to reopen writes the reopening", async () => {
  onSubmit.mockClear()
  openThenChange((e: Engagement) => <EngagementFormDialog {...common} {...crm} reopen engagement={e} />, CONTRACT, CONTRACT)
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(await handedOn(CONTRACT)).toStrictEqual({ clientId: "cl1", isActive: true, endMonth: null, endDate: null })
})

// A stored record the form's own schema refuses (imported, or written before the limit) is still edited.
it.each([
  [
    "client whose email is no email",
    (c: Client) => <ClientFormDialog {...common} client={c} />,
    { ...CLIENT, email: "see website" }, /^Email/, "info@lumen.example", { email: "info@lumen.example" },
  ],
  [
    "deal with notes over the limit",
    (o: Opportunity) => <OpportunityFormDialog {...common} {...crm} opportunity={o} />,
    { ...DEAL, notes: "x".repeat(1500) }, /^Notes/, "short", { notes: "short" },
  ],
  [
    "contract that ends before it starts",
    (e: Engagement) => <EngagementFormDialog {...common} {...crm} engagement={e} />,
    { ...CONTRACT, startMonth: "2026-09" }, /^Start$/, "2026-01",
    { clientId: "cl1", startMonth: "2026-01" },
  ],
  [
    "deadline with a title over the limit",
    (d: CompanyDeadline) => <DeadlineFormDialog {...common} deadline={d} />,
    { ...DEADLINE, title: "x".repeat(250) }, "What's due", "File F24", { title: "File F24" },
  ],
])("a %s: the correction is handed on", async (_, form, record, label, value, changed) => {
  onSubmit.mockClear()
  openThenChange(form as (record: never) => ReactElement, record, record)
  type(label, value)
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(await handedOn(record)).toStrictEqual(changed)
})

// Chat extends the end while the form is open; switching Active off closes it on the end the form shows.
it("a contract closed while chat extends it takes the end the form shows with it", async () => {
  onSubmit.mockClear()
  const past = { ...CONTRACT, isActive: true, startMonth: "2025-01", endMonth: "2025-06", endDate: "2025-06-30" }
  openThenChange(
    (e: Engagement) => <EngagementFormDialog {...common} {...crm} engagement={e} />,
    past,
    { ...past, endMonth: "2027-06", endDate: "2027-06-30" },
  )
  fireEvent.click(screen.getByRole("switch", { name: /Active/i }))
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(await handedOn(past)).toStrictEqual({ clientId: "cl1", isActive: false, endMonth: "2025-06", endDate: "2025-06-30" })
})

const pick = async (combo: string | RegExp, option: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: combo }), { key: "ArrowDown" })
  fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
}
const SECOND: CompanyAccount = { ...ACCOUNT, id: "second", name: "Second Bank" }
const UNPAID: CompanyExpense = { ...COST, accountId: null }
const ESTIMATE: CompanyExpense = { ...UNPAID, id: "est", description: "Accountant fee", isRecurring: true, recurrenceMonths: 1 }
const openCost = (expense: CompanyExpense, expenses: CompanyExpense[], estimateId?: string) =>
  render(
    <QueryClientProvider client={client}>
      <CompanyExpenseFormDialog userId="u1" state={{ kind: "edit", expense, estimateId }} onClose={vi.fn()} accounts={[ACCOUNT]} expenses={expenses} movements={[]} costCentres={[]} />
      <Toaster />
    </QueryClientProvider>,
  )

// A link or an account alone never carries the payment fields with it: chat may have just paid the cost.
describe("a cost's link and account", () => {
  it("a note beside a deleted estimate writes the note alone: chat may have relinked it", async () => {
    const cost = { ...UNPAID, recurringExpenseId: "gone" }
    openCost(cost, [cost])
    type(/^Notes/, "n")
    save()
    await waitFor(() => expect(writes).toStrictEqual([["updateCompanyExpense", { notes: "n" }]]))
  })

  it("Month End's link writes the link alone", async () => {
    openCost(UNPAID, [UNPAID, ESTIMATE], "est")
    save()
    await waitFor(() => expect(writes).toStrictEqual([["updateCompanyExpense", { recurringExpenseId: "est" }]]))
  })

  it("an account picked writes the account pair alone", async () => {
    openCost(UNPAID, [UNPAID, ESTIMATE])
    await pick(/Paid From/i, "Main Bank")
    save()
    await waitFor(() => expect(writes).toStrictEqual([["updateCompanyExpense", { accountId: "main", paidByOwner: false }]]))
  })

  it("does not state the amount in the toast when the amount was not written", async () => {
    openCost(COST, [COST])
    type(/^Notes/, "checked")
    save()
    expect((await screen.findAllByText("Saved: Accountant.")).length).toBeGreaterThan(0)
    expect(screen.queryByText(/saved.*1,769/i)).not.toBeInTheDocument()
  })
})

const movementForm = (movement: CompanyMovement) => (
  <>
    <MovementDialog userId="u1" open onOpenChange={vi.fn()} movement={movement} accounts={[ACCOUNT, SECOND]} movements={[movement]} expenses={[]} loans={[]} invoices={[]} engagements={[]} clients={[]} />
    <Toaster />
  </>
)
const TRANSFER: CompanyMovement = { ...PAY, kind: "transfer", toAccountId: "second", description: "To savings" }

describe("a movement's groups", () => {
  it("writes the account picked alone: chat may have moved the other", async () => {
    const third = { ...ACCOUNT, id: "third", name: "Third Bank" }
    openThenChange(
      (m: CompanyMovement) => (
        <MovementDialog userId="u1" open onOpenChange={vi.fn()} movement={m} accounts={[ACCOUNT, SECOND, third]} movements={[m]} expenses={[]} loans={[]} invoices={[]} engagements={[]} clients={[]} />
      ),
      TRANSFER,
      { ...TRANSFER, amount: 2300, toAccountId: "main" },
    )
    await pick("From Account", "Third Bank")
    save()
    await waitFor(() => expect(writes).toStrictEqual([["updateCompanyMovement", { accountId: "third" }]]))
  })

  it("a changed account leaves the kind chat gave it", async () => {
    openThenChange(movementForm, PAY, { ...PAY, kind: "other" })
    await pick(/Account/i, "Second Bank")
    save()
    await waitFor(() => expect(writes).toStrictEqual([["updateCompanyMovement", { accountId: "second" }]]))
  })

  it("a changed type writes kind and direction together", async () => {
    openThenChange(movementForm, PAY, { ...PAY, amount: 2300 })
    await pick("Type", "VAT (F24)")
    save()
    await waitFor(() => expect(writes).toStrictEqual([["updateCompanyMovement", { kind: "vat", direction: "out" }]]))
  })

  it("a rent payment's part goes with its lease and month, and no kind", async () => {
    DATA.getLeases = [{ id: "le1", userId: "u1", tenantId: "t1", property: "Via Roma", room: null, rent: 500, contribution: 50, startDate: "2026-01-01", endDate: "2026-12-31", agreedMonths: {}, createdAt: at, updatedAt: at }]
    const rent: CompanyMovement = { ...PAY, kind: "income", direction: "in", project: "Via Roma", leaseId: "le1", rentMonth: "2026-10", rentPart: "rent" }
    openThenChange(movementForm, rent, { ...rent, amount: 2300 })
    fireEvent.click(await screen.findByRole("button", { name: /Contribution/ }))
    save()
    await waitFor(() =>
      expect(writes).toStrictEqual([["updateCompanyMovement", { leaseId: "le1", rentMonth: "2026-10", rentPart: "contribution" }]]),
    )
  })

  it("does not state the amount in the toast when the amount was not written", async () => {
    openThenChange(movementForm, PAY, { ...PAY, amount: 2300 })
    type(/^Notes/, "November")
    save()
    expect((await screen.findAllByText("Saved: Director's pay.")).length).toBeGreaterThan(0)
    expect(screen.queryByText(/2,200/)).not.toBeInTheDocument()
  })
})

it("does not state a loan's amount in the toast when the amount was not written", async () => {
  openThenChange(
    (loan: CompanyLoan) => (
      <>
        <LoanFormDialog userId="u1" open onOpenChange={vi.fn()} loan={loan} direction="to_company" accounts={[ACCOUNT]} loans={[loan]} expenses={[]} />
        <Toaster />
      </>
    ),
    LOAN,
    { ...LOAN, amount: 6000 },
  )
  type(/^Description/, "Bridge")
  save()
  expect((await screen.findAllByText("Saved: Bridge.")).length).toBeGreaterThan(0)
  expect(screen.queryByText(/loan to the SRL of/)).not.toBeInTheDocument()
})

const ENTRY: JournalEntry = {
  id: "j1", solutionId: "s1", engagementId: "e1", clientId: "cl1", kind: "work", date: "2026-10-01", time: null, text: "Did it",
  stepTitle: "Build", follows: null, replaces: null, next: null, decisions: [], links: [], source: null, ...stamp,
}

it("an entry left open keeps its step when chat inserts one before it", async () => {
  const solution = (titles: string[]) =>
    ({ id: "s1", clientId: "cl1", engagementId: "e1", name: "Sol", steps: titles.map((title) => ({ title, state: "next", note: null })), ...stamp }) as unknown as Solution
  openThenChange(
    (s: Solution) => <LogWorkDialog entry={ENTRY} session={1} solution={s} entries={[ENTRY]} engagements={[CONTRACT]} userId="u1" today="2026-10-02" onClose={vi.fn()} />,
    solution(["Design", "Build"]),
    solution(["Discovery", "Design", "Build"]),
  )
  expect(screen.getByRole("combobox", { name: /step/i })).toHaveTextContent("Build")
  type("Did", "Did it well")
  fireEvent.click(screen.getByRole("button", { name: "Save Entry" }))
  await waitFor(() => expect(writes).toStrictEqual([["updateJournalEntry", { text: "Did it well" }]]))
})

it("a day's entry left open writes only the text", async () => {
  const data: DayFormData = {
    userId: "u1", engagement: CONTRACT, today: "2026-10-02", solutionId: "s1", journal: [ENTRY], timecards: [], engagements: [CONTRACT],
    allocations: [], assignments: [], collaborators: [],
  }
  openThenChange(
    (entry: JournalEntry) => (
      <DayForm request={{ date: entry.date, entry, key: 1 }} data={{ ...data, journal: [entry] }} onDirty={vi.fn()} onDone={vi.fn()} onCancel={vi.fn()} />
    ),
    ENTRY,
    { ...ENTRY, next: "Ship it", time: "09:00" },
  )
  fireEvent.change(document.querySelector("textarea")!, { target: { value: "Did it well" } })
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }))
  await waitFor(() => expect(writes).toStrictEqual([["updateJournalEntry", { text: "Did it well" }]]))
})

it("an assignment left open writes only the rate", async () => {
  const assignment: Assignment = {
    id: "a1", collaboratorId: "co1", engagementId: "e1", dailyRate: 320, from: "2026-09", until: "2027-02", defaultDays: 4, monthDays: {}, ...stamp,
  }
  DATA.getAssignments = [assignment]
  DATA.getEngagements = [CONTRACT]
  DATA.getClients = [CLIENT]
  const reads = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  cleanup()
  render(<QueryClientProvider client={reads}><CollaboratorAssignments collaborator={COLLABORATOR} onDirtyChange={vi.fn()} /></QueryClientProvider>)
  fireEvent.click(await screen.findByRole("button", { name: /^Edit the assignment/ }))
  DATA.getAssignments = [{ ...assignment, until: "2027-06", defaultDays: 6 }]
  await reads.refetchQueries()
  type("A Day", "300")
  fireEvent.click(screen.getByRole("button", { name: "Save Assignment" }))
  await waitFor(() => expect(writes).toStrictEqual([["updateAssignment", { dailyRate: 300 }]]))
})

// An edit's toast never states the amount: a corrected one may sit beside an account chat has moved.
it.each([
  ["cost", () => openCost(COST, [COST]), /^Amount/, "1800", "Saved: Accountant."],
  [
    "movement",
    () => openThenChange(movementForm, PAY, { ...PAY, accountId: "second" }),
    "Amount", "2250", "Saved: Director's pay.",
  ],
  [
    "loan",
    () =>
      openThenChange(
        (loan: CompanyLoan) => (
          <>
            <LoanFormDialog userId="u1" open onOpenChange={vi.fn()} loan={loan} direction="to_company" accounts={[ACCOUNT]} loans={[loan]} expenses={[]} />
            <Toaster />
          </>
        ),
        LOAN,
        LOAN,
      ),
    /^Amount/, "5500", "Saved: Shareholder loan.",
  ],
])("a %s whose amount was corrected is saved by name", async (_, open, label, value, said) => {
  open()
  type(label, value)
  save()
  expect((await screen.findAllByText(said)).length).toBeGreaterThan(0)
})

// Each of a recurring cost's fields alone: chat may have set the end or a new price meanwhile.
const RECURRING: CompanyExpense = { ...ESTIMATE, recurrenceMonths: 3, endMonth: null, priceChanges: [], countedWhenPaid: false }
const BY_CHAT = { ...RECURRING, endMonth: "2027-12", priceChanges: [{ from: "2027-01", amount: 1900 }] }
it.each([
  ["its timing", () => fireEvent.click(screen.getByText("In the Months It Is Paid")), { countedWhenPaid: true }],
  [
    "its day",
    () => fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: "2026-10-06" } }),
    { date: day("2026-10-06"), dateEstimated: false },
  ],
])("a recurring cost left open writes %s alone", async (_, edit, written) => {
  openThenChange(costForm, RECURRING, BY_CHAT)
  // A date is checked against the price changes, so the cost is read again.
  DATA.getCompanyExpenses = [BY_CHAT]
  edit()
  save()
  await waitFor(() => expect(writes).toStrictEqual([["updateCompanyExpense", written]]))
})

it("a switch to recurring takes the payment fields off with it, though chat paid the cost meanwhile", async () => {
  openThenChange(costForm, UNPAID, { ...UNPAID, accountId: "main" })
  fireEvent.click(screen.getByRole("switch", { name: /Recurring/i }))
  save()
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0][1]).toMatchObject({ isRecurring: true, recurrenceMonths: 1, accountId: null, paidByOwner: false, recurringExpenseId: null })
})

it("a collaborator's invoice sends its month of work with whose it is", async () => {
  DATA.getCollaborators = [COLLABORATOR]
  const theirs: CompanyExpense = { ...COST, category: "collaborators", collaboratorId: "co1", forMonth: "2026-09" }
  openThenChange(costForm, theirs, { ...theirs, amount: 2000 })
  fireEvent.change(document.querySelector('input[type="month"]')!, { target: { value: "2026-08" } })
  save()
  await waitFor(() => expect(writes).toStrictEqual([["updateCompanyExpense", { collaboratorId: "co1", engagementId: null, forMonth: "2026-08" }]]))
})

const LEASE = { id: "le1", userId: "u1", tenantId: "t1", property: "Via Roma", room: null, rent: 500, contribution: 50, startDate: "2026-01-01", endDate: "2026-12-31", agreedMonths: {}, createdAt: at, updatedAt: at }

it("a rent offset's month goes with its lease", async () => {
  DATA.getLeases = [LEASE]
  const offset: CompanyExpense = { ...COST, project: "Via Roma", leaseId: "le1", forMonth: "2026-10" }
  openThenChange(costForm, offset, { ...offset, amount: 2000 })
  await screen.findByRole("combobox", { name: "For Month" })
  await pick("For Month", "November 2026")
  save()
  await waitFor(() =>
    expect(writes).toStrictEqual([["updateCompanyExpense", { collaboratorId: null, engagementId: null, forMonth: "2026-11", leaseId: "le1" }]]),
  )
})

// What the step field shows is what is filed: chat renamed the step picked for a new entry.
it("a new entry whose step was renamed meanwhile is filed with no step, as the field says", async () => {
  const solution = (title: string) =>
    ({ id: "s1", clientId: "cl1", engagementId: "e1", name: "Sol", steps: [{ title, state: "now", note: null }], ...stamp }) as unknown as Solution
  openThenChange(
    (s: Solution) => <LogWorkDialog entry="new" session={1} solution={s} entries={[]} engagements={[CONTRACT]} userId="u1" today="2026-10-02" onClose={vi.fn()} />,
    solution("Build"),
    solution("Build the API"),
  )
  expect(screen.getByRole("combobox", { name: /step/i })).toHaveTextContent("No step")
  type("Did", "work")
  fireEvent.click(screen.getByRole("button", { name: "Log Work" }))
  await waitFor(() => expect(creates).toHaveLength(1))
  expect(creates[0][1]).toMatchObject({ text: "work", stepTitle: null })
})

// The client is the contract's as it is now: chat moved it, and a save that leaves Client alone never moves it back.
it("a contract moved to another client meanwhile is not moved back", async () => {
  onSubmit.mockClear()
  openThenChange((e: Engagement) => <EngagementFormDialog {...common} {...crm} engagement={e} />, CONTRACT, { ...CONTRACT, clientId: "cl2" })
  type("Name", "Migration 2")
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(await handedOn({ ...CONTRACT, clientId: "cl2" })).toStrictEqual({ clientId: "cl2", name: "Migration 2" })
})

// The start goes alone; the end and Active go together, whichever of them was changed.
const RUNNING = { ...CONTRACT, isActive: true, endMonth: "2027-06", endDate: "2027-06-30" }
const CLOSED = { ...RUNNING, isActive: false, endMonth: "2026-12", endDate: "2026-12-31" }
it.each([
  ["its start, after chat closed it", () => type(/^Start$/, "2026-02"), { startMonth: "2026-02" }],
  ["its end, after chat closed it", () => type(/^End date$/i, "2027-03-31"), { endMonth: "2027-03", endDate: "2027-03-31", isActive: true }],
])("a contract left open writes %s", async (_, edit, written) => {
  onSubmit.mockClear()
  openThenChange((e: Engagement) => <EngagementFormDialog {...common} {...crm} engagement={e} />, RUNNING, CLOSED)
  edit()
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(await handedOn(RUNNING)).toStrictEqual({ clientId: "cl1", ...written })
})

it("a contract with hours never writes its locked rate", async () => {
  onSubmit.mockClear()
  // 333.33 an hour does not survive the form's two decimals of a day rate.
  const hourly = { ...CONTRACT, unit: "hour", dailyRate: 333.33 } as Engagement
  const timecards = [{ id: "t1", engagementId: "e1", date: "2026-02-02", hours: 8, ...stamp }] as never[]
  openThenChange((e: Engagement) => <EngagementFormDialog {...common} {...crm} engagement={e} timecards={timecards} />, hourly, hourly)
  type("Name", "Migration 2")
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(await handedOn(hourly)).toStrictEqual({ clientId: "cl1", name: "Migration 2" })
})

// The fallback of the other forms: a stored record the schema refuses is compared as it is.
it("a collaborator the schema refuses hands on the correction alone", async () => {
  onSubmit.mockClear()
  const bad = { ...COLLABORATOR, notes: "x".repeat(5000) }
  openThenChange((c: Collaborator) => <CollaboratorFormDialog {...common} collaborator={c} planNet={() => 0} />, bad, { ...bad, name: "Renamed in chat" })
  type(/^Notes/, "short")
  save()
  await waitFor(() => expect(onSubmit).toHaveBeenCalled())
  expect(onSubmit.mock.calls[0][1]).toStrictEqual({ notes: "short" })
})

it("a day's entry the schema refuses writes the correction alone", async () => {
  const entry = { ...ENTRY, text: "x".repeat(30000) }
  const data: DayFormData = {
    userId: "u1", engagement: CONTRACT, today: "2026-10-02", solutionId: "s1", journal: [entry], timecards: [], engagements: [CONTRACT],
    allocations: [], assignments: [], collaborators: [],
  }
  openThenChange(
    (e: JournalEntry) => (
      <DayForm request={{ date: e.date, entry: e, key: 1 }} data={{ ...data, journal: [e] }} onDirty={vi.fn()} onDone={vi.fn()} onCancel={vi.fn()} />
    ),
    entry,
    { ...entry, next: "Ship it" },
  )
  fireEvent.change(document.querySelector("textarea")!, { target: { value: "short" } })
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }))
  await waitFor(() => expect(writes).toStrictEqual([["updateJournalEntry", { text: "short" }]]))
})
