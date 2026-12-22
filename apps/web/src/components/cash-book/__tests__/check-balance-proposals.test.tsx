/**
 * Check Balance proposing the record a bank line pays. Made-up company and lines; the matching itself is
 * lib/__tests__/cash-book-recurring.test.ts, this checks what the dialog shows and what it hands to Add Movement.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CheckBalanceDialog } from "../check-balance-dialog"

import type { OpenItems } from "@/lib/cash-book-recurring"
import type { CompanyAccount, CompanyExpense, Invoice } from "@/types"

vi.mock("@/lib/backend", () => ({ getBackend: () => ({ db: {} }) }))

const at = new Date(2026, 4, 1)
const d = (day: string) => new Date(`${day}T00:00:00`)
const MAIN: CompanyAccount = {
  id: "main", userId: "u1", name: "Main Account", openingBalance: 0, openingDate: d("2026-11-01"), statementBalance: null,
  statementDate: null, importRef: null, createdAt: at, updatedAt: at,
}
const invoice = (o: Partial<Invoice> & Pick<Invoice, "id" | "number" | "amount" | "vat">): Invoice => ({
  userId: "u1", clientId: "nordwind", engagementId: null, fromMonth: null, yearMonth: "2026-11", dueDate: null,
  paidDate: null, paidAccountId: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const expense = (o: Partial<CompanyExpense> & Pick<CompanyExpense, "id" | "amount">): CompanyExpense => ({
  userId: "u1", description: "Cost", category: "other", date: d("2026-11-05"), isRecurring: false, recurrenceMonths: null,
  notes: null, accountId: null, paidByOwner: false, vat: null, documentRef: null, project: null, recurringExpenseId: null,
  dateEstimated: false, importRef: null, collaboratorId: null, engagementId: null, forMonth: null, files: [], createdAt: at, updatedAt: at, ...o,
})
const CLIENTS = [{ id: "nordwind", name: "Nordwind Retail S.p.A." }, { id: "rossi", name: "Rossi Consulting Srl" }]
const open = (o: Partial<OpenItems>): OpenItems => ({ invoices: [], expenses: [], movements: [], clients: CLIENTS, engagements: [], ...o })

const ntry = (amt: number, dt: string, info: string) =>
  `<Ntry><Amt Ccy="EUR">${Math.abs(amt).toFixed(2)}</Amt><CdtDbtInd>${amt < 0 ? "DBIT" : "CRDT"}</CdtDbtInd><BookgDt><Dt>${dt}</Dt></BookgDt><NtryDtls><TxDtls><RmtInf><Ustrd>${info}</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`
const bal = (cd: string, amt: number, dt: string) =>
  `<Bal><Tp><CdOrPrtry><Cd>${cd}</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">${amt.toFixed(2)}</Amt><CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>${dt}</Dt></Dt></Bal>`
const statement = (lines: [string, number, string][]) =>
  new File(
    [`<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt><Stmt>${bal("OPBD", 0, "2026-12-01")}${bal("CLBD", lines.reduce((s, l) => s + l[1], 0), "2026-12-18")}${lines.map(([dt, a, i]) => ntry(a, dt, i)).join("")}</Stmt></BkToCstmrStmt></Document>`],
    "statement.xml",
    { type: "application/xml" },
  )

afterEach(cleanup)

async function load(lines: [string, number, string][], items: OpenItems) {
  const onAddLine = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CheckBalanceDialog userId="u1" open onOpenChange={() => {}} accounts={[MAIN]} counted={[]} openItems={items} onAddLine={onAddLine} />
    </QueryClientProvider>,
  )
  fireEvent.change(screen.getByLabelText("Bank Statement", { selector: "input" }), { target: { files: [statement(lines)] } })
  await screen.findByText(/differ/)
  return onAddLine
}
const lineOf = (day: string) => screen.getByRole("list", { name: `Bank lines, ${day}` })

describe("Check Balance proposals", () => {
  it("names the invoice a client's payment settles on the button, says why, and hands it over with the bank day, account and amount", async () => {
    const onAddLine = await load(
      [["2026-12-03", 3050, "BONIFICO DA NORDWIND RETAIL S.P.A. SALDO FATT. 41/2026"]],
      open({ invoices: [invoice({ id: "i41", number: "41/2026", amount: 2500, vat: 550 })] }),
    )
    const line = within(lineOf("03/12/2026"))
    expect(line.queryByRole("button", { name: "Add to Cash Book" })).not.toBeInTheDocument()
    expect(screen.getByText(/Invoice 41\/2026 to Nordwind Retail S\.p\.A\., €3,050\.00 incl\. VAT: its number is in the bank's description\./)).toBeInTheDocument()
    fireEvent.click(line.getByRole("button", { name: "Mark 41/2026 Paid" }))
    expect(onAddLine).toHaveBeenCalledTimes(1)
    expect(onAddLine.mock.calls[0][0]).toMatchObject({
      direction: "in", bankLine: true, amount: 3050, date: "2026-12-03", accountId: "main",
      description: "BONIFICO DA NORDWIND RETAIL S.P.A. SALDO FATT. 41/2026",
      pays: { type: "invoice", invoiceId: "i41" },
    })
  })

  it("names a supplier invoice and a recurring cost for money out", async () => {
    const onAddLine = await load(
      [["2026-12-09", -36.6, "ADDEBITO SDD FIBRANET"], ["2026-12-11", -1354.6, "BONIFICO FT 245/A"]],
      open({
        expenses: [
          expense({ id: "fibre", description: "Fibre Internet", amount: 30, vat: 6.6, isRecurring: true, recurrenceMonths: 1, date: d("2026-01-09") }),
          expense({ id: "bill", description: "Verdi Grafica Srl", amount: 1110, vat: 244.6, documentRef: "245/A" }),
        ],
      }),
    )
    fireEvent.click(within(lineOf("09/12/2026")).getByRole("button", { name: "Record Fibre Internet Payment" }))
    expect(onAddLine.mock.calls[0][0]).toMatchObject({ direction: "out", amount: 36.6, date: "2026-12-09", pays: { type: "cost", estimateId: "fibre" } })
    fireEvent.click(within(lineOf("11/12/2026")).getByRole("button", { name: "Pay 245/A" }))
    expect(onAddLine.mock.calls[1][0]).toMatchObject({ direction: "out", amount: 1354.6, date: "2026-12-11", pays: { type: "supplier_payment", expenseId: "bill" } })
  })

  it("lists the other candidates and Add to Cash Book under the arrow, and picks one from it", async () => {
    const onAddLine = await load(
      [["2026-12-03", 3050, "BONIFICO DA NORDWIND RETAIL S.P.A. SALDO FATT. 41/2026"]],
      open({
        invoices: [
          invoice({ id: "i39", number: "39/2026", clientId: "rossi", amount: 2500, vat: 550 }),
          invoice({ id: "i41", number: "41/2026", amount: 2500, vat: 550 }),
        ],
      }),
    )
    expect(within(lineOf("03/12/2026")).getByRole("button", { name: "Mark 41/2026 Paid" })).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole("button", { name: "More choices for the €3,050.00 line of 03/12/2026" }), { key: "Enter" })
    const menu = await screen.findByRole("menu")
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Mark 41/2026 PaidNordwind Retail S.p.A. · €3,050.00",
      "Mark 39/2026 PaidRossi Consulting Srl · €3,050.00",
      "Add to Cash BookAny type, filled in with the day, the amount and the description, as today",
    ])
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Mark 39\/2026 Paid/ }))
    expect(onAddLine.mock.calls[0][0]).toMatchObject({ pays: { type: "invoice", invoiceId: "i39" } })
  })

  it("guesses nothing between equal invoices none of which the description names: the button opens the list", async () => {
    const onAddLine = await load(
      [["2026-12-03", 3050, "BONIFICO"]],
      open({
        invoices: [
          invoice({ id: "i39", number: "39/2026", clientId: "rossi", amount: 2500, vat: 550 }),
          invoice({ id: "i41", number: "41/2026", amount: 2500, vat: 550 }),
        ],
      }),
    )
    expect(screen.getByText("2 records could be this line, and the bank's description names none of them.")).toBeInTheDocument()
    fireEvent.click(within(lineOf("03/12/2026")).getByRole("button", { name: "Choose What It Pays" }))
    expect(await screen.findAllByRole("menuitem")).toHaveLength(3)
    expect(onAddLine).not.toHaveBeenCalled()
  })

  it("keeps Add to Cash Book, as it was, for a line nothing matches", async () => {
    const onAddLine = await load([["2026-12-15", -2.5, "COMMISSIONI SU BONIFICO"]], open({}))
    expect(screen.getByText("No owed supplier invoice or recurring cost of €2.50.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /More choices/ })).not.toBeInTheDocument()
    fireEvent.click(within(lineOf("15/12/2026")).getByRole("button", { name: "Add to Cash Book" }))
    expect(onAddLine.mock.calls[0][0]).toEqual({
      direction: "out", bankLine: true, amount: 2.5, date: "2026-12-15", description: "COMMISSIONI SU BONIFICO", accountId: "main",
    })
  })

  it("says an invoice a few euros short will be booked with a bank fee", async () => {
    await load([["2026-12-17", 1215, "BONIFICO DA ROSSI CONSULTING SRL"]], open({ invoices: [invoice({ id: "i38", number: "38/2026", clientId: "rossi", amount: 1000, vat: 220 })] }))
    expect(screen.getByText(/€5\.00 short, which Mark Paid books as a bank fee\. The client's name is in the description\./)).toBeInTheDocument()
    await waitFor(() => expect(within(lineOf("17/12/2026")).getByRole("button", { name: "Mark 38/2026 Paid" })).toBeInTheDocument())
  })
})
