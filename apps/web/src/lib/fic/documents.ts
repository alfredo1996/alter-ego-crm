/** The invoice side of the Fatture in Cloud API. Server only, like `client.ts`. */
import { vatKey } from "@/lib/fattura-pa"
import { FicError, FicRateLimitError, FicRefusedError, ficFetch } from "@/lib/fic/client"
import { z } from "@/lib/zod"

import type { FicVatType } from "@/types/fic"

const text = z.string().nullish()
const list = <T>(item: z.ZodType<T>) => z.object({ data: z.array(item) })
// The first 10 characters when they are a real day, else none: never a throw further on.
const day = z
  .string()
  .nullish()
  .transform((s) => (z.iso.date().safeParse(s?.slice(0, 10)).success ? s!.slice(0, 10) : null))
  .catch(null)

// What the document's `entity` takes from the client: Fatture in Cloud doesn't fill it in itself.
const ficClient = z.object({
  id: z.number().int(),
  name: z.string(),
  vat_number: text,
  tax_code: text,
  address_street: text,
  address_postal_code: text,
  address_city: text,
  address_province: text,
  address_extra: text,
  country: text,
  certified_email: text,
  ei_code: text,
})

/** The clients whose VAT number is `vatNumber`, country prefix or not. */
export async function ficClientsByVat(companyId: number, vatNumber: string | null) {
  const key = vatKey(vatNumber ?? "")
  const raw = (vatNumber ?? "").replace(/\s+/g, "").toUpperCase()
  // It goes into a quoted filter value.
  if (!/^[A-Z0-9]+$/.test(raw) || !key) return []
  const q = [...new Set([key, raw, `IT${key}`])].map((v) => `vat_number = '${v}'`).join(" or ")
  const query = new URLSearchParams({ fieldset: "detailed", q })
  const { data } = await ficFetch(`/c/${companyId}/entities/clients?${query}`, list(ficClient))
  return data.filter((c) => vatKey(c.vat_number ?? "") === key)
}

const vatType = z.object({ id: z.number().int(), value: z.number().nullish(), description: text, ei_type: text, is_disabled: z.boolean().nullish(), e_invoice: z.boolean().nullish() })
const method = z.object({
  id: z.number().int(),
  name: z.string(),
  is_default: z.boolean().nullish(),
  default_payment_account: z.object({ id: z.number().int().nullish() }).nullish(),
  ei_payment_method: text,
  bank_iban: text,
  bank_name: text,
  bank_beneficiary: text,
})
const account = z.object({ id: z.number().int(), name: z.string() })

export async function ficVatTypes(companyId: number): Promise<FicVatType[]> {
  const { data } = await ficFetch(`/c/${companyId}/info/vat_types?fieldset=detailed`, list(vatType))
  return data.flatMap((v) =>
    v.value == null || v.is_disabled || v.e_invoice === false ? [] : [{ id: v.id, value: v.value, description: v.description ?? null, eiType: v.ei_type || null }],
  )
}

export const ficPaymentMethods = async (companyId: number) =>
  (await ficFetch(`/c/${companyId}/info/payment_methods?fieldset=detailed`, list(method))).data

export const ficPaymentAccounts = async (companyId: number) =>
  (await ficFetch(`/c/${companyId}/info/payment_accounts`, list(account))).data

// What only a credit note reads never makes another answer unreadable: `.catch`.
const issued = z.object({
  data: z.object({
    id: z.number().int(),
    number: z.number().int(),
    numeration: text,
    amount_net: z.number().nullish(),
    amount_vat: z.number().nullish(),
    url: text,
    date: day,
    ei_status: text.catch(null),
    // For a credit note, the invoice it corrects.
    ei_data: z.object({ invoice_number: text, invoice_date: day }).nullish().catch(null),
  }),
})

export async function ficCreateDocument(companyId: number, body: { data: { type: string } }) {
  try {
    return (await ficFetch(`/c/${companyId}/issued_documents`, issued, post(body))).data
  } catch (error) {
    // The first write: the only place a token without the write scope shows.
    if (error instanceof FicRefusedError && error.status === 403) {
      const scope = body.data.type === "credit_note" ? "issued_documents.credit_notes:a" : "issued_documents.invoices:a"
      throw new FicRefusedError(error.message, "scope", scope, error.status, error.apiMessage)
    }
    throw error
  }
}

/** The document, or null when it is gone from Fatture in Cloud. */
export async function ficDocument(companyId: number, documentId: number) {
  try {
    return (await ficFetch(`/c/${companyId}/issued_documents/${documentId}?fieldset=detailed`, issued)).data
  } catch (error) {
    if (error instanceof FicError && error.status === 404) return null
    throw error
  }
}

const eiStatus = z.object({ data: z.object({ ei_status: text }) })

/** The document's `ei_status` alone, or null when the document is gone from Fatture in Cloud. */
export async function ficEiStatus(companyId: number, documentId: number) {
  try {
    return (await ficFetch(`/c/${companyId}/issued_documents/${documentId}?fields=ei_status`, eiStatus)).data.ei_status ?? "unknown"
  } catch (error) {
    if (error instanceof FicError && error.status === 404) return null
    throw error
  }
}

const rejection = z.object({ data: z.object({ reason: text, code: text, date: text }) })

/** A failure that is one document's: an answer that is neither the quota, a refusal nor Fatture in Cloud down. */
export const ficAboutOne = (error: unknown) =>
  error instanceof FicError && !(error instanceof FicRateLimitError) && !(error instanceof FicRefusedError) && error.status !== null && error.status < 500

/** A write with no answer, a server error or one we can't read: it may have happened all the same. */
export const ficUnanswered = (error: unknown) =>
  error instanceof FicError && !(error instanceof FicRefusedError) && (error.status === null || error.status < 400 || error.status >= 500)

/** Why SDI rejected it. Nulls when Fatture in Cloud has no reason to give: the status is worth storing all the same. */
export async function ficRejection(companyId: number, documentId: number) {
  try {
    const { reason, code, date } = (await ficFetch(`/c/${companyId}/issued_documents/${documentId}/e_invoice/error_reason`, rejection)).data
    // A `date-time` there; the day is all that is kept and shown.
    return { reason: reason ?? null, code: code ?? null, date: date?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null }
  } catch (error) {
    if (!ficAboutOne(error)) throw error
    return { reason: null, code: null, date: null }
  }
}

/** The e-invoice to SDI; a dry run does every check and sends nothing. */
export async function ficSendEInvoice(companyId: number, documentId: number, dryRun: boolean): Promise<void> {
  await ficFetch(`/c/${companyId}/issued_documents/${documentId}/e_invoice/send`, z.object({}), post({ data: {}, options: { dry_run: dryRun } }))
}

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
