"use client"

import { formatDate, isoDate } from "@alter-ego/kernel/dates"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import { AlertCircle, AlertTriangle, Check } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState, type ReactNode } from "react"

import { badYear, CorrectsFields, isoWords, NotIssued, useCorrects, type CreditOffers } from "@/components/crm/fic-corrects"
import { SdiChip, SdiReadLine } from "@/components/crm/fic-sdi"
import { useFicCreate, useFicDocument, useFicOptions, useFicRefresh, useFicSend, FicCallError } from "@/hooks/use-fic-invoice"
import { useFicStatus } from "@/hooks/use-fic-status"
import { invoiceLines, matchVatType, periodWords, positive } from "@/lib/fic/invoice"
import { eurCents, invoiceTotal, type ClientBilling } from "@/lib/invoices"

import type { Client, Invoice } from "@/types"
import type { FicCreated, FicOptions, FicAmountMismatch } from "@/types/fic"

/** The last method and account picked, on this device. */
const PAYMENT_KEY = "fic.payment"

const day = (d: Date) => formatDate(d, "d MMM yyyy")

type Kind = "invoice" | "credit"
/** Which document the sentences are about: a credit note is stored as a negative invoice. */
const kindOf = (invoice: Invoice): Kind => (invoice.amount < 0 ? "credit" : "invoice")

/** What a failed call says, in the dialog or under the block. */
function FicProblem({ error, kind }: { error: Error; kind: Kind }) {
  const t = useTranslations()
  const body = error instanceof FicCallError ? error.body : null
  const code = (chunks: ReactNode) => <code className="font-mono text-xs">{chunks}</code>
  let text: ReactNode
  if (body?.error === "refused") text = body.scope ? t.rich("settings.fic.refusedScope", { scope: body.scope, code }) : body.message
  else if (body?.error === "fic") text = body.messages?.map((m) => <span key={m} className="block">{m}</span>)
  else if (body?.error === "rate_limited") text = t("invoices.fic.errors.rateLimited")
  else if (body?.error === "unreachable") text = t("invoices.fic.errors.unreachable")
  else if (body?.error === "maybe_created") text = t("invoices.fic.errors.maybeCreated", { kind })
  else if (body?.error === "already_created") text = t("invoices.fic.errors.alreadyCreated", { kind })
  else if (body?.error === "maybe_sent") text = t("invoices.fic.errors.maybeSent", { kind })
  else text = t("invoices.fic.errors.generic")
  return <p role="alert" className="text-sm text-destructive">{text}</p>
}

/** The web app: Fatture in Cloud documents no address for one document's page. */
const FIC_WEB = "https://secure.fattureincloud.it/"
const LINK = "inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4 sm:min-h-0"

/** The PDF (a temporary link, read fresh with the sheet) and the web app, with the number to look for there. */
function DocumentLinks({ url, number }: { url: string | null | undefined; number: string }) {
  const t = useTranslations()
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap gap-x-4">
        {url && (
          <a href={url} target="_blank" rel="noreferrer" className={LINK}>
            {t("invoices.fic.viewPdf")}
          </a>
        )}
        <a href={FIC_WEB} target="_blank" rel="noreferrer" className={LINK}>
          {t("invoices.fic.open")}
        </a>
      </div>
      <p className="text-[0.8rem] text-muted-foreground">{t("invoices.fic.lookFor", { number })}</p>
    </div>
  )
}

/** One line for each amount that differs. */
function Mismatch({ value }: { value: FicAmountMismatch }) {
  const t = useTranslations()
  return value.map(({ what, recorded, fic }) => (
    <p key={what} role="alert" className="text-sm text-destructive">
      {t(what === "net" ? "invoices.fic.netMismatch" : "invoices.fic.mismatch", {
        recorded: eurCents(recorded),
        fic: fic === null ? t(what === "net" ? "invoices.fic.noNet" : "invoices.fic.noVat") : eurCents(fic),
      })}
    </p>
  ))
}

type Props = {
  /** The stored invoice or credit note. */
  invoice: Invoice
  client: Client | null
  /** A contract as the lines name it. */
  contractName: (engagementId: string) => string
  /** The customer's months with the hours per contract, for the lines. */
  billing: ClientBilling
  /** The sheet holds unsaved edits, which Fatture in Cloud would not get. */
  dirty: boolean
  /** For a credit note, the invoices it may correct. */
  offers: CreditOffers | null
}

/** Where the invoice stands with Fatture in Cloud and SDI, and the dialog that moves it on. */
export function FicBlock(props: Props) {
  const { invoice, dirty } = props
  const t = useTranslations()
  const fic = invoice.fic ?? null
  const kind = kindOf(invoice)
  const status = useFicStatus()
  const connected = status.data?.state === "connected"
  const document = useFicDocument(invoice.id, connected && fic !== null)
  const refresh = useFicRefresh(!!fic?.sentAt, invoice.id)
  const rejected = !!fic?.sentAt && fic.sdi?.status === "discarded"
  const [dialog, setDialog] = useState<"review" | "confirm" | null>(null)
  const linked = fic && document.data?.state === "linked" ? document.data : null
  const elsewhere = document.data?.state === "other_company"
  const otherCompany = <p className="text-sm">{t("invoices.fic.otherCompany", { kind })}</p>

  const button = (step: "review" | "confirm", label: string, variant?: "outline") => (
    <Button type="button" variant={variant} size="lg" className="self-start" disabled={dirty} onClick={() => setDialog(step)}>
      {label}
    </Button>
  )

  let body: ReactNode
  if (fic?.sentAt && rejected) {
    const { reason, code, date } = fic.sdi!
    body = (
      <>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone="danger" className="border-destructive bg-card">{t("invoices.sdi.rejectedTitle")}</StatusPill>
          {date && <span className="text-meta text-muted-foreground">{day(new Date(`${date}T00:00:00`))}</span>}
        </div>
        {reason && <p className="text-sm">{code ? t("invoices.sdi.codeReason", { code, reason }) : reason}</p>}
        <p className="text-sm text-muted-foreground">{t("invoices.sdi.rejectedHint", { kind })}</p>
        {elsewhere && otherCompany}
        <div>
          <a href={FIC_WEB} target="_blank" rel="noreferrer" className={LINK}>
            {t("invoices.sdi.openThere")}
          </a>
          <p className="text-[0.8rem] text-muted-foreground">{t("invoices.fic.lookFor", { number: invoice.number })}</p>
        </div>
      </>
    )
  } else if (fic?.sentAt) {
    body = (
      <>
        <p className="text-sm">{t(fic.noticed ? "invoices.fic.noticedOn" : "invoices.fic.sentOn", { date: day(fic.sentAt) })}</p>
        <SdiChip invoice={invoice} />
        {elsewhere && otherCompany}
        <DocumentLinks url={linked?.url} number={invoice.number} />
      </>
    )
  } else if (status.error) {
    body = <p className="text-sm text-muted-foreground">{t("invoices.fic.errors.unreachable")}</p>
  } else if (!status.data) {
    body = <p className="text-sm text-muted-foreground">{t("settings.fic.checking")}</p>
  } else if (!connected) {
    body = (
      <>
        <p className="text-sm">{t("invoices.fic.notConnected")}</p>
        <Link href="/settings" className="inline-flex min-h-11 items-center self-start text-sm font-medium underline underline-offset-4 sm:min-h-0">
          {t("invoices.fic.settings")}
        </Link>
      </>
    )
  } else if (fic) {
    body = (
      <>
        <p className="text-sm">{t("invoices.fic.created")}</p>
        {elsewhere && otherCompany}
        {document.error && <FicProblem error={document.error} kind={kind} />}
        {linked && <Mismatch value={linked.amountMismatch} />}
        {kind === "credit" && linked && !linked.corrects ? (
          <p role="alert" className="text-sm text-destructive">{t("invoices.fic.noReference")}</p>
        ) : (
          linked?.amountMismatch.length === 0 && button("confirm", t("invoices.fic.sendSdi"))
        )}
        <DocumentLinks url={linked?.url} number={invoice.number} />
      </>
    )
  } else {
    // Paid and never sent: issued by hand, so sending would make a second e-invoice for it.
    const byHand = invoice.paidDate !== null
    body = (
      <>
        <p className="text-sm">{byHand ? t("invoices.sdi.byHand") : t("invoices.fic.notSent")}</p>
        {button("review", t("invoices.fic.send"), byHand ? "outline" : undefined)}
      </>
    )
  }

  return (
    <section
      aria-label={t("invoices.fic.title")}
      className={cn("flex flex-col gap-3", rejected && "rounded-xl border border-destructive bg-danger-soft p-4")}
    >
      <h3 className="border-b border-hairline pb-2 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
        {t("invoices.fic.title")}
      </h3>
      {body}
      {refresh.error && <SdiReadLine refresh={refresh} invoices={[invoice]} />}
      {dirty && !fic?.sentAt && connected && <p className="text-[0.8rem] text-muted-foreground">{t("invoices.fic.saveFirst")}</p>}
      {dialog && <SendDialog {...props} step={dialog} linkedCorrects={linked?.corrects ?? null} onClose={() => setDialog(null)} />}
    </section>
  )
}

/** The review, then the created-and-checked step; `confirm` opens straight on the send of a created one. */
function SendDialog({ invoice, client, contractName, billing, offers, step, linkedCorrects, onClose }: Props & {
  step: "review" | "confirm"
  /** What the linked credit note's document says it corrects. */
  linkedCorrects: Extract<FicCreated, { state: "created" }>["corrects"]
  onClose: () => void
}) {
  const t = useTranslations()
  const { amount, vat, credit } = positive(invoice)
  const kind = kindOf(invoice)
  const create = useFicCreate(invoice.id)
  const send = useFicSend(invoice.id)
  const [created, setCreated] = useState<Extract<FicCreated, { state: "created" }> & { rate: number; date: string } | null>(null)
  const missing = create.data?.state === "client_missing" ? create.data : null
  const summary = step === "confirm" || created !== null
  const total = eurCents(invoiceTotal({ ...invoice, amount, vat }))
  const corrects = created ? created.corrects : linkedCorrects
  const noReference = credit && !corrects
  const sendable = !noReference && (created ? created.checks.passed && created.amountMismatch.length === 0 : step === "confirm")
  const held = send.data?.state === "no_reference" || send.data?.state === "nothing_to_credit"
  // With no due date recorded, the instalment of the one just created falls on its own date.
  // A credit note has none: its total is said without one.
  const due = credit ? null : (invoice.dueDate ?? (created ? new Date(`${created.date}T00:00:00`) : null))
  const unsaved = send.data?.state === "sent" && send.data.saved === false
  // It may have gone: said, and no second send, until the dialog is opened again.
  const maybeSent = send.error instanceof FicCallError && send.error.body.error === "maybe_sent"
  // A running create or send can't be left, so it can't be started twice.
  const close = () => {
    if (!create.isPending && !send.isPending) onClose()
  }

  const sendNow = () =>
    send.mutate(undefined, {
      onSuccess: (result) => {
        if (result.state !== "already_sent" && (result.state !== "sent" || result.saved === false)) return
        toast({ title: t(result.state === "sent" ? "invoices.fic.sentToast" : "invoices.fic.alreadySentToast", { number: invoice.number }) })
        onClose()
      },
    })

  const row = (label: string, value: string) => (
    <div className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  )

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent size="xl" className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("invoices.fic.send")}</DialogTitle>
          <DialogDescription>
            {summary ? t(maybeSent || unsaved ? "invoices.fic.inFic" : "invoices.fic.createdIntro") : missing ? t("invoices.fic.missingIntro") : t("invoices.fic.reviewIntro")}
          </DialogDescription>
        </DialogHeader>

        {summary ? (
          <div className="flex flex-col gap-4 text-sm">
            {created && (
              <div className="flex gap-2">
                {sendable ? <Check aria-hidden className="size-4 shrink-0" /> : <AlertCircle aria-hidden className="size-4 shrink-0 text-destructive" />}
                <div className="flex flex-col gap-1">
                  <p className="font-medium">
                    {t(!created.checks.passed ? "invoices.fic.failed" : created.amountMismatch.length ? "invoices.fic.createdMismatch" : "invoices.fic.passed", { number: created.number, kind })}
                  </p>
                  {created.checks.messages.map((m) => (
                    <p key={m} className="text-destructive">{m}</p>
                  ))}
                  <Mismatch value={created.amountMismatch} />
                  <DocumentLinks url={created.url} number={created.number} />
                </div>
              </div>
            )}
            <dl className="flex flex-col gap-2">
              {row(t("invoices.fic.customer"), [client?.name, client?.vatNumber].filter(Boolean).join(" · "))}
              {corrects && row(t("invoices.fic.correctsRow"), t("invoices.fic.correctsValue", { number: corrects.number, date: isoWords(corrects.date) }))}
              {row(t("invoices.fic.numberRow"), created ? t("invoices.fic.numberGiven", { number: created.number, kind }) : invoice.number)}
              {row(
                t(credit ? "invoices.fic.totalCreditedRow" : "invoices.fic.total"),
                due
                  ? t("invoices.fic.totalDue", { total, vat: created ? `${created.rate}%` : eurCents(vat), date: day(due) })
                  : t("invoices.fic.totalLine", { total, vat: created ? `${created.rate}%` : eurCents(vat) }),
              )}
            </dl>
            {unsaved && <p role="alert" className="text-destructive">{t("invoices.fic.sentUnsaved")}</p>}
            {noReference && !maybeSent && <p role="alert" className="text-destructive">{t("invoices.fic.noReference")}</p>}
            {(sendable || maybeSent) && !unsaved && (
              <>
                <p className="flex gap-2">
                  <AlertTriangle aria-hidden className="size-4 shrink-0" />
                  {t("invoices.fic.warning", { kind })}
                </p>
                {send.error && <FicProblem error={send.error} kind={kind} />}
                {send.data?.state === "failed" && send.data.messages.map((m) => <p key={m} role="alert" className="text-destructive">{m}</p>)}
                {send.data?.state === "amount_mismatch" && <Mismatch value={send.data.amountMismatch} />}
                {send.data?.state === "other_company" && <p role="alert" className="text-destructive">{t("invoices.fic.otherCompany", { kind })}</p>}
                {send.data?.state === "gone" && <p role="alert" className="text-destructive">{t("invoices.fic.goneError", { kind })}</p>}
                {send.data?.state === "no_reference" && <p role="alert" className="text-destructive">{t("invoices.fic.noReference")}</p>}
                {send.data?.state === "nothing_to_credit" && (
                  <div role="alert" className="text-destructive">
                    <NotIssued reason={send.data.reason} number={send.data.number} created />
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {!maybeSent && !send.isPending && <p className="mr-auto text-[0.8rem] text-muted-foreground">{t("invoices.fic.notNowHint")}</p>}
                  <Button type="button" variant="outline" size="lg" disabled={send.isPending} onClick={close}>{t("invoices.fic.notNow")}</Button>
                  <Button type="button" size="lg" disabled={send.isPending || held || maybeSent} onClick={sendNow}>
                    {send.isPending ? t("invoices.fic.sending") : t("invoices.fic.sendSdi")}
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
          <Review
            invoice={invoice}
            client={client}
            offers={offers}
            contractName={contractName}
            billing={billing}
            missing={missing}
            pending={create.isPending}
            error={create.error}
            errorFor={create.variables?.corrects?.invoiceId}
            onRetry={() => create.reset()}
            onClose={close}
            onCreate={(body, rate) =>
              create.mutate(body, { onSuccess: (result) => result.state === "created" && setCreated({ ...result, rate, date: body.date }) })
            }
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

type ReviewProps = Pick<Props, "invoice" | "client" | "contractName" | "billing" | "offers"> & {
  missing: Extract<FicOptions, { state: "client_missing" }> | null
  pending: boolean
  error: Error | null
  /** The invoice the last create named: a "nothing to credit" is about that one only. */
  errorFor: string | undefined
  onRetry: () => void
  onClose: () => void
  onCreate: (body: Parameters<ReturnType<typeof useFicCreate>["mutate"]>[0], rate: number) => void
}

function Review(props: ReviewProps) {
  const t = useTranslations()
  const options = useFicOptions(props.invoice.id)
  const retry = () => {
    props.onRetry()
    void options.refetch()
  }
  const missing = props.missing ?? (options.data?.state === "client_missing" ? options.data : null)

  if (missing && !options.isFetching) {
    return (
      <>
        <div role="alert" className="flex gap-2 text-sm">
          <AlertCircle aria-hidden className="size-4 shrink-0 text-destructive" />
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t(missing.duplicates ? "invoices.fic.duplicateTitle" : "invoices.fic.missingTitle", { name: missing.name })}</p>
            <p>
              {missing.duplicates
                ? t("invoices.fic.duplicate", { names: missing.duplicates.join(", "), vat: missing.vatNumber ?? "" })
                : missing.vatNumber
                  ? t("invoices.fic.missing", { vat: missing.vatNumber })
                  : t("invoices.fic.noVatNumber", { name: missing.name })}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="lg" onClick={props.onClose}>{t("kit.cancel")}</Button>
          <Button type="button" size="lg" onClick={retry}>{t("invoices.fic.tryAgain")}</Button>
        </div>
      </>
    )
  }
  if (options.data?.state !== "ready" || options.isFetching) {
    return options.error && !options.isFetching ? (
      <>
        <FicProblem error={options.error} kind={kindOf(props.invoice)} />
        <Button type="button" size="lg" className="self-end" onClick={retry}>{t("invoices.fic.tryAgain")}</Button>
      </>
    ) : (
      <p className="text-sm text-muted-foreground">{t("invoices.fic.loading")}</p>
    )
  }
  return <ReviewForm {...props} options={options.data} />
}

function ReviewForm({ invoice, client: ours, offers, contractName, billing, pending, error, errorFor, onClose, onCreate, options }: ReviewProps & { options: Extract<FicOptions, { state: "ready" }> }) {
  const t = useTranslations()
  const { client, vatTypes, methods, accounts } = options
  const doc = positive(invoice)
  const { credit } = doc
  const kind = kindOf(invoice)
  const corrects = useCorrects(offers)
  const { picked } = corrects
  const period = periodWords(invoice)
  const total = invoiceTotal({ ...invoice, ...doc })

  // A credit note goes as one line, whose words follow the invoice picked until they are edited.
  const [edited, setLines] = useState<{ name: string; net: number }[] | null>(() =>
    credit
      ? null
      : invoiceLines(invoice, billing, {
          all: (period) => t("invoices.fic.lineAll", { period }),
          contract: (period, id) => t("invoices.fic.lineContract", { period, contract: contractName(id) }),
        }),
  )
  const creditWords = () => {
    if (!picked) return t("invoices.fic.lineAll", { period })
    const { date, number } = corrects
    return t("invoices.fic.lineCredit", { number, dated: date ? "yes" : "no", date: date ? isoWords(date) : "", period })
  }
  const lines = edited ?? [{ name: creditWords(), net: doc.amount }]
  const [date, setDate] = useState(() => isoDate(new Date()))
  const matched = matchVatType(doc, vatTypes)
  const [vatType, setVatType] = useState(() => String(matched?.id ?? ""))

  // One entry per method and account, as the mockup lists them.
  const payments = methods.flatMap((m) =>
    accounts.length === 0
      ? [{ value: `${m.id}:`, label: m.name }]
      : accounts.map((a) => ({ value: `${m.id}:${a.id}`, label: t("invoices.fic.paymentTo", { method: m.name, account: a.name }) })),
  )
  const [payment, setPayment] = useState(() => {
    const last = localStorage.getItem(PAYMENT_KEY)
    if (payments.some((p) => p.value === last)) return last!
    const method = methods.find((m) => m.isDefault) ?? methods[0]
    const preferred = `${method?.id}:${method?.defaultAccountId ?? accounts[0]?.id ?? ""}`
    return payments.some((p) => p.value === preferred) ? preferred : ""
  })
  const [incomplete, setIncomplete] = useState(false)

  const submit = () => {
    const [method, account] = payment.split(":")
    if (!date || !vatType || !payment || lines.some((l) => !l.name.trim())) return setIncomplete(true)
    if (credit && (!picked || !corrects.date)) return setIncomplete(true)
    setIncomplete(false)
    // Said under the fields.
    if (badYear(date) || (credit && (badYear(corrects.date!) || corrects.date! > date))) return
    localStorage.setItem(PAYMENT_KEY, payment)
    onCreate(
      {
        date,
        lines,
        vatTypeId: Number(vatType),
        paymentMethodId: Number(method),
        paymentAccountId: account ? Number(account) : null,
        ...(picked && { corrects: { invoiceId: picked.id, date: corrects.date } }),
      },
      vatTypes.find((v) => String(v.id) === vatType)?.value ?? 0,
    )
  }

  const stop = (children: ReactNode, more?: ReactNode) => (
    <>
      <div role="alert" className="flex gap-2 text-sm">
        <AlertCircle aria-hidden className="size-4 shrink-0 text-destructive" />
        {children}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {more}
        <Button type="button" variant="outline" size="lg" onClick={onClose}>{t("kit.close")}</Button>
      </div>
    </>
  )
  if (offers?.offers.length === 0) return stop(<p>{t("invoices.fic.noInvoice", { name: ours?.name ?? client.name })}</p>)
  // The only one of its months was never issued: there is nothing to pick instead.
  if (corrects.notIssued && offers?.covering.length === 1 && picked?.id === offers.covering[0].id) {
    return stop(
      <NotIssued reason={corrects.notIssued} number={corrects.number} />,
      offers.offers.length > 1 && (
        <Button type="button" size="lg" onClick={() => corrects.setId("")}>{t("invoices.fic.pickAnother")}</Button>
      ),
    )
  }
  const nothing = error instanceof FicCallError && error.body.error === "nothing_to_credit" ? error.body.reason : null
  const refused = picked?.id === errorFor ? nothing : null
  // It may be there already: no second create until the dialog is opened again.
  const unconfirmed = error instanceof FicCallError && error.body.error === "maybe_created"

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex gap-2">
        <Check aria-hidden className="size-4 shrink-0" />
        <div>
          <p className="font-medium">{client.name}</p>
          <p className="text-muted-foreground">{t("invoices.fic.found", { vat: client.vatNumber })}</p>
        </div>
      </div>

      {offers && (
        <>
          <CorrectsFields offers={offers} corrects={corrects} period={period} creditDate={date} creditTotal={total} refused={!!refused} />
          {corrects.read?.error && !corrects.read.isFetching && (
            <div className="flex flex-col gap-2">
              <FicProblem error={corrects.read.error} kind={kind} />
              <Button type="button" variant="outline" size="lg" className="self-end" onClick={() => void corrects.read?.refetch()}>{t("invoices.fic.tryAgain")}</Button>
            </div>
          )}
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <p className="font-medium">{t("invoices.fic.number", { kind })}</p>
          <p className="flex min-h-11 items-center">{t("invoices.fic.assigned")}</p>
          <p className="text-[0.8rem] text-muted-foreground">{t("invoices.fic.numberHint", { number: invoice.number, kind })}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="fic-date">{t("invoices.fic.date", { kind })}</Label>
          <Input
            id="fic-date"
            type="date"
            min="2000-01-01"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-invalid={badYear(date)}
            aria-describedby={badYear(date) ? "fic-date-error" : undefined}
          />
          {badYear(date) && <p id="fic-date-error" role="alert" className="text-destructive">{t("invoices.fic.yearCheck")}</p>}
          <p className="text-[0.8rem] text-muted-foreground">{t("invoices.fic.dateHint")}</p>
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 font-medium">{t("invoices.fic.lines")}</legend>
        {lines.map((line, k) => (
          <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <Input
              aria-label={t("invoices.fic.line", { n: k + 1 })}
              value={line.name}
              maxLength={1000}
              onChange={(e) => setLines(lines.map((l, i) => (i === k ? { ...l, name: e.target.value } : l)))}
            />
            <span className="text-right tabular-nums">{eurCents(line.net)}</span>
          </div>
        ))}
        {credit && edited && picked && !edited[0].name.includes(corrects.number) && (
          <p role="status" className="text-[0.8rem]">{t("invoices.fic.lineNoNumber", { number: corrects.number })}</p>
        )}
        <p className="text-[0.8rem] text-muted-foreground">{t("invoices.fic.linesHint", { kind })}</p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="fic-vat">{t("invoices.fic.vat")}</Label>
          <Select value={vatType} onValueChange={setVatType}>
            <SelectTrigger id="fic-vat"><SelectValue placeholder={t("invoices.fic.vatPick")} /></SelectTrigger>
            <SelectContent>
              {vatTypes.map((v) => (
                <SelectItem key={v.id} value={String(v.id)}>
                  {[`${v.value}%`, v.description].filter(Boolean).join(" · ")}
                  {v.eiType ? ` (N${v.eiType})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[0.8rem] text-muted-foreground">{matched
              ? t("invoices.fic.vatMatched", { amount: eurCents(doc.vat), rate: matched.value, kind })
              : t("invoices.fic.vatHint", { amount: eurCents(doc.vat), kind })}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="fic-payment">{t("invoices.fic.payment")}</Label>
          <Select value={payment} onValueChange={setPayment}>
            <SelectTrigger id="fic-payment"><SelectValue placeholder={t("invoices.fic.paymentPick")} /></SelectTrigger>
            <SelectContent>
              {payments.map((p) => (
                <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[0.8rem] text-muted-foreground">
            {credit
              ? t("invoices.fic.paymentBack")
              : invoice.dueDate
                ? t("invoices.fic.due", { date: day(invoice.dueDate) })
                : t("invoices.fic.dueNone", { date: date ? isoWords(date) : "" })}
          </p>
        </div>
      </div>

      <div className="flex justify-between gap-4 font-semibold">
        <span>{t(credit ? "invoices.fic.totalCredited" : "invoices.fic.total")}</span>
        <span className="tabular-nums">{eurCents(total)}</span>
      </div>

      {incomplete && <p role="alert" className="text-destructive">{t("invoices.fic.incomplete", { kind })}</p>}
      {refused && (
        <div role="alert" className="text-destructive">
          <NotIssued reason={refused} number={corrects.number} />
        </div>
      )}
      {error && !nothing && <FicProblem error={error} kind={kind} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="mr-auto text-[0.8rem] text-muted-foreground">{t("invoices.fic.createHint", { kind })}</p>
        <Button type="button" variant="outline" size="lg" disabled={pending} onClick={onClose}>{t("kit.cancel")}</Button>
        <Button type="button" size="lg" disabled={pending || (!!picked && !corrects.read?.data) || !!corrects.notIssued || !!refused || unconfirmed} onClick={submit}>
          {pending ? t("invoices.fic.creating") : t("invoices.fic.create")}
        </Button>
      </div>
    </div>
  )
}
