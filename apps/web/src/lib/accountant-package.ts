import { isoDate } from "@alter-ego/kernel/dates"

import { monthEnd } from "@/lib/cash-book"
import { filesInPeriod } from "@/lib/invoice-files"
import { zipInvoiceFiles, zipPaths } from "@/lib/invoice-files-zip"
import { buildWorkbook, workbookFileName } from "@/lib/prima-nota-workbook"
import { workbookBytes } from "@/lib/prima-nota-workbook-write"

import type { CashRow } from "@/lib/cash-book"
import type { CompanyAccount, CompanyExpense, CompanyLoan, CompanyMovement, Invoice, InvoiceFile } from "@/types"

type Data = {
  accounts: CompanyAccount[]
  rows: CashRow[]
  invoices: Invoice[]
  expenses: CompanyExpense[]
  loans: CompanyLoan[]
  movements: CompanyMovement[]
  collaborators?: { id: string; name: string }[]
}

/** Whole months, "yyyy-MM-dd" both included, and the account (null = all). */
export type PackageSelection = { from: string; to: string; accountId: string | null }

/** The first and last day of quarter `q` (1 to 4) of `year`. */
export function quarterBounds(year: string, q: number): { from: string; to: string } {
  const first = `${year}-${String((q - 1) * 3 + 1).padStart(2, "0")}`
  return { from: `${first}-01`, to: monthEnd(`${year}-${String(q * 3).padStart(2, "0")}`) }
}

/** "2026-10", "2026-Q3" or "2026": the whole months a period spans. */
export function packagePeriod(p: { from: string; to: string }): string {
  const year = p.from.slice(0, 4)
  if (p.from === `${year}-01-01` && p.to === `${year}-12-31`) return year
  const q = Math.floor((Number(p.from.slice(5, 7)) - 1) / 3) + 1
  const bounds = quarterBounds(year, q)
  if (p.from === bounds.from && p.to === bounds.to) return `${year}-Q${q}`
  return p.from.slice(0, 7)
}

export const packageFileName = (p: { from: string; to: string }) => `${packagePeriod(p)}-accountant-package.zip`

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * The workbook's months in a package: the year to date, from January (or the first month an
 * account is open) to the selection's last month. The accountant's file grows month by month.
 */
export function packageWorkbookRange(
  accounts: CompanyAccount[],
  sel: PackageSelection,
  /** Documents sit in the month they accrue or fall due, whatever the accounts' opening: the sheets start at the earliest. */
  docs: Pick<Data, "invoices" | "expenses"> = { invoices: [], expenses: [] },
): { from: string; to: string } {
  const year = sel.to.slice(0, 4)
  const last = sel.to.slice(0, 7)
  const opened = accounts.map((a) => isoDate(a.openingDate).slice(0, 7)).sort()[0]
  const documents = [...docs.invoices.map((i) => i.yearMonth), ...docs.expenses.flatMap((e) => (!e.isRecurring && e.accountId === null ? [isoDate(e.date).slice(0, 7)] : []))]
  const first = [opened && opened.slice(0, 4) === year && opened > `${year}-01` ? opened : `${year}-01`, ...documents.filter((m) => m.slice(0, 4) === year)].sort()[0]
  // Before every account opened there is no month to start from: the month asked for alone, never an inverted range.
  const start = first > last ? last : first
  return { from: `${start}-01`, to: sel.to }
}

const workbookOptions = (data: Data, sel: PackageSelection, customerOf: (i: Invoice) => string | null, paths: Map<string, string[]> | null, today: string) => ({
  ...packageWorkbookRange(data.accounts, sel, data),
  accountId: sel.accountId,
  customerOf,
  paths,
  today,
})

/** The workbook alone, for exactly `range` (the Export dialog's months, or Month End's year to date), with no zip. */
export async function buildPrimaNota(
  data: Data,
  range: PackageSelection,
  customerOf: (i: Invoice) => string | null,
  today = isoDate(new Date()),
  /** What the file is named for, when that is not `range` (Month End names its year to date by the year). */
  named: { from: string; to: string } = range,
) {
  const book = buildWorkbook(data, { ...range, customerOf, paths: null, today })
  return { bytes: await workbookBytes(book.sheets), name: workbookFileName(named), rows: book.rows }
}

/** What the dialog's status line counts, without loading a file. */
export function packageSummary(data: Data, sel: PackageSelection, customerOf: (i: Invoice) => string | null) {
  const docs = filesInPeriod(data, sel, customerOf)
  const bare = docs.filter((d) => d.files.length === 0)
  return {
    rows: buildWorkbook(data, workbookOptions(data, sel, customerOf, null, sel.to)).rows,
    // Files, not records: a cost can carry several.
    files: docs.reduce((n, d) => n + d.files.length, 0),
    costsWithout: bare.filter((d) => d.kind === "cost").length,
    invoicesWithout: bare.filter((d) => d.kind === "invoice").length,
  }
}

/** The zip: the prima nota workbook, `costs/` and `invoices/`. `load` fetches one file's bytes. */
export async function buildPackage(
  data: Data,
  sel: PackageSelection,
  customerOf: (i: Invoice) => string | null,
  load: (file: InvoiceFile) => Promise<Uint8Array>,
  today = isoDate(new Date()),
) {
  // The zip holds the selection's files; the workbook, the year to date. Earlier months' Documento
  // cells name their file without a link: it went in an earlier package. One naming serves both: zipPaths.
  const docs = filesInPeriod(data, sel, customerOf)
  const book = buildWorkbook(data, workbookOptions(data, sel, customerOf, zipPaths(docs), today))
  const year = sel.to.slice(0, 4)
  const workbook = await workbookBytes(book.sheets)
  const zip = await zipInvoiceFiles(docs, load, { [workbookFileName({ from: `${year}-01-01`, to: `${year}-12-31` })]: workbook })
  return { ...zip, name: packageFileName(sel), rows: book.rows }
}
