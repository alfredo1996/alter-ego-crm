/** What the `/api/fic/*` routes answer, sent by the server and parsed by the page. */
import { z } from "@/lib/zod"

const refusal = z.enum(["token", "scope", "forbidden", "several_companies", "unknown_company", "no_company"])
export type FicRefusal = z.infer<typeof refusal>

export const ficStatusSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("connected"), company: z.string() }),
  z.object({ state: z.literal("not_set_up") }),
  // `scope` when the missing one is known; `message` is Fatture in Cloud's own wording of a refusal.
  z.object({ state: z.literal("refused"), reason: refusal, scope: z.string().optional(), message: z.string().optional() }),
])
export type FicStatus = z.infer<typeof ficStatusSchema>

const vatType = z.object({ id: z.number().int(), value: z.number(), description: z.string().nullable(), eiType: z.string().nullable() })
export type FicVatType = z.infer<typeof vatType>

const clientMissing = z.object({ state: z.literal("client_missing"), name: z.string(), vatNumber: z.string().nullable(), duplicates: z.array(z.string()).optional() })

/** `GET /api/fic/options?invoice=`: the customer found by VAT number, and what the review lists. */
export const ficOptionsSchema = z.discriminatedUnion("state", [
  clientMissing,
  z.object({
    state: z.literal("ready"),
    client: z.object({ name: z.string(), vatNumber: z.string() }),
    vatTypes: z.array(vatType),
    methods: z.array(z.object({ id: z.number().int(), name: z.string(), defaultAccountId: z.number().int().nullable(), isDefault: z.boolean() })),
    accounts: z.array(z.object({ id: z.number().int(), name: z.string() })),
  }),
])
export type FicOptions = z.infer<typeof ficOptionsSchema>

const date = z.string().transform((s) => new Date(s))
const sdi = z.object({ status: z.string(), reason: z.string().nullable(), code: z.string().nullable(), date: z.string().nullable(), checkedAt: date })
const link = z.object({ documentId: z.number().int(), companyId: z.number().int().optional(), createdAt: date, sentAt: date.nullable(), noticed: z.literal(true).optional(), sdi: sdi.nullable().optional(), corrects: z.string().optional() })

/** A document's day as the app takes one: "YYYY-MM-DD", a real one, from 2000 on. */
export const ficDay = z.iso.date().refine((day) => day >= "2000-01-01")

/** Why SDI never issued an invoice: nothing to credit on it. */
const notIssued = z.enum(["rejected", "not_sent"]).nullable().default(null)

/** Each amount that differs: the one recorded in the app and Fatture in Cloud's (null: it gave none). Empty: none does. */
const amountMismatch = z.array(z.object({ what: z.enum(["net", "vat"]), recorded: z.number(), fic: z.number().nullable() }))
export type FicAmountMismatch = z.infer<typeof amountMismatch>

/** The invoice a credit note corrects, as the document names it; `date` is "YYYY-MM-DD". */
const corrects = z.object({ number: z.string(), date: z.string() }).nullable().default(null)

/** `POST /api/fic/invoices/:id/create`. */
export const ficCreateSchema = z.discriminatedUnion("state", [
  clientMissing,
  z.object({
    state: z.literal("created"),
    fic: link,
    number: z.string(),
    url: z.string().nullable(),
    checks: z.object({ passed: z.boolean(), messages: z.array(z.string()) }),
    amountMismatch,
    corrects,
  }),
])
export type FicCreated = z.infer<typeof ficCreateSchema>

/** The invoice was created in a Fatture in Cloud company that is not the connected one: nothing is read or written there. */
const otherCompany = z.object({ state: z.literal("other_company") })

/** `GET /api/fic/invoices/:id`: the document behind the link, `gone` when it was deleted there (the link is cleared). */
export const ficDocumentSchema = z.discriminatedUnion("state", [
  // `gone` and another company's: why SDI never issued it, by what is stored.
  z.object({ state: z.literal("gone"), notIssued }),
  z.object({
    state: z.literal("linked"),
    url: z.string().nullable(),
    amountMismatch,
    corrects,
    // For a credit note that corrects this one: the document's number and date, and why SDI never issued it.
    number: z.string().nullable().default(null),
    date: z.string().nullable().default(null),
    notIssued,
    // The link, when it has already gone to SDI: as stored, or as this read found.
    fic: link.optional(),
  }),
  otherCompany.extend({ notIssued, fic: link.optional() }),
])
export type FicDocument = z.infer<typeof ficDocumentSchema>

/** `POST /api/fic/invoices/:id/send`. */
export const ficSendSchema = z.discriminatedUnion("state", [
  // `saved: false`: SDI has it, but the app couldn't record that.
  z.object({ state: z.literal("sent"), fic: link, saved: z.boolean().optional() }),
  // It had already gone: nothing was sent now.
  z.object({ state: z.literal("already_sent"), fic: link }),
  otherCompany,
  z.object({ state: z.literal("failed"), messages: z.array(z.string()) }),
  z.object({ state: z.literal("amount_mismatch"), amountMismatch }),
  z.object({ state: z.literal("gone") }),
  // A credit note held: its document names no invoice, or the one it names here was never issued.
  z.object({ state: z.literal("no_reference") }),
  z.object({ state: z.literal("nothing_to_credit"), reason: z.enum(["rejected", "not_sent"]), number: z.string() }),
])
export type FicSent = z.infer<typeof ficSendSchema>

/** What the page sends it: the invoice whose sheet is open, to be read first. */
export const ficRefreshBodySchema = z.object({ invoiceId: z.string().optional() })

/** `POST /api/fic/refresh`: the invoices it wrote, as they are now linked (null: the document is gone). */
export const ficRefreshSchema = z.object({ invoices: z.array(z.object({ id: z.string(), fic: link.nullable() })) })

/** The body of `create`: what the review decided. The amounts are the invoice's, checked against the lines. */
export const ficCreateBodySchema = z.object({
  date: ficDay,
  // For a credit note, the invoice it corrects; `date` is that invoice's, when the page knows it.
  corrects: z.object({ invoiceId: z.string().min(1), date: ficDay.nullable() }).optional(),
  lines: z.array(z.object({ name: z.string().trim().min(1).max(1000), net: z.number() })).min(1).max(100),
  vatTypeId: z.number().int(),
  paymentMethodId: z.number().int(),
  paymentAccountId: z.number().int().nullable(),
})
export type FicCreateBody = z.infer<typeof ficCreateBodySchema>
