/**
 * Fatture in Cloud over the connector: create an e-invoice, send it to SDI, ask what SDI answered. The rules are
 * `lib/fic/actions.ts`, the ones the page's routes run; here are the choices a person makes on the page, asked
 * when they aren't clear, and every answer in words. Owner only: the deployment's one token is theirs.
 */
import { formatDate, isoDate, isoDateInRome } from "@alter-ego/kernel/dates"
import { getAppLanguage, setAppLanguage, type AppLanguage } from "@alter-ego/kernel/locale"
import { createTranslator } from "next-intl"

import { getServerDb } from "@/lib/backend/server-db"
import { ficCreatable, ficCreate, ficLinked, ficPrepareCreate, ficPrepareSend, ficRefresh, ficReview, ficSend, creditable, type FicCreateResult, type FicSendResult } from "@/lib/fic/actions"
import { FicError, FicRateLimitError, FicRefusedError, ficToken } from "@/lib/fic/client"
import { creditOffers, invoiceLines, matchVatType, periodWords, positive, printedNumber } from "@/lib/fic/invoice"
import { sdiLabel, sdiStatus } from "@/lib/fic/sdi"
import { clientBilling, invoiceClientId, invoicePeriodLabel, invoiceTotal } from "@/lib/invoices"
import { money } from "@/lib/mcp/tools/context"
import { audited } from "@/lib/mcp/tools/crm-write"
import { contractName, resolveInvoice, ToolInputError } from "@/lib/mcp/tools/helpers"
import { isOwner } from "@/lib/owner-uid"
import { english } from "@/lib/translate"
import { z } from "@/lib/zod"
import { catalogs } from "@/messages"
import { ficCreateBodySchema, ficDay, type FicAmountMismatch, type FicCreateBody, type FicOptions, type FicVatType } from "@/types/fic"

import type { Invoice, InvoiceFic } from "@/types"
import type { McpServer } from "@modelcontextprotocol/server"

export const FIC_WRITE_TOOLS = new Set(["create_in_fatture_in_cloud", "send_to_sdi", "refresh_sdi_status"])

const eur = (amount: number) => money(amount, "EUR")
const dayWords = (date: Date) => formatDate(date, "d MMM yyyy", "en")

/** The page's words in `language`: the kernel's helpers read one setting, so it is set for this call only. Nothing inside may await. */
function inLanguage<T>(language: AppLanguage, run: () => T): T {
  const before = getAppLanguage()
  setAppLanguage(language)
  try {
    return run()
  } finally {
    setAppLanguage(before)
  }
}
const italian = createTranslator({ locale: "it", messages: catalogs.it }) as unknown as typeof english

/** What a failed call to Fatture in Cloud says. A write that may have happened never gets here: it is a result. */
function failureWords(error: FicError): string {
  if (error instanceof FicRefusedError) {
    const code = { code: (chunks: string) => chunks }
    switch (error.reason) {
      case "token":
        return english.markup("settings.fic.refusedToken", code)
      case "scope":
        return english.markup("settings.fic.refusedScope", { ...code, scope: error.scope ?? "?" })
      case "forbidden":
        return english.markup("settings.fic.refusedForbidden", { ...code, message: error.message })
      case "several_companies":
        return english.markup("settings.fic.severalCompanies", code)
      case "unknown_company":
        return english.markup("settings.fic.unknownCompany", code)
      case "no_company":
        return english.markup("settings.fic.noCompany", code)
    }
  }
  if (error instanceof FicRateLimitError) return english("invoices.fic.errors.rateLimited")
  if (error.status !== null && error.status >= 400 && error.status < 500) {
    return [...new Set([error.apiMessage, ...error.details].filter((m) => !!m))].join("; ") || error.message
  }
  return english("invoices.fic.errors.unreachable")
}

/**
 * The owner check and the token, before anything else; a failed call in words. `nothing` ends them: a failure
 * that reaches here left Fatture in Cloud as it was (a write that may have happened is a result, not a throw).
 */
async function owned<T>(userId: string, run: () => Promise<T>, nothing = ""): Promise<T> {
  if (!isOwner(userId)) throw new ToolInputError("Only the owner can use Fatture in Cloud: the deployment's token is theirs. Nothing changed.")
  if (!ficToken()) throw new ToolInputError("Fatture in Cloud isn't set up: there is no token on this deployment. Nothing changed.")
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof FicError)) throw error
    const words = failureWords(error)
    throw new ToolInputError(nothing ? `${words}${/[.!?]$/.test(words) ? "" : "."} ${nothing}` : words)
  }
}

const never = (state: never): never => {
  throw new Error(`unhandled Fatture in Cloud state ${JSON.stringify(state)}`)
}

/** "0%, Non imponibile, N3.5": rate, description and nature, since two types may differ by the nature alone. */
const vatWords = (t: FicVatType) => [`${t.value}%`, t.description, t.eiType && `N${t.eiType}`].filter(Boolean).join(", ")
const vatLine = (t: FicVatType) => `id ${t.id}, ${vatWords(t)}`

const PREVIEW_FIRST = "Preview first: call without confirm, then repeat the arguments it returns."
const changedSince = (now: string, nothing: string) => new ToolInputError(`Changed since the preview: ${now}. ${nothing} Preview again.`)
const sameCents = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100)
const listedLines = (lines: { name: string; net: number }[]) => lines.map((l, k) => `${k + 1}. "${l.name}" ${eur(l.net)}`).join("; ")

/**
 * The invoice a call is about. A confirm takes the id its preview gave, never a number: numbers change when
 * Fatture in Cloud gives its own, and "14" would then match another one.
 */
function invoiceFor(invoices: Invoice[], query: string, confirm?: boolean): Invoice {
  if (!confirm) return resolveInvoice(invoices, query)
  const found = invoices.find((i) => i.id === query)
  if (!found) throw new ToolInputError(PREVIEW_FIRST)
  return found
}

type Stop = Exclude<FicCreateResult, { state: "created" }>

/** Why nothing was created, in words. */
function createRefusal(stop: Stop, name: string): string {
  switch (stop.state) {
    case "not_found":
      return "There is no such invoice, or its amount is 0."
    case "already_created":
      return `This invoice is already in Fatture in Cloud: nothing was created. send_to_sdi sends it, refresh_sdi_status says where it stands.`
    case "client_missing":
      return stop.duplicates
        ? `${english("invoices.fic.duplicateTitle", { name: stop.name })}. ${english("invoices.fic.duplicate", { names: stop.duplicates.join(", "), vat: stop.vatNumber ?? "" })}`
        : `${english("invoices.fic.missingTitle", { name: stop.name })}. ${
            stop.vatNumber ? english("invoices.fic.missing", { vat: stop.vatNumber }) : english("invoices.fic.noVatNumber", { name: stop.name })
          }`
    case "lines_mismatch":
      return "The lines don't add up to the invoice's net: the invoice changed meanwhile. Preview again."
    case "not_a_credit":
      return "corrects and correctsDate are for a credit note: this is an invoice. Leave them out."
    case "not_correctable":
      return `A credit note corrects one of ${name}'s invoices, not another credit note or another customer's.`
    case "no_method":
      return "That payment method is no longer in Fatture in Cloud. Preview again."
    case "nothing_to_credit":
      return `${english("invoices.fic.notIssuedTitle", { reason: stop.reason, number: stop.number })}. ${english("invoices.fic.notIssuedText", { reason: stop.reason })}`
    case "no_date":
      return `The app has no date for invoice ${stop.number}: pass correctsDate, the date printed on it (YYYY-MM-DD). Nothing was created.`
    case "after_credit":
      return `${english("invoices.fic.correctsAfter")} Invoice ${stop.number} is dated ${stop.date}: check date and correctsDate.`
    case "in_flight":
      return "This invoice is being created now, by an earlier call. Nothing more was done. If that call gets no answer, look in Fatture in Cloud before creating it again."
    case "maybe_created":
      return (
        `Fatture in Cloud didn't confirm it: the document may have been created${stop.number ? ` as number ${stop.number}` : ""}${stop.documentId ? ` (document ${stop.documentId}), and the app couldn't record it` : ""}. ` +
        "Look in Fatture in Cloud first. Don't call this again until you have: it would make a second one."
      )
    default:
      return never(stop)
  }
}

/** One of `options` by id or name, any case. */
function pick<T extends { id: number; name: string }>(options: T[], asked: string | number, argument: string): T {
  const q = String(asked).trim().toLowerCase()
  const match = options.filter((o) => String(o.id) === q || o.name.toLowerCase() === q)
  if (match.length === 1) return match[0]
  throw new ToolInputError(`${argument} "${asked}" is not one of them. Choose: ${listed(options)}. Nothing was created.`)
}
const listed = (options: { id: number; name: string }[]) => options.map((o) => `${o.name} (id ${o.id})`).join(", ") || "none"

/** The method and account: what was asked, else the default or only one. Anything else is asked. */
function payment({ methods, accounts }: Extract<FicOptions, { state: "ready" }>, method?: string | number, account?: string | number) {
  const chosen = method !== undefined ? pick(methods, method, "paymentMethod") : (methods.find((m) => m.isDefault) ?? (methods.length === 1 ? methods[0] : null))
  if (!chosen) throw new ToolInputError(`Which payment method? Pass paymentMethod: ${listed(methods)}. Nothing was created.`)
  const to =
    account !== undefined
      ? pick(accounts, account, "paymentAccount")
      : (accounts.find((a) => a.id === chosen.defaultAccountId) ?? (accounts.length === 1 ? accounts[0] : null))
  if (!to && accounts.length > 0) throw new ToolInputError(`Which payment account? Pass paymentAccount: ${listed(accounts)}. Nothing was created.`)
  return { method: chosen, account: to }
}

function vatType(doc: Pick<Invoice, "amount" | "vat">, types: FicVatType[], asked?: number): FicVatType {
  const matched = asked === undefined ? matchVatType(doc, types) : types.find((t) => t.id === asked)
  if (matched) return matched
  const rate = Math.round((doc.vat / doc.amount) * 100)
  const ofRate = asked === undefined ? types.filter((t) => t.value === rate) : []
  throw new ToolInputError(
    `${asked === undefined ? `Pick the VAT type for a VAT of ${eur(doc.vat)}` : `There is no VAT type ${asked}`}: pass vatTypeId. ` +
      `${(ofRate.length ? ofRate : types).map(vatLine).join("; ")}. Nothing was created.`,
  )
}

const createInput = z.strictObject({
  invoice: z.string().trim().min(1),
  date: ficDay.optional(),
  lines: z.array(z.string().trim().min(1).max(1000)).min(1).max(100).optional(),
  language: z.enum(["it", "en"]).optional(),
  vatTypeId: z.number().int().optional(),
  paymentMethod: z.union([z.number().int(), z.string().trim().min(1)]).optional(),
  paymentAccount: z.union([z.number().int(), z.string().trim().min(1)]).optional(),
  corrects: z.string().trim().min(1).optional(),
  correctsDate: ficDay.optional(),
  confirm: z.boolean().optional(),
  amounts: z.array(z.number()).max(100).optional(),
  total: z.number().optional(),
})

async function createInFic(userId: string, input: z.infer<typeof createInput>) {
  const db = getServerDb()
  const [invoices, clients, engagements] = await Promise.all([db.getInvoices(userId), db.getClients(userId), db.getEngagements(userId)])
  const target = invoiceFor(invoices, input.invoice, input.confirm)
  const clientId = invoiceClientId(target, engagements)
  const name = clients.find((c) => c.id === clientId)?.name ?? "the customer"
  const refuse = (stop: Stop) => new ToolInputError(createRefusal(stop, name))

  const found = await ficCreatable(userId, target.id)
  if (found.state !== "creatable") throw refuse(found)
  const review = await ficReview(userId, target.id)
  if (review.state !== "ready") throw refuse(review)
  const { options, companyId } = review
  const doc = found.invoice
  if (!doc.credit && (input.corrects || input.correctsDate)) throw refuse({ state: "not_a_credit" })
  const total = invoiceTotal({ ...target, amount: doc.amount, vat: doc.vat })
  const language = input.language ?? "it"
  const t = language === "it" ? italian : english
  const date = input.date ?? isoDateInRome(new Date())

  let original: Invoice | null = null
  let offers: ReturnType<typeof creditOffers> | null = null
  if (doc.credit) {
    offers = creditOffers(target, invoices, engagements)
    if (offers.offers.length === 0) throw new ToolInputError(`${english("invoices.fic.noInvoice", { name })} Nothing was created.`)
    const id = input.corrects ? invoiceFor(invoices.filter((i) => i.amount > 0), input.corrects, input.confirm).id : offers.chosen
    original = invoices.find((i) => i.id === id) ?? null
    if (!original) {
      const choices = inLanguage("en", () => offers!.offers.map((i) => `${i.number} (${invoicePeriodLabel(i)}, ${eur(invoiceTotal(i))})`))
      throw new ToolInputError(`Which invoice does it correct? Pass corrects: ${choices.join("; ")}. Nothing was created.`)
    }
  }
  // What the line names it by: Fatture in Cloud's number and date when it is there, else the app's and the one given.
  const theirs = doc.credit && original ? await creditable(companyId, positive(original)) : null
  const correctsDate = theirs?.date ?? input.correctsDate ?? null

  const vat = vatType(doc, options.vatTypes, input.vatTypeId)
  const pay = payment(options, input.paymentMethod, input.paymentAccount)

  const timecards = await db.getTimecards(userId)
  const own = engagements.filter((e) => e.clientId === clientId)
  // The lines as the page builds them for its review: a credit note is one line, else one per contract.
  const billing = clientBilling({ clientId: clientId ?? "", engagements, timecards, invoices: invoices.filter((i) => i.id !== target.id), today: isoDate(new Date()) })
  const proposed = inLanguage(language, () => {
    const all = (period: string) => t("invoices.fic.lineAll", { period })
    if (!doc.credit) {
      return invoiceLines(target, billing, {
        all,
        contract: (period, id) => {
          const contract = own.find((e) => e.id === id)
          return t("invoices.fic.lineContract", { period, contract: contract ? contractName(contract) : "" })
        },
      })
    }
    const period = periodWords(target)
    if (!original) return [{ name: all(period), net: doc.amount }]
    const date = correctsDate ? formatDate(new Date(`${correctsDate}T00:00:00`), "d MMM yyyy") : ""
    return [{ name: t("invoices.fic.lineCredit", { number: theirs!.number, dated: date ? "yes" : "no", date, period }), net: doc.amount }]
  })
  // Before the count of lines: hours logged since the preview may have split them otherwise.
  if (input.confirm && input.amounts && input.total !== undefined) {
    const same = input.amounts.length === proposed.length && proposed.every((l, k) => sameCents(l.net, input.amounts![k]))
    if (!same || !sameCents(total, input.total)) {
      throw changedSince(`the lines are now ${listedLines(proposed)}, total with VAT ${eur(total)}`, "Nothing was created.")
    }
  }
  if (input.lines && input.lines.length !== proposed.length) {
    throw new ToolInputError(
      `This one has ${proposed.length} ${proposed.length === 1 ? "line" : "lines"}, not ${input.lines.length}: pass one text each, in order. ` +
        `${proposed.map((l) => `"${l.name}" ${eur(l.net)}`).join("; ")}. Nothing was created.`,
    )
  }

  // The page's own parse, so what is posted is what the page would post.
  const parsed = ficCreateBodySchema.safeParse({
    date,
    lines: proposed.map((l, k) => ({ name: input.lines?.[k] ?? l.name, net: l.net })),
    vatTypeId: vat.id,
    paymentMethodId: pay.method.id,
    paymentAccountId: pay.account?.id ?? null,
    ...(original && { corrects: { invoiceId: original.id, date: correctsDate } }),
  } satisfies FicCreateBody)
  if (!parsed.success) throw new ToolInputError(`${parsed.error.issues.map((i) => `${i.path.join(" ")}: ${i.message}`).join("; ")}. Nothing was created.`)
  const body = parsed.data

  // What the preview gives and a confirm must give back: everything that decides what is posted.
  const args = {
    invoice: target.id,
    date,
    language,
    lines: body.lines.map((l) => l.name),
    vatTypeId: vat.id,
    paymentMethod: pay.method.id,
    ...(pay.account && { paymentAccount: pay.account.id }),
    ...(body.corrects && { corrects: body.corrects.invoiceId, correctsDate: body.corrects.date ?? undefined }),
    amounts: body.lines.map((l) => l.net),
    total,
    confirm: true,
  }

  if (!input.confirm) {
    const ready = await ficPrepareCreate(userId, target.id, body)
    if (ready.state !== "ready") throw refuse(ready)
    const byHand = target.paidDate !== null ? ` It is marked paid and the app has no Fatture in Cloud document for it: it was probably issued by hand, and sending this one would make a second e-invoice for it.` : ""
    const recorded = Math.round(doc.vat * 100)
    const held = Math.abs(Math.round(doc.amount * vat.value) - recorded) > 1 ? ` That rate is not the VAT recorded (${eur(doc.vat)}): the send will be held.` : ""
    const larger =
      doc.credit && original && total > invoiceTotal(original)
        ? ` ${english("invoices.fic.correctsLarger", { credit: eur(total), number: theirs!.number, total: eur(invoiceTotal(original)) })}`
        : ""
    const unnamed =
      doc.credit && input.lines && !body.lines[0].name.includes(theirs!.number) ? ` ${english("invoices.fic.lineNoNumber", { number: theirs!.number })}` : ""
    const corrected = ready.corrects ? ` Corrects invoice ${ready.corrects.number} of ${ready.corrects.date}.` : ""
    const due = ready.document.data.payments_list[0].due_date
    const to = pay.account ? ` to ${pay.account.name}` : ""
    return {
      payload: {
        preview: true,
        summary:
          `Preview, nothing created yet.${byHand} ${doc.credit ? "Credit note" : "Invoice"} ${target.number} to ${options.client.name} (${options.client.vatNumber}), dated ${date}.` +
          ` Fatture in Cloud gives it its own number, and the app's ${target.number} becomes that.` +
          `${corrected} Lines: ${listedLines(body.lines)}.${unnamed} ` +
          `VAT ${vatWords(vat)} (vatTypeId ${vat.id}).${held} Payment: ${pay.method.name}${to}. Total with VAT ${eur(total)}, due ${due}.${larger} ` +
          "Show this to the owner and ask; if they agree, call again with the arguments below.",
        arguments: args,
      },
      documentIds: [],
    }
  }
  if (Object.entries(args).some(([key, value]) => value !== undefined && input[key as keyof typeof input] === undefined)) {
    throw new ToolInputError(`${PREVIEW_FIRST} Nothing was created.`)
  }

  const result = await ficCreate(userId, target.id, body)
  if (result.state !== "created") throw refuse(result)
  const checks = result.checks.passed ? "The e-invoice checks passed." : `The e-invoice checks did not pass: ${result.checks.messages.join("; ")}.`
  const mismatch = result.amountMismatch.length ? ` ${mismatchWords(result.amountMismatch)} The send is held until it is corrected there.` : ""
  const noReference = doc.credit && !result.corrects ? ` ${english("invoices.fic.noReference")}` : ""
  const next =
    result.checks.passed && !mismatch && !noReference
      ? "Nothing is at SDI yet: send_to_sdi is the next step."
      : "Nothing is at SDI yet: put that right in Fatture in Cloud before sending it."
  return {
    payload: {
      summary:
        `Created in Fatture in Cloud as number ${result.number}: the ${doc.credit ? "credit note" : "invoice"} in the app now reads ${result.number} (it was ${target.number}). ` +
        `Lines: ${listedLines(body.lines)}. Total with VAT ${eur(total)}. ${checks}${mismatch}${noReference} ${next}`,
      number: result.number,
      url: result.url,
    },
    documentIds: [target.id],
  }
}

const mismatchWords = (differing: FicAmountMismatch) =>
  differing
    .map(({ what, recorded, fic }) =>
      english(what === "net" ? "invoices.fic.netMismatch" : "invoices.fic.mismatch", {
        recorded: eur(recorded),
        fic: fic === null ? english(what === "net" ? "invoices.fic.noNet" : "invoices.fic.noVat") : eur(fic),
      }),
    )
    .join(" ")

type SendStop = Exclude<FicSendResult, { state: "sent" | "already_sent" }>

function sendRefusal(stop: SendStop, credit: boolean): string {
  const kind = credit ? "credit" : "invoice"
  switch (stop.state) {
    case "not_found":
      return "There is no such invoice, or its amount is 0."
    case "not_created":
      return "It isn't in Fatture in Cloud yet: create_in_fatture_in_cloud first. Nothing was sent."
    case "other_company":
      return `${english("invoices.fic.otherCompany", { kind })} Nothing was sent.`
    case "gone":
      return `${english("invoices.fic.goneError", { kind })} Nothing was sent.`
    case "amount_mismatch":
      return `${mismatchWords(stop.amountMismatch)} Nothing was sent.`
    case "no_reference":
      return `${english("invoices.fic.noReference")} Nothing was sent.`
    case "nothing_to_credit":
      return `${english("invoices.fic.notIssuedTitle", { reason: stop.reason, number: stop.number })}. ${english("invoices.fic.notIssuedSendText", { reason: stop.reason })} Nothing was sent.`
    case "failed":
      return `Not sent: ${stop.messages.join("; ")}`
    case "in_flight":
      return "This invoice is being sent now, by an earlier call. Nothing more was done. If that call gets no answer, check in Fatture in Cloud before sending it again."
    case "maybe_sent":
      return `Fatture in Cloud didn't confirm the sending: it may have gone to SDI. Don't send it again before you have checked in Fatture in Cloud. refresh_sdi_status with this invoice says what Fatture in Cloud shows now, which may be behind.`
    default:
      return never(stop)
  }
}

const wentWords = (fic: InvoiceFic) => english(fic.noticed ? "invoices.fic.noticedOn" : "invoices.fic.sentOn", { date: dayWords(fic.sentAt!) })

const sendInput = z.strictObject({ invoice: z.string().trim().min(1), total: z.number().optional(), confirm: z.boolean().optional() })

async function sendToSdi(userId: string, { invoice, total: previewed, confirm }: z.infer<typeof sendInput>) {
  const invoices = await getServerDb().getInvoices(userId)
  const target = invoiceFor(invoices, invoice, confirm)
  const credit = target.amount < 0
  const total = Math.abs(invoiceTotal(target))
  if (confirm) {
    if (previewed === undefined) throw new ToolInputError(`${PREVIEW_FIRST} Nothing was sent.`)
    if (!sameCents(total, previewed)) throw changedSince(`the total with VAT is now ${eur(total)}`, "Nothing was sent.")
  }
  const result = confirm ? await ficSend(userId, target.id) : await ficPrepareSend(userId, target.id)
  if (result.state === "already_sent") {
    return { payload: { summary: `${wentWords(result.fic)} Nothing was sent now.` }, documentIds: [] }
  }
  if (result.state === "ready") {
    const { client, document } = result
    const number = printedNumber(document)
    const { invoice_number, invoice_date } = (credit && document.ei_data) || {}
    const corrected = invoice_number ? ` It corrects invoice ${invoice_number} of ${invoice_date}.` : ""
    return {
      payload: {
        preview: true,
        summary:
          `Preview, nothing sent yet: ${credit ? "credit note" : "invoice"} number ${number} of ${document.date ?? "no date"} to ${client?.name ?? "the customer"}, ` +
          `${eur(total)} with VAT.${corrected} ${english("invoices.fic.warning", { kind: credit ? "credit" : "invoice" })} ` +
          "Show this to the owner and ask; only if they agree, call again with the arguments below.",
        arguments: { invoice: target.id, total, confirm: true },
      },
      documentIds: [],
    }
  }
  if (result.state !== "sent") throw new ToolInputError(sendRefusal(result, credit))
  const unsaved = result.saved === false
  return {
    payload: {
      summary: unsaved
        ? "Sent to SDI, but the app couldn't record it. Don't send it again: refresh_sdi_status with this invoice records it once Fatture in Cloud shows it as sent."
        : `Sent ${target.number} to SDI. refresh_sdi_status says what SDI answers.`,
    },
    documentIds: [target.id],
  }
}

const statusWords = (fic: InvoiceFic) =>
  english(sdiLabel(sdiStatus(fic)).key, { date: fic.sentAt && !fic.noticed ? isoDateInRome(fic.sentAt) : "" }).trim()

const why = (fic: InvoiceFic) => (fic.sdi?.reason ? ` (${fic.sdi.code ? `code ${fic.sdi.code}: ` : ""}${fic.sdi.reason})` : "")

/** The shared refresh, what of it changed, and what stopped it: what was written is said before the failure. */
async function refreshSent(userId: string, first?: string) {
  const { invoices, written, unread, stopped } = await ficRefresh(userId, first)
  const asked = unread.find((u) => u.id === first)
  const couldNot = asked ? `${invoices.find((i) => i.id === first)!.number}: couldn't be read from Fatture in Cloud (${failureWords(asked.error)}). ` : ""
  if (stopped && written.length === 0) {
    if (couldNot) throw new ToolInputError(couldNot.trim())
    throw stopped
  }
  const read = written.map(({ id, fic }) => {
    const was = invoices.find((i) => i.id === id)!
    return {
      number: was.number,
      from: statusWords(was.fic!),
      to: fic ? statusWords(fic) : "deleted in Fatture in Cloud: back to not sent",
      reason: fic?.sdi?.reason ?? null,
      code: fic?.sdi?.code ?? null,
    }
  })
  const changed = read.filter((r) => r.from !== r.to)
  const failed = unread.length - (stopped ? 1 : 0)
  const skipped = invoices.filter((i) => i.fic?.sentAt).length - written.length - unread.length
  const lines = changed.map((c) => `${c.number}: ${c.from} → ${c.to}${c.reason ? ` (${c.code ? `code ${c.code}: ` : ""}${c.reason})` : ""}`)
  const summary =
    `${couldNot}${changed.length} changed${lines.length ? `: ${lines.join("; ")}` : ""}. ${read.length - changed.length} read and unchanged.` +
    (failed ? ` ${failed} couldn't be read.` : "") +
    (stopped
      ? ` Then it stopped: ${failureWords(stopped)} The rest was not read.`
      : skipped
        ? ` ${skipped} not asked: read less than five minutes ago, with nothing more to say, in another company, or past the 40 a call takes.`
        : "")
  return { summary, changed, ids: written.map((w) => w.id), unread: !!asked }
}

async function refreshSdi(userId: string, query?: string) {
  if (!query) {
    const { summary, changed, ids } = await refreshSent(userId)
    return { payload: { summary, changed }, documentIds: ids }
  }
  const db = getServerDb()
  const target = resolveInvoice(await db.getInvoices(userId), query)
  const said = (summary: string) => ({ payload: { summary: `${target.number}: ${summary}` }, documentIds: [target.id] })
  const unlinked = "the app has no Fatture in Cloud document linked for it. If an earlier create got no answer, look in Fatture in Cloud before creating it again."
  const kind = target.amount < 0 ? "credit" : "invoice"
  if (!target.fic) return said(unlinked)
  if (!target.fic.sentAt) {
    const linked = await ficLinked(userId, target.id)
    switch (linked.state) {
      case "not_found":
        return said(unlinked)
      case "gone":
        return said(english("invoices.fic.goneError", { kind }))
      case "other_company":
        return said(english("invoices.fic.otherCompany", { kind }))
      case "linked": {
        if (linked.fic) return said(`${wentWords(linked.fic)} ${statusWords(linked.fic)}${why(linked.fic)}.`)
        const { key } = sdiLabel(linked.status ?? "not_sent")
        const shows = key === "invoices.sdi.status.unknown" ? `${english(key)} "${linked.status}"` : english(key)
        return said(
          `Fatture in Cloud doesn't show it as sent: ${shows}. If a send just got no answer, check there before sending again.` +
            (linked.amountMismatch.length ? ` ${mismatchWords(linked.amountMismatch)}` : ""),
        )
      }
      default:
        return never(linked)
    }
  }
  const { summary, changed, ids, unread } = await refreshSent(userId, target.id)
  const documentIds = [...new Set([target.id, ...ids])]
  if (unread) return { payload: { summary, changed }, documentIds }
  const fic = (await db.getInvoices(userId)).find((i) => i.id === target.id)!.fic
  const now = fic ? `${statusWords(fic)}${why(fic)}${fic.sdi ? `, read ${fic.sdi.checkedAt.toISOString()}` : ""}` : "not sent: its document is gone"
  return { payload: { summary: `${target.number}: ${now}. ${summary}`, changed }, documentIds }
}

export function registerFicTools(server: McpServer): void {
  server.registerTool(
    "create_in_fatture_in_cloud",
    {
      title: "Create in Fatture in Cloud",
      description:
        "Creates the e-invoice of a recorded invoice or credit note in Fatture in Cloud, links it, gives it its number " +
        "and runs the e-invoice checks. Nothing reaches SDI (send_to_sdi does that): «crea la 14 in Fatture in Cloud». " +
        "Owner only. Preview first: without confirm it creates nothing and returns the customer, the lines with their " +
        "amounts, VAT type, payment and total, and the arguments to repeat: a confirm takes exactly those (the invoice " +
        "by id, amounts and total included) and is refused without them or if they no longer hold. invoice is a number " +
        "or id; date defaults to today; lines are the words only, one per line in order; language it (default) or en; " +
        "vatTypeId, paymentMethod and paymentAccount (name or id) are asked, with the choices, when not clear; for a " +
        "credit note corrects (number or id) and correctsDate (YYYY-MM-DD, asked when the app lacks it).",
      inputSchema: createInput,
    },
    async (input, ctx) =>
      audited(ctx, "create_in_fatture_in_cloud", input, (userId) => owned(userId, () => createInFic(userId, input), "Nothing was created."), !input.confirm),
  )

  server.registerTool(
    "send_to_sdi",
    {
      title: "Send to SDI",
      description:
        "Sends to SDI the e-invoice already created in Fatture in Cloud, by number or id: «manda la 14 allo SDI». It " +
        "can't be withdrawn. Owner only. Preview first: without confirm nothing is sent and the reply names the " +
        "customer, number, date, total and the invoice a credit note corrects; show it to the owner and only once they " +
        "agree call again with the arguments it returns (invoice by id, total, confirm: true), without which it is refused.",
      inputSchema: sendInput,
    },
    async (input, ctx) => audited(ctx, "send_to_sdi", input, (userId) => owned(userId, () => sendToSdi(userId, input), "Nothing was sent."), !input.confirm),
  )

  server.registerTool(
    "refresh_sdi_status",
    {
      title: "Refresh SDI Status",
      description:
        "Asks Fatture in Cloud what SDI and the customer answered, stores it and says what changed: «cosa ha risposto " +
        "lo SDI?». Owner only. Without invoice, every sent one that can still change and was not read in the last five " +
        "minutes; with invoice (number or id), that one, noticing too one that went to SDI without the app.",
      inputSchema: z.strictObject({ invoice: z.string().trim().min(1).optional() }),
    },
    async (input, ctx) => audited(ctx, "refresh_sdi_status", input, (userId) => owned(userId, () => refreshSdi(userId, input.invoice))),
  )
}
