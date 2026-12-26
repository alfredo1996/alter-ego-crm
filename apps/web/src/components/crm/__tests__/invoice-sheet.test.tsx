/**
 * The invoice sheet over a fixed clock (1 Oct 2026), on the review's seed:
 * Lumon has September to invoice on two contracts, Nordic July to September
 * on one. The suggestions' maths is lib/__tests__/invoices.test.ts; this checks
 * the sheet records them with nothing typed, refuses what it must in red, and
 * writes credit notes, edits and deletes the way the design says.
 */
import { readFileSync } from "node:fs"

import { Toaster } from "@alter-ego/ui/ui/toaster"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useState } from "react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"


import { LocaleProvider } from "@/components/locale-provider"
import { takeHandover } from "@/hooks/use-company-files"
import { newFill } from "@/hooks/use-company-files"
import { parseFatturaPA } from "@/lib/fattura-pa"
import { useSettingsStore } from "@/stores/settings-store"

import {
  amountParts,
  InvoiceSheet,
  invoiceSheetFor,
  type InvoiceFields,
  type InvoiceSheetState,
  invoiceUpdate,
  isYearMonth,
  previousMonth,
  suggestVat,
} from "../invoice-sheet"

import type { BillingMonth } from "@/lib/invoices"
import type { Invoice } from "@/types"

const at = new Date(2026, 6, 1)
const client = (id: string, name: string, vatNumber: string | null = null) => ({
  id, userId: "u1", name, vatNumber, email: null, contactName: null,
  contactPhone: null, notes: null, isActive: true, createdAt: at, updatedAt: at,
})
const contract = (id: string, clientId: string, name: string, dailyRate: number, vatApplicable: boolean) => ({
  id, userId: "u1", clientId, name, opportunityId: null, dailyRate, vatApplicable, contractedDays: null,
  defaultDaysPerMonth: 10, startMonth: null, endMonth: null, endDate: null, isActive: true, notes: null,
  createdAt: at, updatedAt: at,
})
const hours = (engagementId: string, date: string, h: number) => (
  { id: `${engagementId}_${date}`, userId: "u1", engagementId, date, hours: h, notes: null, createdAt: at, updatedAt: at }
)
const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "number" | "yearMonth" | "amount" | "vat">): Invoice => ({
  userId: "u1", clientId: "c1", engagementId: null, fromMonth: null, dueDate: null, paidDate: null, paidAccountId: null,
  files: [], createdAt: at, updatedAt: at, ...o,
})

const I17 = invoice({
  id: "i17", number: "17/2026", yearMonth: "2026-08", amount: 6300, vat: 0,
  dueDate: new Date(2026, 9, 31), createdAt: new Date(2026, 8, 2),
})
const DATA: Record<string, unknown> = {
  getClients: [client("c1", "Lumon Limited", "09999999991"), client("c2", "Nordic Retail SRL")],
  getEngagements: [
    contract("e1", "c1", "Operator", 700, false),
    contract("e3", "c1", "Consulting", 700, false),
    contract("e2", "c2", "Retail", 500, true),
  ],
  getTimecards: [
    hours("e1", "2026-08-14", 72),
    hours("e1", "2026-09-15", 88),
    hours("e3", "2026-09-16", 72),
    hours("e2", "2026-07-15", 40),
    hours("e2", "2026-08-14", 32),
    hours("e2", "2026-09-15", 32),
  ],
  getInvoices: [
    invoice({
      id: "i9", clientId: "c2", number: "9/2026", fromMonth: "2026-04", yearMonth: "2026-06", amount: 7500,
      vat: 1650, dueDate: new Date(2026, 6, 31), paidDate: new Date(2026, 6, 31), createdAt: new Date(2026, 6, 1),
    }),
    invoice({
      id: "i14", number: "14/2026", yearMonth: "2026-07", amount: 14000, vat: 0,
      dueDate: new Date(2026, 7, 31), createdAt: new Date(2026, 7, 2),
    }),
    invoice({ id: "nc2", number: "NC 2/2026", yearMonth: "2026-07", amount: -700, vat: 0, createdAt: new Date(2026, 7, 20) }),
    I17,
  ],
}
const ORIGINAL_INVOICES = DATA.getInvoices
const createInvoice = vi.fn()
const createClient = vi.fn()
const updateInvoice = vi.fn()
const deleteInvoice = vi.fn()
// The row's files change as the row is: the change function runs on the files of the stored invoice.
const changeFiles = vi.fn(async (_u: string, _target: string, id: string, change: (f: unknown[]) => unknown[]) => {
  const before = ((DATA.getInvoices as { id: string; files: unknown[] }[]).find((i) => i.id === id)?.files ?? []) as unknown[]
  return { before, after: change(before) }
})
const WRITES: Record<string, unknown> = { createInvoice, updateInvoice, deleteInvoice, changeFiles, createClient }
const upload = vi.fn()
const removeFile = vi.fn()

vi.mock("@/lib/backend", () => ({
  getBackend: () => ({
    db: new Proxy(
      {},
      { get: (_db, method) => WRITES[String(method)] ?? (() => Promise.resolve(DATA[String(method)] ?? [])) },
    ),
    files: { upload, remove: removeFile },
  }),
}))

// The Fatture in Cloud block asks for an ID token; its own tests are invoice-sheet-fic.test.tsx.
vi.mock("@/hooks/use-fic-status", () => ({ useFicStatus: () => ({ data: { state: "not_set_up" } }) }))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ getIdToken: async () => "id-token" }) }))

// Date only: fake timers would stall TanStack and findBy.
beforeAll(() => vi.setSystemTime(new Date(2026, 9, 1, 12)))
afterAll(() => vi.useRealTimers())
afterEach(() => useSettingsStore.setState({ language: "en" }))
beforeEach(() => {
  createInvoice.mockReset().mockResolvedValue({ id: "new1" })
  createClient.mockReset()
  updateInvoice.mockReset().mockResolvedValue(undefined)
  deleteInvoice.mockReset().mockResolvedValue(undefined)
  changeFiles.mockClear()
  upload.mockReset()
  removeFile.mockReset().mockResolvedValue(undefined)
})

/** BillingShell's part: one state, and the sheet re-targets or closes it. */
function Harness({ initial }: { initial: InvoiceSheetState }) {
  const [state, setState] = useState<InvoiceSheetState | null>(initial)
  return (
    <>
      <InvoiceSheet userId="u1" state={state} onStateChange={setState} />
      <Toaster />
    </>
  )
}

async function open(initial: InvoiceSheetState, name: string, locale: "en" | "it" = "en") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const sheet = (
    <QueryClientProvider client={queryClient}>
      <Harness initial={initial} />
    </QueryClientProvider>
  )
  useSettingsStore.setState({ language: locale })
  render(<LocaleProvider>{sheet}</LocaleProvider>)
  return screen.findByRole("dialog", { name })
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

/** Delete and Issue Credit Note: the sheet's More menu, opened from the keyboard as Radix allows in jsdom. */
async function menu(sheet: HTMLElement, item: string, label = "More actions") {
  const more = within(sheet).getByRole("button", { name: label })
  more.focus()
  fireEvent.keyDown(more, { key: "Enter" })
  fireEvent.click(await screen.findByRole("menuitem", { name: item }))
}

describe("InvoiceSheet: Record", () => {
  it("records the suggested invoice with nothing typed, and Undo removes it", async () => {
    const sheet = await open({ kind: "record", clientId: "c1" }, "Record Invoice")
    expect(within(sheet).getByLabelText("Invoice number")).toHaveValue("18/2026")
    expect(within(sheet).getByText("Next after 17/2026. Check it matches your invoicing software.")).toBeInTheDocument()
    expect(within(sheet).getByLabelText("Net amount")).toHaveValue(14000)
    expect(within(sheet).getByLabelText("VAT")).toHaveValue(0)
    expect(within(sheet).getByText("No VAT")).toBeInTheDocument()
    expect(within(sheet).getByLabelText("Due date")).toHaveValue("2026-11-30")
    expect(within(sheet).getByText(/^Same terms as 17\/2026 \(due 31 Oct for Aug\)\./)).toBeInTheDocument()
    // Two contracts: the month's lines sit under it in the breakdown, a long name truncated with a title.
    expect(within(sheet).getByTitle("Operator").parentElement).toHaveTextContent("Operator 88 h · €7,700.00")
    expect(within(sheet).getByTitle("Consulting").parentElement).toHaveTextContent("Consulting 72 h · €6,300.00")
    // Hours value is the sm+ column: a phone hides it.
    expect(within(sheet).getByRole("columnheader", { name: "Hours value" })).toHaveClass("hidden", "sm:table-cell")
    expect(within(sheet).getByText(/To invoice €14,000.00 → €0.00 net/)).toBeInTheDocument()

    fireEvent.click(within(sheet).getByRole("button", { name: "Record Invoice" }))
    await waitFor(() =>
      expect(createInvoice).toHaveBeenCalledWith("u1", {
        clientId: "c1",
        number: "18/2026",
        fromMonth: null,
        yearMonth: "2026-09",
        amount: 14000,
        vat: 0,
        dueDate: new Date(2026, 10, 30),
        paidDate: null,
      }),
    )
    await screen.findByText("Invoice 18/2026 recorded. Sep 2026 is now invoiced.")
    expect(screen.queryByRole("dialog", { name: "Record Invoice" })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    await waitFor(() => expect(deleteInvoice).toHaveBeenCalledWith("u1", "new1"))
  })

  it("proposes a run of open months as one invoice, split month by month", async () => {
    const sheet = await open({ kind: "record", clientId: "c2" }, "Record Invoice")
    expect(within(sheet).getByRole("combobox", { name: "From" })).toHaveTextContent("Jul 2026")
    expect(within(sheet).getByRole("combobox", { name: "To" })).toHaveTextContent("Sep 2026")
    const rows = within(sheet).getAllByRole("row").slice(1)
    expect(rows.map((r) => r.textContent)).toEqual([
      "Jul 202640 h€2,500.00€2,500.00",
      "Aug 202632 h€2,000.00€2,000.00",
      "Sep 202632 h€2,000.00€2,000.00",
    ])
    expect(within(sheet).getByText(/^Split by hours value/)).toBeInTheDocument()
    expect(within(sheet).getByLabelText("Net amount")).toHaveValue(6500)
    expect(within(sheet).getByLabelText("VAT")).toHaveValue(1430)
    expect(within(sheet).getByText("€7,930.00")).toBeInTheDocument()
    expect(within(sheet).getByLabelText("Due date")).toHaveValue("2026-10-31")
    expect(
      within(sheet).getByText("To invoice €6,500.00 → €0.00 net · Unpaid €0.00 → €7,930.00 incl. VAT"),
    ).toBeInTheDocument()
  })

  it("says what a typed amount leaves to invoice, and Use snaps back to the hours", async () => {
    const sheet = await open({ kind: "record", clientId: "c1" }, "Record Invoice")
    type(within(sheet).getByLabelText("Net amount"), "13700")
    expect(within(sheet).getByText("€300.00 less than the hours: €300.00 stays to invoice.")).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole("button", { name: "Use €14,000.00" }))
    expect(within(sheet).getByLabelText("Net amount")).toHaveValue(14000)
    expect(within(sheet).queryByText(/less than the hours/)).toBeNull()
  })

  it("refuses a number already recorded as soon as the field is left", async () => {
    const sheet = await open({ kind: "record", clientId: "c1" }, "Record Invoice")
    const number = within(sheet).getByLabelText("Invoice number")
    type(number, " 17/2026 ")
    fireEvent.blur(number)
    const error = await within(sheet).findByText("17/2026 is already recorded (Lumon Limited, Aug 2026).")
    expect(error).toHaveClass("text-destructive")
    fireEvent.click(within(sheet).getByRole("button", { name: "Record Invoice" }))
    await waitFor(() => expect(number).toHaveFocus())
    expect(createInvoice).not.toHaveBeenCalled()
  })

  it("shows months that run backwards in red, and never saves them", async () => {
    const sheet = await open({ kind: "record", clientId: "c2" }, "Record Invoice")
    // Radix renders a native select beside each trigger inside a form: the From one comes first.
    type(sheet.querySelectorAll("select")[0], "2026-10")
    const error = await within(sheet).findByText("The first month comes after the last one.")
    expect(error).toHaveClass("text-destructive")
    fireEvent.click(within(sheet).getByRole("button", { name: "Record Invoice" }))
    await waitFor(() => expect(within(sheet).getByRole("combobox", { name: "From" })).toHaveFocus())
    expect(createInvoice).not.toHaveBeenCalled()
  })

  it("warns, without blocking, when a longer invoice would land on a month already invoiced, with a one-click fix", async () => {
    const sheet = await open({ kind: "record", clientId: "c1" }, "Record Invoice")
    type(sheet.querySelectorAll("select")[0], "2026-08")
    const warning = await within(sheet).findByText(
      "Aug 2026 is already invoiced (17/2026): part of this invoice would land on it. Record one invoice per run of open months instead.",
    )
    expect(warning).not.toHaveClass("text-destructive")
    fireEvent.click(within(warning).getByRole("button", { name: "Start from Sep 2026" }))
    expect(within(sheet).getByRole("combobox", { name: "From" })).toHaveTextContent("Sep 2026")
    expect(within(sheet).queryByText(/is already invoiced/)).toBeNull()
    expect(within(sheet).getByLabelText("Net amount")).toHaveValue(14000)
  })

  it("asks for the customer first when none was chosen", async () => {
    const sheet = await open({ kind: "record", clientId: null }, "Record Invoice")
    expect(within(sheet).queryByLabelText("Invoice number")).toBeNull()
    fireEvent.click(within(sheet).getByRole("button", { name: "Record Invoice" }))
    expect(await within(sheet).findByText("Pick the customer this invoice is for.")).toHaveClass("text-destructive")
  })
})

describe("InvoiceSheet: Edit", () => {
  it("saves only the field that changed", async () => {
    const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    expect(within(sheet).getByText("Unpaid · due 31 Oct")).toBeInTheDocument()
    type(within(sheet).getByLabelText("Due date"), "2026-11-15")
    fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
    await waitFor(() =>
      expect(updateInvoice).toHaveBeenCalledWith("u1", "i17", { dueDate: new Date(2026, 10, 15) }),
    )
  })

  // Numbering restarts each year: a clash that was already there never blocks a save of something else.
  it("saves an invoice whose unchanged number another one also carries", async () => {
    DATA.getInvoices = [...(ORIGINAL_INVOICES as Invoice[]), invoice({ id: "old", number: "17/2026", yearMonth: "2026-01", amount: 100, vat: 0 })]
    try {
      const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
      type(within(sheet).getByLabelText("Due date"), "2026-11-15")
      fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(updateInvoice).toHaveBeenCalledWith("u1", "i17", { dueDate: new Date(2026, 10, 15) }))
    } finally {
      DATA.getInvoices = ORIGINAL_INVOICES
    }
  })

  // An estimated paid date can be fixed without losing where the money landed, or the account set later.
  it("sets the cash book account next to the paid date, once the company has an account", async () => {
    DATA.getCompanyAccounts = [
      {
        id: "main", userId: "u1", name: "Main Bank", openingBalance: 0, openingDate: new Date(2026, 4, 1),
        statementBalance: null, statementDate: null, importRef: null, createdAt: at, updatedAt: at,
      },
    ]
    try {
      const sheet = await open({ kind: "edit", invoiceId: "i9" }, "Invoice 9/2026")
      const select = within(sheet).getByRole("combobox", { name: "Into account" })
      expect(select).toHaveTextContent("Not Recorded")
      fireEvent.keyDown(select, { key: "Enter" })
      fireEvent.keyDown(await screen.findByRole("option", { name: "Main Bank" }), { key: "Enter" })
      fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(updateInvoice).toHaveBeenCalledWith("u1", "i9", { paidAccountId: "main" }))
    } finally {
      delete DATA.getCompanyAccounts
    }
  })

  it("refuses a payment date in the future", async () => {
    const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    type(within(sheet).getByLabelText("Paid on"), "2026-10-05")
    fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
    expect(await within(sheet).findByText("The payment date can't be in the future.")).toHaveClass("text-destructive")
    expect(updateInvoice).not.toHaveBeenCalled()
  })

  it("deletes only after the confirmation says what To invoice becomes", async () => {
    const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    // In the footer's More menu, out of the way of Save: the only red item there.
    expect(within(sheet).queryByRole("button", { name: "Delete Invoice" })).toBeNull()
    await menu(sheet, "Delete Invoice")
    const confirm = await screen.findByRole("alertdialog", { name: "Delete Invoice 17/2026?" })
    expect(confirm).toHaveTextContent("To invoice for Lumon Limited goes from €14,000.00 to €20,300.00.")
    expect(deleteInvoice).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete Invoice" }))
    await waitFor(() => expect(deleteInvoice).toHaveBeenCalledWith("u1", "i17"))
  })

  // creditsOn matches by customer and month, paid or not: 14/2026 (July) has NC 2/2026, and the paid NC 4/2026 when added.
  // NC 5/2026 (another month) and NC 6/2026 (another customer) are not on it.
  const EN = { sheet: "Invoice 14/2026", more: "More actions", del: "Delete Invoice", title: "Delete Invoice 14/2026?" }
  const IT = { sheet: "Fattura 14/2026", more: "Altre azioni", del: "Elimina fattura", title: "Eliminare la fattura 14/2026?" }
  const BODY_EN = "This removes the app's copy only; the invoice in your invoicing software is untouched. To invoice for Lumon Limited goes from €14,000.00 to €14,000.00."
  const BODY_IT = "Rimuove solo la copia nell'app; la fattura nel tuo software di fatturazione non viene toccata. Da fatturare per Lumon Limited passa da 14.000,00\u00a0€ a 14.000,00\u00a0€."
  it.each([
    ["en", 0, EN, BODY_EN],
    ["en", 1, EN, `${BODY_EN} Credit note NC 2/2026 on the same months stays: with this invoice gone it lowers what Lumon Limited owes on its own. Delete it too if it only corrected this invoice.`],
    ["en", 2, EN, `${BODY_EN} Credit notes NC 2/2026, NC 4/2026 on the same months stay: with this invoice gone they lower what Lumon Limited owes on their own. Delete them too if they only corrected this invoice.`],
    ["it", 0, IT, BODY_IT],
    ["it", 1, IT, `${BODY_IT} La nota di credito NC 2/2026 degli stessi mesi resta: senza questa fattura riduce da sola quanto Lumon Limited deve. Elimina anche quella se correggeva solo questa fattura.`],
    ["it", 2, IT, `${BODY_IT} Le note di credito NC 2/2026, NC 4/2026 degli stessi mesi restano: senza questa fattura riducono da sole quanto Lumon Limited deve. Elimina anche quelle se correggevano solo questa fattura.`],
  ] as const)("%s: the delete confirm names %i credit notes on the invoice and still deletes it", async (locale, count, l, text) => {
    const nc4 = invoice({ id: "nc4", number: "NC 4/2026", yearMonth: "2026-07", amount: -300, vat: 0, paidDate: new Date(2026, 7, 25) })
    const others = [
      invoice({ id: "nc5", number: "NC 5/2026", yearMonth: "2026-06", amount: -100, vat: 0 }),
      invoice({ id: "nc6", number: "NC 6/2026", clientId: "c2", yearMonth: "2026-07", amount: -100, vat: 0 }),
    ]
    const all = [...(ORIGINAL_INVOICES as Invoice[]), ...others]
    DATA.getInvoices = count === 0 ? all.filter((i) => i.id !== "nc2") : count === 2 ? [...all, nc4] : all
    try {
      const sheet = await open({ kind: "edit", invoiceId: "i14" }, l.sheet, locale)
      await menu(sheet, l.del, l.more)
      const confirm = await screen.findByRole("alertdialog", { name: l.title })
      expect(confirm).toHaveAccessibleDescription(text)
      fireEvent.click(within(confirm).getByRole("button", { name: l.del }))
      await waitFor(() => expect(deleteInvoice).toHaveBeenCalledWith("u1", "i14"))
    } finally {
      DATA.getInvoices = ORIGINAL_INVOICES
    }
  })

  it("turns into a credit note for the invoice on Issue Credit Note", async () => {
    const sheet = await open({ kind: "edit", invoiceId: "i14" }, "Invoice 14/2026")
    await menu(sheet, "Issue Credit Note")
    const credit = await screen.findByRole("dialog", { name: "Credit Note for 14/2026" })
    expect(within(credit).getByLabelText("Credit note number")).toHaveValue("NC 3/2026")
    // NC 2/2026 already credits €700 of July: only the rest is offered, never credited twice.
    expect(within(credit).getByLabelText("Amount credited")).toHaveValue(13300)
    expect(
      within(credit).getByText(
        "Before VAT, as a positive number: €13,300.00 cancels the rest of 14/2026 (NC 2/2026 already credits €700.00).",
      ),
    ).toBeInTheDocument()
    type(within(credit).getByLabelText("Amount credited"), "14000")
    expect(within(credit).getByText("More than what's left of 14/2026 (€13,300.00).")).toBeInTheDocument()
  })

  it("spells out the parts when credit notes add to the hours", async () => {
    const stored = DATA.getTimecards
    // July's hours worth €13,300: 14/2026 bills €14,000 and NC 2/2026 gives €700 back.
    DATA.getTimecards = [...(stored as unknown[]), hours("e1", "2026-07-15", 152)]
    try {
      const sheet = await open({ kind: "edit", invoiceId: "i14" }, "Invoice 14/2026")
      expect(
        within(sheet).getByText(
          "Before VAT. Hours €13,300.00 + credit notes €700.00 not yet re-invoiced = €14,000.00.",
        ),
      ).toBeInTheDocument()
    } finally {
      DATA.getTimecards = stored
    }
  })

  it("lets the VAT follow a corrected net when it was stored as the rate gives it", async () => {
    const sheet = await open({ kind: "edit", invoiceId: "i9" }, "Invoice 9/2026")
    expect(within(sheet).getByLabelText("VAT")).toHaveValue(1650)
    type(within(sheet).getByLabelText("Net amount"), "7000")
    expect(within(sheet).getByLabelText("VAT")).toHaveValue(1540)
    fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
    await waitFor(() => expect(updateInvoice).toHaveBeenCalledWith("u1", "i9", { amount: 7000, vat: 1540 }))
  })

  it("hands focus back to what opened it", async () => {
    function Opener() {
      const [state, setState] = useState<InvoiceSheetState | null>(null)
      return (
        <>
          <button type="button" onClick={() => setState({ kind: "edit", invoiceId: "i17" })}>
            17/2026
          </button>
          <InvoiceSheet userId="u1" state={state} onStateChange={setState} />
        </>
      )
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Opener />
      </QueryClientProvider>,
    )
    const opener = screen.getByRole("button", { name: "17/2026" })
    opener.focus()
    fireEvent.click(opener)
    // Loading, then the form: a swapped content is not a close.
    const sheet = await screen.findByRole("dialog", { name: "Invoice 17/2026" })
    await waitFor(() => expect(sheet).toContainElement(document.activeElement as HTMLElement))
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(opener).toHaveFocus())
  })
})

// Lumon's September: €14,000 of hours. An invoice running into October holds half of itself there, which can still move back.
describe("InvoiceSheet: a period still running", () => {
  const running = (o: Partial<Invoice> = {}) => invoice({ id: "r", number: "18/2026", fromMonth: "2026-09", yearMonth: "2026-10", amount: 20000, vat: 0, ...o })
  const hold = (...invoices: Invoice[]) => void (DATA.getInvoices = [...(ORIGINAL_INVOICES as Invoice[]), ...invoices])
  const ORIGINAL_HOURS = DATA.getTimecards as unknown[]
  /** 8 h today, 1 October: the month in progress has hours too. */
  const october = () => void (DATA.getTimecards = [...ORIGINAL_HOURS, hours("e1", "2026-10-01", 8)])
  afterEach(() => {
    DATA.getInvoices = ORIGINAL_INVOICES
    DATA.getTimecards = ORIGINAL_HOURS
  })
  const afterSaving = (sheet: HTMLElement) => within(sheet).getByText("After saving").parentElement!

  it("records one without calling its months invoiced while part of them is provisional", async () => {
    const sheet = await open({ kind: "record", clientId: "c1", from: "2026-09", to: "2026-10" }, "Record Invoice")
    type(within(sheet).getByLabelText("Net amount"), "20000")
    // The hours of October are not in yet: nothing here can say it passes them.
    expect(within(sheet).queryByText(/(more|less) than the hours/)).toBeNull()
    expect(afterSaving(sheet)).toHaveTextContent("To invoice €14,000.00 → €0.00 net · Provisional €0.00 → €4,000.00 · Unpaid")
    fireEvent.click(within(sheet).getByRole("button", { name: "Record Invoice" }))
    expect(await screen.findByText("Invoice 18/2026 recorded. Provisional: €4,000.00 to come from 18/2026 (Sep–Oct 2026).")).toBeInTheDocument()
  })

  it("says both what stays to invoice and what is provisional", async () => {
    const sheet = await open({ kind: "record", clientId: "c1", from: "2026-09", to: "2026-10" }, "Record Invoice")
    type(within(sheet).getByLabelText("Net amount"), "10000")
    fireEvent.click(within(sheet).getByRole("button", { name: "Record Invoice" }))
    expect(
      await screen.findByText("Invoice 18/2026 recorded. €4,000.00 of Sep–Oct 2026 stays to invoice. Provisional: €5,000.00 to come from 18/2026 (Sep–Oct 2026)."),
    ).toBeInTheDocument()
  })

  it("calls an amount more than the hours only past the provisional part", async () => {
    hold(running())
    const sheet = await open({ kind: "record", clientId: "c1", from: "2026-09", to: "2026-09" }, "Record Invoice")
    const net = within(sheet).getByLabelText("Net amount")
    type(net, "4000")
    expect(within(sheet).queryByText(/more than the hours/)).toBeNull()
    type(net, "4500")
    expect(within(sheet).getByText("€500.00 more than the hours: counts as invoiced beyond the hours.")).toBeInTheDocument()
  })

  it("claims nothing about the hours either when the month in progress has some", async () => {
    october()
    hold(running())
    const sheet = await open({ kind: "record", clientId: "c1", from: "2026-09", to: "2026-10" }, "Record Invoice")
    type(within(sheet).getByLabelText("Net amount"), "4000")
    expect(within(sheet).queryByText(/(more|less) than the hours/)).toBeNull()
  })

  it.each([["no hours in October yet", () => {}], ["hours in October", october]])("still warns of an extra zero: what the ended months are invoiced beyond their hours, with %s", async (_, setUp) => {
    setUp()
    const sheet = await open({ kind: "record", clientId: "c1", from: "2026-09", to: "2026-10" }, "Record Invoice")
    type(within(sheet).getByLabelText("Net amount"), "140000")
    // September's share is €70,000 against €14,000 of hours, as the client page will say.
    expect(within(sheet).getByText("€56,000.00 more than the hours: counts as invoiced beyond the hours.")).toBeInTheDocument()
  })

  it("says no change when the older of two overlapping invoices is opened and nothing is typed", async () => {
    // Without 17/2026 August is open too: the first runs Aug-Oct, the second Sep-Oct.
    DATA.getInvoices = [
      ...(ORIGINAL_INVOICES as Invoice[]).filter((i) => i.id !== "i17"),
      invoice({ id: "r1", number: "18/2026", fromMonth: "2026-08", yearMonth: "2026-10", amount: 9000, vat: 0, createdAt: new Date(2026, 8, 1) }),
      invoice({ id: "r2", number: "19/2026", fromMonth: "2026-09", yearMonth: "2026-10", amount: 14000, vat: 0, createdAt: new Date(2026, 8, 2) }),
    ]
    const sheet = await open({ kind: "edit", invoiceId: "r1" }, "Invoice 18/2026")
    expect(afterSaving(sheet)).toHaveTextContent("No change to To invoice or Unpaid.")
  })

  it.each([
    ["en", "To invoice for Lumon Limited goes from €0.00 to €0.00. Provisional €0.00 → €7,000.00."],
    ["it", "Da fatturare per Lumon Limited passa da 0,00 € a 0,00 €. Provvisorio 0,00 € → 7.000,00 €."],
  ] as const)("says in the delete confirmation what becomes provisional (%s)", async (locale, text) => {
    hold(running({ amount: 14000 }), invoice({ id: "s", number: "19/2026", yearMonth: "2026-09", amount: 7000, vat: 0 }))
    const italian = locale === "it"
    const sheet = await open({ kind: "edit", invoiceId: "s" }, italian ? "Fattura 19/2026" : "Invoice 19/2026", locale)
    await menu(sheet, italian ? "Elimina fattura" : "Delete Invoice", italian ? "Altre azioni" : "More actions")
    const confirm = await screen.findByRole("alertdialog")
    expect((confirm.textContent ?? "").replace(/\u00a0/g, " ")).toContain(text)
  })

  it("claims nothing about what stays when the running invoice itself is opened", async () => {
    hold(running({ amount: 10000 }))
    const sheet = await open({ kind: "edit", invoiceId: "r" }, "Invoice 18/2026")
    expect(within(sheet).getByLabelText("Net amount")).toHaveValue(10000)
    expect(within(sheet).queryByText(/(more|less) than the hours/)).toBeNull()
  })

  it.each([
    ["en", "To invoice €4,000.00 → €4,000.00 net · Provisional €0.00 → €5,000.00 · Unpaid"],
    ["it", "Da fatturare 4.000,00 € → 4.000,00 € al netto · Provvisorio 0,00 € → 5.000,00 € · Non pagate"],
  ] as const)("names the provisional amount an edit creates, when nothing else moves (%s)", async (locale, line) => {
    hold(running({ fromMonth: null, yearMonth: "2026-09", amount: 10000 }))
    const it_ = locale === "it"
    const sheet = await open({ kind: "edit", invoiceId: "r" }, it_ ? "Fattura 18/2026" : "Invoice 18/2026", locale)
    fireEvent.keyDown(within(sheet).getByRole("combobox", { name: it_ ? "A" : "To" }), { key: "Enter" })
    fireEvent.click(await screen.findByRole("option", { name: it_ ? "ott 2026" : "Oct 2026" }))
    await waitFor(() => expect((sheet.textContent ?? "").replace(/\u00a0/g, " ")).toContain(line))
  })
})

describe("InvoiceSheet: Credit Note", () => {
  it("mirrors the invoice's VAT and stores both negative", async () => {
    const sheet = await open({ kind: "credit", invoiceId: "i9" }, "Credit Note for 9/2026")
    expect(within(sheet).queryByLabelText("Due date")).toBeNull()
    type(within(sheet).getByLabelText("Amount credited"), "1000")
    expect(within(sheet).getByLabelText("VAT")).toHaveValue(220)
    // Signed as the invoice list shows it.
    expect(within(sheet).getByText("Back to the customer").parentElement).toHaveTextContent("-€1,220.00")
    fireEvent.click(within(sheet).getByRole("button", { name: "Record Credit Note" }))
    await waitFor(() =>
      expect(createInvoice).toHaveBeenCalledWith("u1", {
        clientId: "c2",
        number: "NC 3/2026",
        fromMonth: "2026-04",
        yearMonth: "2026-06",
        amount: -1000,
        vat: -220,
        dueDate: null,
        paidDate: null,
      }),
    )
    await screen.findByText("Credit note NC 3/2026 recorded.")
  })

  it("lets an edited credit note's VAT follow its amount, as its help says", async () => {
    const stored = DATA.getInvoices
    DATA.getInvoices = [
      ...(stored as Invoice[]),
      invoice({ id: "nc9", clientId: "c2", number: "NC 9/2026", yearMonth: "2026-09", amount: -1000, vat: -220 }),
    ]
    try {
      const sheet = await open({ kind: "edit", invoiceId: "nc9" }, "Credit Note NC 9/2026")
      expect(within(sheet).getByText("Follows the amount at the rate it was recorded with.")).toBeInTheDocument()
      type(within(sheet).getByLabelText("Amount credited"), "500")
      expect(within(sheet).getByLabelText("VAT")).toHaveValue(110)
      fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(updateInvoice).toHaveBeenCalledWith("u1", "nc9", { amount: -500, vat: -110 }))
    } finally {
      DATA.getInvoices = stored
    }
  })

  it("warns when it credits more than the invoice's net", async () => {
    const sheet = await open({ kind: "credit", invoiceId: "i9" }, "Credit Note for 9/2026")
    type(within(sheet).getByLabelText("Amount credited"), "8000")
    expect(within(sheet).getByText("More than 9/2026's net (€7,500.00).")).toBeInTheDocument()
  })
})

describe("amountParts", () => {
  const month = (yearMonth: string, logged: number, invoiced: number) =>
    ({ yearMonth, logged, invoiced, provisional: 0, covering: [], partlyLogged: false }) as unknown as BillingMonth

  it("says nothing more when the hours are the whole suggestion", () => {
    expect(amountParts([month("2026-09", 14000, 0)], 14000, "2026-10")).toBeNull()
  })

  it("takes off what other invoices already bill", () => {
    expect(amountParts([month("2026-09", 14000, 5000)], 9000, "2026-10")).toBe(
      "Hours €14,000.00 − other invoices €5,000.00 = €9,000.00",
    )
  })

  it("names what invoices on other months cover, and leaves the month in progress out", () => {
    expect(amountParts([month("2026-10", 500, 0), month("2026-09", 1000, 0)], 400, "2026-10")).toBe(
      "Hours €1,000.00 − €600.00 covered by invoices on other months = €400.00",
    )
  })
})

describe("amountParts with a provisional part", () => {
  it("calls it provisional, not covered by invoices on other months", () => {
    const month = { yearMonth: "2026-10", logged: 5000, invoiced: 3000, provisional: 2000, covering: [{ number: "5/2026" }], partlyLogged: false } as BillingMonth
    expect(amountParts([month], 0, "2026-12")).toBe("Hours €5,000.00 − other invoices €3,000.00 − €2,000.00 provisional, to come from 5/2026 = €0.00")
  })
})

describe("invoiceUpdate", () => {
  const fields: InvoiceFields = {
    from: "2026-08", to: "2026-08", number: "17/2026", amount: 6300, vat: 0, dueDate: "2026-10-31", paidDate: "", paidAccountId: "",
  }

  it("sends nothing when nothing changed", () => {
    expect(invoiceUpdate(I17, fields)).toEqual({})
  })

  it("sends only the changed fields, the number trimmed", () => {
    expect(invoiceUpdate(I17, { ...fields, number: " 17b/2026 ", vat: 100, paidDate: "2026-10-01" })).toEqual({
      number: "17b/2026",
      vat: 100,
      paidDate: new Date(2026, 9, 1),
    })
  })

  it("sends the account only when it changed, \"\" as null", () => {
    expect(invoiceUpdate({ ...I17, paidAccountId: "main" }, { ...fields, paidAccountId: "main" })).toEqual({})
    expect(invoiceUpdate(I17, { ...fields, paidAccountId: "main" })).toEqual({ paidAccountId: "main" })
    expect(invoiceUpdate({ ...I17, paidAccountId: "main" }, fields)).toEqual({ paidAccountId: null })
  })

  it("stores a range of one month as a single month", () => {
    expect(invoiceUpdate(I17, { ...fields, from: "2026-07" })).toEqual({ fromMonth: "2026-07" })
    expect(invoiceUpdate({ ...I17, fromMonth: "2026-07" }, fields)).toEqual({ fromMonth: null })
  })
})

/**
 * The default month of a blank Record Invoice. Getting it wrong shifts every comparison against
 * the plan by a month, silently — so the January-to-December rollover is checked.
 */
describe("previousMonth", () => {
  it("steps back one month", () => {
    expect(previousMonth(new Date(2026, 7, 22))).toBe("2026-07")
  })

  it("crosses the year boundary", () => {
    expect(previousMonth(new Date(2026, 0, 3))).toBe("2025-12")
  })
})

describe("suggestVat", () => {
  it("applies the statutory rate when all the logged value is VAT-liable", () => {
    expect(suggestVat("4750", 1)).toBe("1045")
  })

  it("rounds to cents rather than trailing float noise", () => {
    expect(suggestVat("1234.56", 1)).toBe("271.6")
  })

  it("suggests nothing when none of it is VAT-liable", () => {
    expect(suggestVat("4750", 0)).toBe("0")
  })

  it("keeps the sign of a negative amount", () => {
    expect(suggestVat("-1000", 1)).toBe("-220")
  })

  it("stays at 0 for an empty or unparseable amount", () => {
    expect(suggestVat("", 1)).toBe("0")
    expect(suggestVat("abc", 1)).toBe("0")
  })

  it("applies the rate to the VAT-liable share of a mixed client", () => {
    expect(suggestVat("1000", 0.5)).toBe("110")
  })
})

describe("isYearMonth", () => {
  // The form's schema and the old list's guard read this one predicate.
  it("accepts a YYYY-MM month", () => {
    expect(isYearMonth("2026-07")).toBe(true)
  })

  it("rejects an empty field, which is what clearing the input produces", () => {
    expect(isYearMonth("")).toBe(false)
  })

  it("rejects the shapes a text fallback would let a user type", () => {
    expect(isYearMonth("08/2026")).toBe(false)
    expect(isYearMonth("2026-7")).toBe(false)
    expect(isYearMonth("2026-07-01")).toBe(false)
  })
})

describe("InvoiceSheet: the invoice file", () => {
  const pointer = (name: string, path = `users/u1/company-files/${name}`) => ({
    path, name, kind: "xml" as const, size: 7 * 1024, uploadedAt: new Date(2026, 9, 1),
  })
  const xml = () => new File(["<a/>"], "IT09876543210_00017.xml", { type: "application/xml" })
  const choose = (sheet: HTMLElement, file: File) =>
    fireEvent.change(within(sheet).getByLabelText("Choose invoice file"), { target: { files: [file] } })

  it("is its own group under Payment", async () => {
    const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    const headings = within(sheet).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
    expect(headings.indexOf("Invoice Files")).toBe(headings.indexOf("Payment") + 1)
    expect(within(sheet).getByRole("group", { name: "Invoice Files" })).toHaveTextContent("Choose File")
  })

  it("uploads a picked file when the invoice is saved, and changes only the invoice's files", async () => {
    const next = pointer("IT09876543210_00017.xml")
    upload.mockResolvedValue(next)
    const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    choose(sheet, xml())
    expect(within(sheet).getByText("FatturaPA XML · 1 KB · saved with the invoice")).toBeInTheDocument()
    expect(upload).not.toHaveBeenCalled()
    fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
    await waitFor(() => expect(changeFiles).toHaveBeenCalledWith("u1", "invoice", "i17", expect.any(Function)))
    expect((await changeFiles.mock.results[0].value).after).toEqual([next])
    expect(updateInvoice).not.toHaveBeenCalled() // no field changed: only the files did
    expect(upload).toHaveBeenCalledWith("u1", expect.any(File), "IT09876543210_00017.xml")
  })

  it("leaves nothing behind on Cancel", async () => {
    const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    choose(sheet, xml())
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Invoice 17/2026" })).not.toBeInTheDocument())
    expect(upload).not.toHaveBeenCalled()
    expect(updateInvoice).not.toHaveBeenCalled()
  })

  it("records a new invoice with the file picked", async () => {
    const next = pointer("IT09876543210_00018.xml")
    upload.mockResolvedValue(next)
    const sheet = await open({ kind: "record", clientId: "c1" }, "Record Invoice")
    choose(sheet, xml())
    fireEvent.click(within(sheet).getByRole("button", { name: "Record Invoice" }))
    await waitFor(() => expect(createInvoice).toHaveBeenCalledWith("u1", expect.objectContaining({ clientId: "c1", number: "18/2026", files: [next] })))
  })

  it("saves nothing when the upload fails, and says why", async () => {
    upload.mockRejectedValue(new Error("Network down"))
    const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    choose(sheet, xml())
    fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
    expect(await screen.findByText("IT09876543210_00017.xml could not be uploaded: Network down.")).toBeInTheDocument()
    expect(updateInvoice).not.toHaveBeenCalled()
  })

  describe("on an invoice that keeps one", () => {
    const KEPT = pointer("IT09876543210_00014.xml", "users/u1/company-files/kept.xml")
    const SECOND = pointer("IT09876543210_00015.xml", "users/u1/company-files/second.xml")
    const withFile = async () => {
      DATA.getInvoices = [{ ...I17, files: [KEPT, SECOND] }]
      return open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
    }
    afterEach(() => {
      DATA.getInvoices = ORIGINAL_INVOICES
    })

    it("shows each, and removes one on Save with its object deleted after the write, the other kept", async () => {
      const sheet = await withFile()
      expect(within(sheet).getAllByText("FatturaPA XML · 7 KB · added 1 Oct")).toHaveLength(2)
      fireEvent.keyDown(within(sheet).getByRole("button", { name: `More actions for ${KEPT.name}` }), { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitem", { name: "Remove File" }))
      expect(removeFile).not.toHaveBeenCalled()
      fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(changeFiles).toHaveBeenCalledTimes(1))
      expect((await changeFiles.mock.results[0].value).after).toEqual([SECOND])
      await waitFor(() => expect(removeFile).toHaveBeenCalledWith(KEPT.path))
      expect(removeFile).toHaveBeenCalledTimes(1)
    })

    it("a save with an edited number and a removed file writes the fields and changes the files, separately", async () => {
      const sheet = await withFile()
      fireEvent.change(within(sheet).getByLabelText("Invoice number"), { target: { value: "17b/2026" } })
      fireEvent.keyDown(within(sheet).getByRole("button", { name: `More actions for ${SECOND.name}` }), { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitem", { name: "Remove File" }))
      fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(updateInvoice).toHaveBeenCalledWith("u1", "i17", expect.objectContaining({ number: "17b/2026" })))
      expect(updateInvoice.mock.calls[0][2]).not.toHaveProperty("files")
      await waitFor(() => expect(changeFiles).toHaveBeenCalledTimes(1))
    })

    it("replaces it: the new object first, the old one gone once the invoice points at the new", async () => {
      const next = pointer("new.xml")
      upload.mockResolvedValue(next)
      const sheet = await withFile()
      fireEvent.keyDown(within(sheet).getByRole("button", { name: `More actions for ${KEPT.name}` }), { key: "Enter" })
      fireEvent.click(await screen.findByRole("menuitem", { name: "Replace File…" }))
      choose(sheet, xml())
      fireEvent.click(within(sheet).getByRole("button", { name: "Save Changes" }))
      await waitFor(() => expect(changeFiles).toHaveBeenCalledTimes(1))
      expect((await changeFiles.mock.results[0].value).after).toEqual([SECOND, next])
      await waitFor(() => expect(removeFile).toHaveBeenCalledWith(KEPT.path))
      expect(removeFile).toHaveBeenCalledTimes(1)
    })
  })
})

describe("invoiceSheetFor", () => {
  const fill = (name: string, swap: Record<string, string> = {}) => {
    const text = Object.entries(swap).reduce((x, [a, b]) => x.replaceAll(a, b), readFileSync(`src/lib/__tests__/fixtures/fattura-pa/${name}`, "utf8"))
    return newFill(new File([text], name), parseFatturaPA(text))
  }
  const data = { clients: DATA.getClients as never, invoices: DATA.getInvoices as Invoice[] }

  it.each([
    ["a received credit note is refused, whatever numbers the company has", fill("stated-rows.xml", { "112/2026": "14/2026", "09999999991": "05544332211" }), { refused: { kind: "credit" } }],
    ["a credit note on another client's invoice has no original", fill("stated-rows.xml", { "112/2026": "9/2026" }), { refused: { kind: "noOriginal" } }],
    ["an invoice from a client is received", fill("standard.xml", { "09999999991": "05544332211", "09999999990": "09999999991" }), { refused: { kind: "received" } }],
  ])("%s", (_, f, expected) => expect(invoiceSheetFor(f, data)).toEqual(expected))

  it("opens a credit note on the invoice its customer holds", () => {
    const f = fill("stated-rows.xml", { "112/2026": "14/2026" })
    expect(invoiceSheetFor(f, data)).toEqual({ state: { kind: "credit", invoiceId: "i14", fill: f } })
  })
})

describe("InvoiceSheet: filled in from an XML", () => {
  // The fixtures' customer, 09999999991, is Lumon Limited; the supplier, 09999999990, is the company.
  const fixture = (name: string, swap: Record<string, string> = {}, as = name) => {
    const text = Object.entries(swap).reduce((x, [from, to]) => x.replaceAll(from, to), readFileSync(`src/lib/__tests__/fixtures/fattura-pa/${name}`, "utf8"))
    return new File([text], as, { type: "application/xml" })
  }
  const dialog = () => screen.getByRole("dialog")
  const drop = (file: File) =>
    fireEvent.change(within(dialog()).getByLabelText("Choose invoice XML"), { target: { files: [file] } })
  const stored = { path: "users/u1/company-files/standard.xml", name: "standard.xml", kind: "xml" as const, size: 4096, uploadedAt: new Date(2026, 9, 1) }

  it("fills the invoice from the file dropped on the band, tags what it filled, and writes nothing before Record Invoice", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    const zone = within(dialog()).getByText("Have the invoice's XML? Drop it here to fill in the form").closest("div[class*=dashed]")!
    fireEvent.drop(zone, { dataTransfer: { files: [fixture("standard.xml")] } })
    expect(await screen.findByText("Filled in from standard.xml")).toBeInTheDocument()
    expect(within(dialog()).getByLabelText("Invoice number")).toHaveValue("112/2026")
    expect(within(dialog()).getByLabelText("Net amount")).toHaveValue(1130)
    expect(within(dialog()).getByLabelText("VAT")).toHaveValue(224.6)
    expect(within(dialog()).getByLabelText("Due date")).toHaveValue("2026-10-30")
    expect(within(dialog()).getByRole("combobox", { name: /Customer/ })).toHaveTextContent("Lumon Limited")
    expect(within(dialog()).getAllByText("From the file")).toHaveLength(5)
    // The file waits in Invoice Files as a picked file: nothing is uploaded or written yet.
    expect(within(dialog()).getByText(/FatturaPA XML · \d+ KB · saved with the invoice/)).toBeInTheDocument()
    expect(upload).not.toHaveBeenCalled()
    expect(createInvoice).not.toHaveBeenCalled()

    upload.mockResolvedValue(stored)
    fireEvent.click(within(dialog()).getByRole("button", { name: "Record Invoice" }))
    await waitFor(() =>
      expect(createInvoice).toHaveBeenCalledWith("u1", {
        clientId: "c1", number: "112/2026", fromMonth: null, yearMonth: "2026-09", amount: 1130, vat: 224.6,
        dueDate: new Date(2026, 9, 30), paidDate: null, files: [stored],
      }),
    )
    expect(upload).toHaveBeenCalledWith("u1", expect.any(File), "standard.xml")
  })

  /** standard.xml holding its one invoice twice. */
  const twoInvoices = () => {
    const x = readFileSync("src/lib/__tests__/fixtures/fattura-pa/standard.xml", "utf8")
    const body = x.slice(x.indexOf("<FatturaElettronicaBody>"), x.lastIndexOf("</FatturaElettronicaBody>") + "</FatturaElettronicaBody>".length)
    return new File([x.replace(body, body + body.replace("<Numero>112/2026", "<Numero>113/2026"))], "two.xml", { type: "application/xml" })
  }

  it("keeps the customer picker on the client the file named, tags it, and keeps the file when another is picked", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml"))
    await screen.findByText("Filled in from standard.xml")
    const picker = within(dialog()).getByRole("combobox", { name: /Customer/ })
    expect(picker).toHaveTextContent("Lumon Limited")
    expect(within(dialog()).getByText("Found by the VAT number in the file, IT09999999991.")).toBeInTheDocument()
    fireEvent.click(picker)
    fireEvent.click(await screen.findByRole("option", { name: /Nordic Retail SRL/ }))
    expect(await within(dialog()).findByText("Filled in from standard.xml")).toBeInTheDocument()
    expect(within(dialog()).getByRole("combobox", { name: /Customer/ })).toHaveTextContent("Nordic Retail SRL")
    expect(within(dialog()).getByText("Picked by you: the file's customer is Cliente Prova S.r.l..")).toBeInTheDocument()
    expect(within(dialog()).getByLabelText("Invoice number")).toHaveValue("112/2026")
  })

  it("says which VAT number matched no customer, under the picker", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml", { "09999999991": "05544332211" }))
    await screen.findByText(/is not one of your customers yet/)
    expect(
      within(dialog()).getByText("No customer has VAT number IT05544332211, the file's Cliente Prova S.r.l.. Pick the customer, or add Cliente Prova S.r.l. in Clients first: nothing is created for you."),
    ).toBeInTheDocument()
  })

  it("says the net amount is the sum of the file's taxable amounts", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml"))
    await screen.findByText("Filled in from standard.xml")
    expect(within(dialog()).getByText(/Before VAT\. The sum of the file's taxable amounts\./)).toBeInTheDocument()
  })

  it("names the button for what it shows, and announces the fill, with focus on it", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    const choose = within(dialog()).getByRole("button", { name: "Select XML File" })
    expect(choose).toHaveTextContent("Select XML File")
    expect(choose).not.toHaveAttribute("aria-label")
    drop(fixture("standard.xml"))
    const status = (await screen.findByText("Filled in from standard.xml")).closest('[role="status"]') as HTMLElement
    expect(status).not.toBeNull()
    await waitFor(() => expect(status).toHaveFocus())
    fireEvent.click(within(dialog()).getByRole("button", { name: "Clear" }))
    await waitFor(() => expect(within(dialog()).getByRole("button", { name: "Select XML File" })).toHaveFocus())
  })

  it("moves focus to a refusal, which is announced", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(new File(["%PDF"], "fattura-12.pdf"))
    const alert = await screen.findByRole("alert")
    await waitFor(() => expect(alert).toContainElement(document.activeElement as HTMLElement))
  })

  it("refuses a file that holds several invoices, says how many, and fills nothing", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(twoInvoices())
    expect(await screen.findByText("This file holds 2 invoices")).toBeInTheDocument()
    expect(within(dialog()).queryByText(/Filled in from/)).toBeNull()
    expect(within(dialog()).queryByLabelText("Invoice number")).toBeNull()
    expect(within(dialog()).queryByRole("link", { name: "Add It as a Cost" })).toBeNull()
  })

  it("refuses a credit note a supplier sent, though the company has an invoice of the same number, and says so", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("stated-rows.xml", { "<IdDocumento>112/2026": "<IdDocumento>14/2026", "09999999991": "05544332211" }))
    expect(await screen.findByText("This is a credit note from a supplier")).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: "Credit Note for 14/2026" })).toBeNull()
    expect(within(dialog()).queryByRole("link", { name: "Add It as a Cost" })).toBeNull()
  })

  it("refuses an integration document, and offers no way to add it as a cost", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml", { "09999999991": "05544332211", "<TipoDocumento>TD01": "<TipoDocumento>TD17" }))
    expect(await screen.findByText("This is an integration document")).toBeInTheDocument()
    expect(within(dialog()).queryByRole("link", { name: "Add It as a Cost" })).toBeNull()
  })

  it("opens no credit note on an invoice another client holds: 9/2026 is Nordic's", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("stated-rows.xml", { "<IdDocumento>112/2026": "<IdDocumento>9/2026" }))
    expect(await screen.findByText("The invoice this credit note corrects is not in the app")).toBeInTheDocument()
    expect(screen.queryByRole("dialog", { name: "Credit Note for 9/2026" })).toBeNull()
  })

  it("words the credit note's original with the date the file gives for it", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("stated-rows.xml", { "<IdDocumento>112/2026": "<IdDocumento>14/2026" }))
    const credit = await screen.findByRole("dialog", { name: "Credit Note for 14/2026" })
    expect(within(credit).getByText("A credit note (TD04) for 14/2026 of 30 Sep 2026: the file names the invoice it corrects.")).toBeInTheDocument()
  })

  it("leaves the date out of that line when the file gives none for the original", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("stated-rows.xml", { "<IdDocumento>112/2026": "<IdDocumento>14/2026", "<Data>2026-09-30</Data>": "" }))
    const credit = await screen.findByRole("dialog", { name: "Credit Note for 14/2026" })
    expect(within(credit).getByText("A credit note (TD04) for 14/2026: the file names the invoice it corrects.")).toBeInTheDocument()
  })

  it("fills nothing from a file dropped under Invoice Files", async () => {
    await open({ kind: "record", clientId: "c1" }, "Record Invoice")
    fireEvent.change(within(dialog()).getByLabelText("Choose invoice file"), { target: { files: [fixture("standard.xml")] } })
    expect(await screen.findByText(/FatturaPA XML · \d+ KB · saved with the invoice/)).toBeInTheDocument()
    expect(within(dialog()).getByLabelText("Invoice number")).toHaveValue("18/2026")
    expect(within(dialog()).queryByText("From the file")).toBeNull()
    expect(within(dialog()).getByText("Have the invoice's XML? Drop it here to fill in the form")).toBeInTheDocument()
  })

  it("asks which way a customer that is no client went, creates nothing, and keeps the file when one is picked", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml", { "09999999991": "05544332211" }))
    expect(await screen.findByText(/The file's customer, Cliente Prova S.r.l., is not one of your customers yet\./)).toBeInTheDocument()
    expect(within(dialog()).queryByLabelText("Invoice number")).toBeNull()
    expect(within(dialog()).getByRole("link", { name: "Add It as a Cost" })).toHaveAttribute("href", "/costs")
    fireEvent.click(within(dialog()).getByRole("combobox", { name: /Customer/ }))
    fireEvent.click(await screen.findByRole("option", { name: /Nordic Retail SRL/ }))
    expect(await screen.findByDisplayValue("112/2026")).toBeInTheDocument()
    expect(within(dialog()).getByText("Filled in from standard.xml")).toBeInTheDocument()
    expect(createInvoice).not.toHaveBeenCalled()
    expect(createClient).not.toHaveBeenCalled()
  })

  it("hands the file to Add Cost from there, for the Costs page to open", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml", { "09999999991": "05544332211" }))
    fireEvent.click(await screen.findByRole("link", { name: "Add It as a Cost" }))
    const handed = takeHandover("cost")
    expect(handed?.file.name).toBe("standard.xml")
    expect(handed?.invoice.number).toBe("112/2026")
    expect(takeHandover("cost")).toBeNull()
  })

  it("says an invoice whose supplier is a client was received, and fills nothing", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml", { "09999999991": "05544332211", "09999999990": "09999999991" }))
    expect(await screen.findByText("This is an invoice you received")).toBeInTheDocument()
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("Studio Esempio S.r.l. sent it to the company: it is a cost, not an invoice you issued. Nothing was filled in.")
    expect(within(dialog()).getByRole("link", { name: "Add It as a Cost" })).toBeInTheDocument()
    expect(within(dialog()).queryByText(/Filled in from/)).toBeNull()
    expect(within(dialog()).queryByLabelText("Invoice number")).toBeNull()
  })

  it("opens a TD04 as the credit note of the invoice it corrects", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("stated-rows.xml", { "<IdDocumento>112/2026": "<IdDocumento>14/2026" }))
    const credit = await screen.findByRole("dialog", { name: "Credit Note for 14/2026" })
    expect(within(credit).getByLabelText("Credit note number")).toHaveValue("NC-7")
    expect(within(credit).getByLabelText("Amount credited")).toHaveValue(208)
    expect(within(credit).getByLabelText("VAT")).toHaveValue(45.76)
    expect(within(credit).getByText(/A credit note \(TD04\) for 14\/2026 of 30 Sep 2026/)).toBeInTheDocument()
  })

  it("opens a refused hand-off on its refusal, not on an empty sheet", async () => {
    const f = fixture("stated-rows.xml", { "09999999991": "05544332211" })
    const fill = newFill(f, parseFatturaPA(await f.text()))
    await open({ kind: "record", clientId: null, refused: fill }, "Record Invoice")
    expect(await screen.findByText("This is a credit note from a supplier")).toBeInTheDocument()
  })

  it("refuses a TD04 whose invoice is not in the app", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("stated-rows.xml"))
    expect(await screen.findByText("The invoice this credit note corrects is not in the app")).toBeInTheDocument()
    expect(within(dialog()).queryByText(/Filled in from/)).toBeNull()
  })

  it("flags a number already recorded as soon as the file fills it, without leaving the field", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml", { "112/2026": "17/2026" }))
    expect(await screen.findByText("17/2026 is already recorded (Lumon Limited, Aug 2026).")).toHaveClass("text-destructive")
    expect(within(dialog()).getByText("Its number, 17/2026, is already in the app: this invoice may be recorded already.")).toBeInTheDocument()
  })

  it.each([
    ["a PDF", new File(["%PDF"], "fattura-12.pdf"), "fattura-12.pdf is a PDF, not a FatturaPA XML"],
    ["a file that is no invoice", new File(["<a/>"], "other.xml"), "other.xml is not a FatturaPA invoice"],
  ])("refuses %s in the viewer's words, and fills nothing", async (_, file, title) => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(file)
    expect(await screen.findByText(title)).toBeInTheDocument()
    expect(within(dialog()).getByRole("button", { name: "Choose Another File" })).toBeInTheDocument()
    expect(within(dialog()).queryByText(/Filled in from/)).toBeNull()
  })

  it("Clear takes the file out and empties what it filled", async () => {
    await open({ kind: "record", clientId: null }, "Record Invoice")
    drop(fixture("standard.xml"))
    await screen.findByText("Filled in from standard.xml")
    fireEvent.click(within(dialog()).getByRole("button", { name: "Clear" }))
    expect(await screen.findByText("Have the invoice's XML? Drop it here to fill in the form")).toBeInTheDocument()
    expect(within(dialog()).queryByLabelText("Invoice number")).toBeNull()
    expect(within(dialog()).queryByText("standard.xml")).toBeNull()
  })
})

it("names the customer and each contract as links, and asks before leaving unsaved edits", async () => {
  const sheet = await open({ kind: "record", clientId: "c1" }, "Record Invoice")
  expect(within(sheet).getByRole("link", { name: "Operator" }).getAttribute("href")).toMatch(/^\/contracts\//)
  const edit = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
  const customer = within(edit).getAllByRole("link").find((a) => a.getAttribute("href")!.startsWith("/clients/"))!
  type(within(edit).getByLabelText("Net amount"), "1")
  expect(fireEvent.click(customer)).toBe(false)
  expect(await screen.findByRole("alertdialog", { name: "Discard Changes" })).toBeInTheDocument()
})

it("closes when a name is followed with nothing to discard", async () => {
  const sheet = await open({ kind: "edit", invoiceId: "i17" }, "Invoice 17/2026")
  fireEvent.click(within(sheet).getAllByRole("link").find((a) => a.getAttribute("href")!.startsWith("/clients/"))!)
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
})
