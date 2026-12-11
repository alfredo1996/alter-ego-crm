import { getServerDb } from "@/lib/backend/server-db"
import { INVOICE_FILE_MAX_BYTES } from "@/lib/invoice-files"
import { TOKEN_PATTERN, uploadIdOf } from "@/lib/uploads"

import type { InvoiceFileKind } from "@/types"

/** What /upload/<token> shows. Plain data: it crosses from the server page to the client component. */
export type UploadPageState =
  | { state: "invalid" }
  | {
      state: "ready"
      target: "cost" | "invoice"
      /** A cost's description or an invoice's number. */
      label: string
      /** Net of VAT, as the Costs table and the invoices show it. */
      amount: number
      vat: number
      /** ISO day of a cost; for an invoice the first day of its month. */
      date: string
      name: string
      kind: InvoiceFileKind
      maxBytes: number
      /** What create_upload_url was told the file weighs; null when it was not. */
      declaredSize: number | null
      /** The file already arrived (a reload after the PUT): the page shows that, not a picker. */
      received: boolean
      minutesLeft: number
    }

/**
 * The page's view of a link. A read only: the status moves at the PUT and at complete_upload, never here.
 * Expired, used, unknown and malformed links, and a row that is gone, all read as `invalid`.
 */
export async function uploadPageState(token: string, now: Date = new Date()): Promise<UploadPageState> {
  const invalid = { state: "invalid" } as const
  if (!TOKEN_PATTERN.test(token)) return invalid
  const db = getServerDb()
  const upload = await db.getUpload(uploadIdOf(token))
  if (!upload || (upload.status !== "pending" && upload.status !== "received") || upload.expiresAt <= now) return invalid

  let row: { label: string; amount: number; vat: number; date: Date } | null = null
  if (upload.target === "cost") {
    const e = (await db.getCompanyExpenses(upload.userId)).find((x) => x.id === upload.rowId)
    if (e) row = { label: e.description, amount: e.amount, vat: e.vat ?? 0, date: e.date }
  } else {
    const i = (await db.getInvoices(upload.userId)).find((x) => x.id === upload.rowId)
    if (i) row = { label: i.number, amount: i.amount, vat: i.vat, date: new Date(`${i.yearMonth}-01T00:00:00.000Z`) }
  }
  if (!row) return invalid

  return {
    state: "ready",
    target: upload.target,
    label: row.label,
    amount: row.amount,
    vat: row.vat,
    date: row.date.toISOString(),
    name: upload.name,
    kind: upload.kind,
    declaredSize: upload.declaredSize,
    received: upload.status === "received",
    maxBytes: Math.min(upload.declaredSize ?? INVOICE_FILE_MAX_BYTES, INVOICE_FILE_MAX_BYTES),
    minutesLeft: Math.ceil((upload.expiresAt.getTime() - now.getTime()) / 60_000),
  }
}
