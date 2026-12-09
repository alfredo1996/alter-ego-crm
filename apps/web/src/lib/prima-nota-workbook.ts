import { isoDate } from "@alter-ego/kernel/dates"
import { paymentDescription } from "@alter-ego/rent/rent"
import { addMonths, parse } from "date-fns"

import { balancesAt, costDescription, kindLabel, monthEnd, round2, splitRows, supplierDocuments, transferDescription } from "@/lib/cash-book"
import { bankFeeNumbers, defaultCost, defaultMovement, isDefaultLoan } from "@/lib/default-description"
import { docKey } from "@/lib/invoice-files-zip"
import { invoiceTotal } from "@/lib/invoices"
import { ADDED_HEADS, CATEGORY, DESCRIPTION, HEAD, MONTHS, MOVEMENT, NOTE, SALDO, TYPE, monthWord, periodWord } from "@/lib/prima-nota-workbook-labels"
import { colLetter } from "@/lib/prima-nota-workbook-model"
import { verificaSheet } from "@/lib/prima-nota-workbook-verifica"

import type { CashRow } from "@/lib/cash-book"
import type { Cell, SheetModel } from "@/lib/prima-nota-workbook-model"
import type { CompanyAccount, CompanyExpense, CompanyLoan, CompanyMovement, Invoice, InvoiceFile } from "@/types"

export type WorkbookData = {
  accounts: CompanyAccount[]
  rows: CashRow[]
  invoices: Invoice[]
  expenses: CompanyExpense[]
  loans: CompanyLoan[]
  movements: CompanyMovement[]
  /** Whose name a collaborator's cost carries in Note. */
  collaborators?: { id: string; name: string }[]
}

export type WorkbookOptions = {
  /** "yyyy-MM-dd": widened to whole months of `to`'s year. */
  from: string
  to: string
  /** One account, or null for all. */
  accountId: string | null
  /** The invoice's client; null when the app cannot name it (the workbook then says so, in Italian). */
  customerOf: (invoice: Invoice) => string | null
  /** Where each document's files sit in the package zip (zipPaths); null = no zip, names without links. */
  paths: Map<string, string[]> | null
  /** "yyyy-MM-dd": the generation day, written at the foot of Verifica. */
  today: string
}

/** One row of a month sheet, before it is laid out in columns. */
type Line = {
  day: string
  /** Within a day: opening rows, then money rows, then documents. */
  rank: -1 | 0 | 1
  description: string
  invoice: string | null
  /** Signed money by account id: one leg is a money row, two a transfer. */
  legs: [string, number][]
  credit?: number
  debit?: number
  notes: (string | null | undefined | false)[]
  /** The cost centre an X goes under. */
  centre: string | null
  type: string
  vat: number
  files?: InvoiceFile[]
  doc?: string
}

const utc = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))))
const label = (day: string) => day.split("-").reverse().join("/")
const text = (s: string | null | undefined) => (s ?? "").trim()


/** A cost's description: what the owner typed, or the workbook's words where it is blank or the app's own default. */
function costText(e: CompanyExpense, refund: boolean): string {
  const typed = text(e.description)
  // The bank fee the app books on a paid invoice names its invoice in the language it was saved in: the workbook says it in its own words.
  const fee = bankFeeNumbers(typed)
  if (fee) return DESCRIPTION.bankFeeOnInvoice(fee.join(", "))
  if (typed && typed !== costDescription(e.category, false) && typed !== costDescription(e.category, true)) return typed
  return defaultCost("it", e.category, refund)
}

/** The collaborator's name opens a cost's notes, as a movement's counterparty does. */
const collaboratorOf = (data: WorkbookData, e: CompanyExpense) => data.collaborators?.find((c) => c.id === e.collaboratorId)?.name

function expenseLine(e: CompanyExpense, r: CashRow, data: WorkbookData): Line {
  const out = r.delta < 0
  return {
    day: r.day,
    rank: 0,
    description: costText(e, !out),
    invoice: e.documentRef,
    legs: [[r.accountId, r.delta]],
    notes: [collaboratorOf(data, e), e.notes, e.dateEstimated && NOTE.estimated, e.files.length === 0 && NOTE.noFile],
    centre: out ? text(e.project) || null : null,
    type: `${out ? TYPE.cost : TYPE.costRefund}: ${CATEGORY[e.category]}`,
    vat: r.vat,
    files: e.files,
    doc: docKey({ kind: "cost", id: e.id }),
  }
}

/** The money rows the Cash Book counts in the period, a transfer's two legs as one. */
function moneyLines(data: WorkbookData, counted: CashRow[], opts: WorkbookOptions): Line[] {
  const invoice = new Map(data.invoices.map((i) => [i.id, i]))
  const expense = new Map(data.expenses.map((e) => [e.id, e]))
  const movement = new Map(data.movements.map((m) => [m.id, m]))
  const lines: Line[] = []
  const legs = new Map<string, Line>()
  for (const r of counted) {
    const i = r.source === "invoice" ? invoice.get(r.sourceId) : undefined
    const e = r.source === "expense" ? expense.get(r.sourceId) : undefined
    const m = r.source === "movement" ? movement.get(r.sourceId) : undefined
    const base = { day: r.day, rank: 0 as const, legs: [[r.accountId, r.delta]] as [string, number][], centre: null, vat: 0 }
    const accountName = (id: string | null) => data.accounts.find((a) => a.id === id)?.name ?? ""
    if (i) {
      const client = opts.customerOf(i) ?? DESCRIPTION.unknownClient
      const into = r.delta > 0
      lines.push({
        ...base,
        description: into ? DESCRIPTION.receipt(i.number, client) : DESCRIPTION.refund(i.number, client),
        invoice: i.number,
        notes: [],
        vat: Math.abs(r.vat),
        type: into ? TYPE.receipt : TYPE.refund,
      })
    } else if (e) lines.push(expenseLine(e, r, data))
    else if (r.source === "loan") {
      const into = r.delta > 0
      lines.push({
        ...base,
        description: !text(r.description) || isDefaultLoan(text(r.description), into ? "in" : "out") ? (into ? DESCRIPTION.loanIn : DESCRIPTION.loanOut) : text(r.description),
        invoice: null,
        notes: [r.notes, r.dateEstimated && NOTE.estimated],
        type: into ? TYPE.loanIn : TYPE.loanOut,
      })
    } else if (m) {
      const kind = MOVEMENT[m.kind][r.delta > 0 ? "in" : "out"]
      const bill = m.kind === "supplier_payment" ? expense.get(m.expenseId ?? "") : undefined
      const typed = text(m.description)
      // What the dialog saves when the owner types none is the app's English: the workbook says it in its own words.
      const transfer = m.kind === "transfer"
      const isDefault = !typed || typed === kindLabel(m.kind, m.direction) || typed === defaultMovement("it", m.kind, m.direction) || (transfer && typed === transferDescription(accountName(m.toAccountId) || "the account"))
      // Record Payment saves the description in the language in use (a room may follow after ", "): the workbook knows both.
      const prefixes = m.rentMonth && m.rentPart ? (["en", "it"] as const).map((lang) => paymentDescription(m.rentPart!, m.rentMonth!, null, lang)) : []
      const rent = prefixes.some((prefix) => typed === prefix || typed.startsWith(`${prefix}, `)) && m.rentPart && m.rentMonth ? DESCRIPTION.rentPayment(m.rentPart, monthWord(m.rentMonth), text(m.counterparty) || null) : null
      const line: Line = {
        ...base,
        // A payment keeps its supplier's words, so the workbook links it to the invoice it pays.
        description: bill && isDefault ? bill.description : transfer && isDefault ? DESCRIPTION.transferBetween(accountName(m.accountId), accountName(m.toAccountId)) : rent ?? (isDefault ? kind : typed),
        invoice: bill?.documentRef ?? m.documentRef,
        notes: [m.counterparty, m.notes, bill?.documentRef && NOTE.paysBill(bill.documentRef), m.dateEstimated && NOTE.estimated],
        type: kind,
      }
      const other = m.kind === "transfer" ? legs.get(m.id) : undefined
      if (other) other.legs.push(line.legs[0])
      else {
        lines.push(line)
        if (m.kind === "transfer") legs.set(m.id, line)
      }
    }
  }
  return lines
}

/** The rows that move no money: invoices issued, supplier invoices owed, costs on the owner's card. */
function documentLines(data: WorkbookData, from: string, to: string, opts: WorkbookOptions): Line[] {
  const lines: Line[] = []
  const inRange = (day: string) => day >= from && day <= to
  if (opts.accountId === null) {
    for (const i of data.invoices) {
      const day = monthEnd(i.yearMonth)
      if (!inRange(day)) continue
      const credit = i.amount < 0
      const client = opts.customerOf(i) ?? DESCRIPTION.unknownClient
      const paid = i.paidDate ? NOTE.paidOn(label(isoDate(i.paidDate))) : NOTE.unpaid
      lines.push({
        day,
        rank: 1,
        description: credit ? DESCRIPTION.credit(i.number, client) : DESCRIPTION.issued(i.number, client),
        invoice: i.number,
        legs: [],
        [credit ? "credit" : "debit"]: round2(Math.abs(invoiceTotal(i))),
        notes: [NOTE.accrual(periodWord(i.fromMonth, i.yearMonth)), !credit && paid, i.files.length === 0 && NOTE.noFile],
        centre: null,
        type: credit ? TYPE.credit : TYPE.issued,
        vat: Math.abs(i.vat),
        files: i.files,
        doc: docKey({ kind: "invoice", id: i.id }),
      })
    }
    const bills = supplierDocuments(data.expenses, data.movements.filter((m) => isoDate(m.date) <= to))
    const owed = new Map(bills.docs.map((b) => [b.expense.id, b]))
    for (const e of data.expenses) {
      const day = isoDate(e.date)
      if (e.isRecurring || e.accountId !== null || !inRange(day)) continue
      const card = e.paidByOwner
      const bill = owed.get(e.id)
      // A cost with no account, not on the card and no document still owes its money: a row of its own. A credit from a supplier goes in Credito.
      const credit = !card && !bill && e.amount < 0
      const last = data.movements.filter((m) => m.expenseId === e.id && isoDate(m.date) <= to).map((m) => isoDate(m.date)).sort().at(-1)
      lines.push({
        day,
        rank: 1,
        description: card ? DESCRIPTION.ownerCard(costText(e, false)) : costText(e, credit),
        invoice: e.documentRef,
        legs: [],
        [credit ? "credit" : "debit"]: round2(Math.abs(e.amount + (e.vat ?? 0))),
        notes: [collaboratorOf(data, e), e.notes, card && NOTE.ownerCard, !card && (bill ? (bill.owed === 0 && last ? NOTE.billPaidOn(label(last)) : NOTE.toPay) : credit ? NOTE.unpaid : NOTE.toPay), e.dateEstimated && NOTE.estimated, e.files.length === 0 && NOTE.noFile],
        centre: credit ? null : text(e.project) || null,
        type: card ? TYPE.ownerCard : bill ? TYPE.bill : `${credit ? TYPE.costRefund : TYPE.cost}: ${CATEGORY[e.category]}`,
        vat: Math.abs(e.vat ?? 0),
        files: e.files,
        doc: docKey({ kind: "cost", id: e.id }),
      })
    }
  }
  return lines
}

/** An account's balance where the period starts, as a row: the Cash Book's own opening or the carried balance. */
function openingLines(accounts: CompanyAccount[], counted: CashRow[], from: string): Line[] {
  const before = monthEnd(isoDate(addMonths(parse(from, "yyyy-MM-dd", new Date()), -1)).slice(0, 7))
  return accounts.flatMap((a): Line[] => {
    const opened = isoDate(a.openingDate)
    const balance = opened >= from ? a.openingBalance : (balancesAt([a], counted, before).get(a.id) ?? 0)
    if (balance === 0) return []
    return [{ day: opened >= from ? opened : from, rank: -1, description: DESCRIPTION.opening(a.name), invoice: null, legs: [[a.id, balance]], notes: [], centre: null, type: TYPE.opening, vat: 0 }]
  })
}

const num = (n: number, fmt: "money" | "int" = "money"): Cell => (n === 0 ? null : { v: round2(n), fmt })

/** The prima nota workbook as a sheet model: Saldo, one sheet per month, Verifica. */
export function buildWorkbook(data: WorkbookData, opts: WorkbookOptions): { sheets: SheetModel[]; rows: number } {
  const year = opts.to.slice(0, 4)
  const from = `${opts.from.slice(0, 4) === year ? opts.from.slice(0, 7) : `${year}-01`}-01`
  const to = monthEnd(opts.to.slice(0, 7))
  const months: string[] = []
  for (let ym = from.slice(0, 7); ym <= to.slice(0, 7); ym = `${year}-${String(Number(ym.slice(5)) + 1).padStart(2, "0")}`) months.push(ym)

  const scope = data.accounts.filter((a) => (opts.accountId === null || a.id === opts.accountId) && isoDate(a.openingDate) <= to)
  // One column pair per account, named uniquely: two banks with one name, or an account called "di Cassa", must not share a column.
  const name = new Map<string, string>()
  const taken = new Set([HEAD.cashIn, HEAD.cashOut])
  for (const a of scope) {
    let shown = a.name
    for (let k = 2; taken.has(HEAD.accountIn(shown)) || taken.has(HEAD.accountOut(shown)); k++) shown = `${a.name} (${k})`
    taken.add(HEAD.accountIn(shown)).add(HEAD.accountOut(shown))
    name.set(a.id, shown)
  }
  const split = splitRows(data.accounts, data.rows)
  const everyCounted = split.counted.filter((r) => name.has(r.accountId))
  const counted = everyCounted.filter((r) => r.day >= from && r.day <= to)
  // Rows the balances never count stay visible, with no money in any column.
  const chosen = new Set(data.accounts.filter((a) => opts.accountId === null || a.id === opts.accountId).map((a) => a.id))
  const stray: [CashRow, string][] = [
    ...split.beforeOpening.filter((r) => chosen.has(r.accountId)).map((r): [CashRow, string] => [r, NOTE.beforeOpening]),
    ...(opts.accountId === null ? split.unassigned.map((r): [CashRow, string] => [r, NOTE.unknownAccount]) : []),
  ].filter(([r]) => r.day >= from && r.day <= to)
  const euro = new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const strayLines = stray.flatMap(([r, why]) =>
    moneyLines(data, [r], opts).map((l): Line => ({ ...l, legs: [], notes: [(r.delta > 0 ? NOTE.amountIn : NOTE.amountOut)(euro.format(Math.abs(r.delta))), why, ...l.notes] })),
  )
  const lines = [...openingLines(scope, everyCounted, from), ...moneyLines(data, counted, opts), ...strayLines, ...documentLines(data, from, to, opts)]
  // Stable: a day's rows keep the Cash Book's order.
  lines.sort((a, b) => a.day.localeCompare(b.day) || a.rank - b.rank)

  const centres = [...new Set(lines.flatMap((l) => (l.centre ? [l.centre] : [])))].sort()
  const headers = [
    HEAD.number, HEAD.date, HEAD.description, HEAD.invoice, HEAD.cashIn, HEAD.cashOut,
    ...scope.flatMap((a) => [HEAD.accountIn(name.get(a.id)!), HEAD.accountOut(name.get(a.id)!)]),
    HEAD.credit, HEAD.debit, HEAD.notes, ...centres.map(HEAD.centre), HEAD.type, HEAD.vat, HEAD.document,
  ]
  const at = (h: string) => headers.indexOf(h)
  const letter = (h: string) => colLetter(at(h) + 1)

  let number = 0
  const sheets: SheetModel[] = months.map((ym) => {
    const rows: Cell[][] = [headers.map((h): Cell => ({ v: h, style: ADDED_HEADS.has(h) ? "added" : "head" }))]
    for (const l of lines.filter((x) => x.day.slice(0, 7) === ym)) {
      const row: Cell[] = headers.map(() => null)
      const set = (h: string, c: Cell) => (row[at(h)] = c)
      const cash = l.legs.length === 1 ? l.legs[0][1] : 0
      set(HEAD.number, { v: ++number, fmt: "int" })
      set(HEAD.date, { v: utc(l.day), fmt: "date" })
      set(HEAD.description, l.description)
      set(HEAD.invoice, text(l.invoice) || null)
      set(cash > 0 ? HEAD.cashIn : HEAD.cashOut, num(Math.abs(cash)))
      for (const [id, amount] of l.legs) set((amount > 0 ? HEAD.accountIn : HEAD.accountOut)(name.get(id)!), num(Math.abs(amount)))
      set(HEAD.credit, num(l.credit ?? 0))
      set(HEAD.debit, num(l.debit ?? 0))
      set(HEAD.notes, l.notes.filter(Boolean).join("; ") || null)
      if (l.centre) set(HEAD.centre(l.centre), "X")
      set(HEAD.type, l.type)
      set(HEAD.vat, num(l.vat))
      const files = l.files ?? []
      if (files.length > 0) {
        const shown = `${files[0].name}${files.length > 1 ? ` (+${files.length - 1})` : ""}`
        const path = l.doc ? opts.paths?.get(l.doc)?.[0] : undefined
        set(HEAD.document, path ? { v: shown, link: path } : shown)
      }
      rows.push(row)
    }
    const widths = headers.map((h) => (h === HEAD.number ? 11 : h === HEAD.date ? 11 : h === HEAD.description ? 40 : h === HEAD.invoice ? 12 : h === HEAD.notes ? 46 : h === HEAD.type ? 30 : h === HEAD.document ? 30 : h.startsWith("Spesa per") ? 13 : 12))
    return { name: MONTHS[Number(ym.slice(5)) - 1], rows, widths, freeze: { rows: 1, columns: 3 } }
  })

  const checkDay = (a: CompanyAccount) => (a.statementBalance !== null && a.statementDate && isoDate(a.statementDate) <= to ? isoDate(a.statementDate) : null)
  const saldo: SheetModel = {
    name: SALDO.sheet,
    rows: [
      [SALDO.account, SALDO.date, SALDO.balance].map((h): Cell => ({ v: h, style: "head" })),
      ...scope.map((a): Cell[] => [name.get(a.id)!, checkDay(a) ? { v: utc(checkDay(a)!), fmt: "date" } : null, checkDay(a) ? { v: a.statementBalance, fmt: "money" } : null]),
    ],
    widths: [16, 13, 14],
  }
  const verifica = verificaSheet({
    year,
    months,
    monthNames: sheets.map((s) => s.name),
    accounts: scope.map((a) => ({ name: name.get(a.id)!, inCol: letter(HEAD.accountIn(name.get(a.id)!)), outCol: letter(HEAD.accountOut(name.get(a.id)!)), statementDay: checkDay(a) })),
    cashInCol: letter(HEAD.cashIn),
    cashOutCol: letter(HEAD.cashOut),
    dateCol: letter(HEAD.date),
    today: opts.today,
  })
  return { sheets: [saldo, ...sheets, verifica], rows: number }
}

/** "Prime Note 2026.xlsx", or the months when the period is not a whole year. */
export function workbookFileName(range: { from: string; to: string }): string {
  const whole = range.from.slice(5) === "01-01" && range.to.slice(5) === "12-31" && range.from.slice(0, 4) === range.to.slice(0, 4)
  const [a, b] = [range.from.slice(0, 7), range.to.slice(0, 7)]
  return `Prime Note ${whole ? range.from.slice(0, 4) : a === b ? a : `${a} ${b}`}.xlsx`
}
