"use client"

import { formatYearMonth, isoDate } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@alter-ego/ui/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@alter-ego/ui/ui/dropdown-menu"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import { format } from "date-fns"
import { ChevronDown } from "lucide-react"
import { useTranslations } from "next-intl"
import { useId, useRef, useState, type DragEvent, type Ref } from "react"

import { useUpdateCompanyAccount } from "@/hooks/use-company-accounts"
import { parseCamt053, StatementError, type BankStatement } from "@/lib/bank-statement"
import { checkAgainst, compareStatement, dayLabel, round2, rowsSinceCheck, statementCheck } from "@/lib/cash-book"
import { proposeFor, type OpenItems, type Proposal } from "@/lib/cash-book-recurring"
import { checkDetailText, sinceText, statementText } from "@/lib/cash-words"
import { eurCents, invoiceTotal } from "@/lib/invoices"

import type { BankLinePays, MovementPreset } from "@/components/cash-book/movement-dialog"
import type { CashRow, StatementCheck, StatementComparison } from "@/lib/cash-book"
import type { Translator } from "@/lib/translate"
import type { CompanyAccount } from "@/types"

type Typed = { bank: string; day: string }
/** What makes two bank lines the same line. */
const sig = (e: { day: string; amount: number; description: string }) => `${e.day}|${e.amount}|${e.description}`

/** "matches" green, a difference sky, the rest muted: the one look of a check. */
export function checkTone(check: StatementCheck): string {
  if (check.status === "matches") return "text-success-soft-foreground"
  if (check.status === "not_checked") return "text-muted-foreground"
  return "text-info-soft-foreground"
}

/**
 * The monthly check: the balance on each bank statement against the book on
 * the same day, answered as you type ("Matches the bank", "Missing OUT of €x"),
 * with the rows since the last check when they differ. Save keeps it on the
 * account card, unless an account's last check is on a later day: an earlier
 * one is compared, never saved over it.
 */
export function CheckBalanceDialog({
  userId,
  open,
  onOpenChange,
  onCloseAutoFocus,
  accounts,
  counted,
  day,
  onAddLine,
  openItems,
  contentRef,
}: {
  userId: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  /** No DialogTrigger: the caller says where focus goes back to. */
  onCloseAutoFocus?: (event: Event) => void
  accounts: CompanyAccount[]
  /** The rows that reach a balance (splitRows). */
  counted: CashRow[]
  /** "yyyy-MM-dd" each statement's day opens on; today when not given. Month End gives the month's last day. */
  day?: string
  /** Add to Cash Book on a bank line: the caller opens Add Movement over this dialog, which keeps the statement. */
  onAddLine?: (preset: MovementPreset) => void
  /** What is still open: each unmatched bank line names the invoice or cost it likely pays. Without it, every line just says Add to Cash Book. */
  openItems?: OpenItems
  /** The dialog itself: Add Movement, closed over it, hands focus back here. */
  contentRef?: Ref<HTMLDivElement>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        size="lg"
        onCloseAutoFocus={onCloseAutoFocus}
        // A file dropped outside an account's section would open in the browser, away from this window.
        onDragOver={(e: DragEvent) => e.preventDefault()}
        onDrop={(e: DragEvent) => e.preventDefault()}
      >
        {open && <CheckForm userId={userId} accounts={accounts} counted={counted} day={day} onAddLine={onAddLine} openItems={openItems} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function CheckForm({
  userId,
  accounts,
  counted,
  day,
  onAddLine,
  openItems,
  onClose,
}: {
  userId: string | undefined
  accounts: CompanyAccount[]
  counted: CashRow[]
  day: string | undefined
  onAddLine: ((preset: MovementPreset) => void) | undefined
  openItems: OpenItems | undefined
  onClose: () => void
}) {
  const t = useTranslations()
  const updateAccount = useUpdateCompanyAccount(userId)
  const [today] = useState(() => isoDate(new Date()))
  const [typed, setTyped] = useState<Record<string, Typed>>(() =>
    Object.fromEntries(accounts.map((a) => [a.id, { bank: "", day: day ?? today }])),
  )
  const [error, setError] = useState<string | null>(null)
  // The statements stay in this form (nothing is stored), and the form stays mounted under Add Movement.
  const [statements, setStatements] = useState<Record<string, BankStatement>>({})
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({})
  // `${accountId}|${index in statement.entries}` -> how many identical lines were open when it was sent.
  const [sent, setSent] = useState<Record<string, number>>({})
  const inputs = useRef<Record<string, HTMLInputElement>>({})
  const set = (id: string, patch: Partial<Typed>) => setTyped((all) => ({ ...all, [id]: { ...all[id], ...patch } }))
  const parsed = (v: Typed) => (v.bank.trim() !== "" && Number.isFinite(Number(v.bank)) && v.day ? round2(Number(v.bank)) : null)
  // The account's last check is on a later day: this one is compared only.
  const newer = (a: CompanyAccount) => (a.statementDate && typed[a.id].day < isoDate(a.statementDate) ? isoDate(a.statementDate) : null)

  const load = async (a: CompanyAccount, file: File | undefined) => {
    if (!file) return
    try {
      const statement = parseCamt053(await file.text())
      setStatements((s) => ({ ...s, [a.id]: statement }))
      setFileErrors(({ [a.id]: _, ...rest }) => rest)
      setError(null)
      set(a.id, { bank: String(statement.closing), day: statement.to })
    } catch (e) {
      // The old statement's comparison would sit beside the new error.
      setStatements(({ [a.id]: _, ...rest }) => rest)
      setFileErrors((f) => ({ ...f, [a.id]: e instanceof StatementError ? statementErrorText(t, e) : t("cashBook.check.file.unreadable") }))
    }
  }

  const save = async () => {
    const filled = accounts.filter((a) => parsed(typed[a.id]) !== null)
    if (filled.length === 0) return setError(t("cashBook.check.errors.none"))
    if (filled.some((a) => typed[a.id].day > today)) return setError(t("cashBook.check.errors.future"))
    try {
      await Promise.all(
        filled.filter((a) => !newer(a)).map((a) =>
          updateAccount.mutateAsync({
            id: a.id,
            input: { statementBalance: parsed(typed[a.id]), statementDate: new Date(`${typed[a.id].day}T00:00:00`) },
          }),
        ),
      )
    } catch {
      return
    }
    onClose()
    toast({
      title: filled
        .map((a) => {
          const answer = `${a.name}: ${statementText(t, checkAgainst(a, counted, parsed(typed[a.id])!, typed[a.id].day))}`
          const kept = newer(a)
          return kept ? t("cashBook.check.notSaved", { answer, date: dayLabel(kept) }) : `${answer}.`
        })
        .join(" "),
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("cashBook.check.title")}</DialogTitle>
        <DialogDescription>{t("cashBook.check.description")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {accounts.map((a) => {
          const v = typed[a.id]
          const bank = parsed(v)
          const check = bank === null ? null : checkAgainst(a, counted, bank, v.day)
          const last = statementCheck(a, counted)
          const kept = newer(a)
          const sinceRows = check && check.status !== "matches" ? rowsSinceCheck(a, counted, v.day) : null
          const rows = sinceRows?.rows ?? []
          const detail = check && checkDetailText(t, check)
          const statement = statements[a.id]
          const comparison = statement ? compareStatement(a, counted, statement) : null
          return (
            <section
              key={a.id}
              aria-label={a.name}
              className="space-y-3 rounded-md border p-4"
              onDragOver={(e: DragEvent) => e.preventDefault()}
              onDrop={(e: DragEvent) => {
                e.preventDefault()
                void load(a, e.dataTransfer.files[0])
              }}
            >
              <div>
                <h3 className="font-medium">{a.name}</h3>
                <p className={cn("text-xs", checkTone(last))}>{t("cashBook.check.last", { label: statementText(t, last) })}</p>
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium leading-none">{t("cashBook.check.statement")}</p>
                <input
                  ref={(el) => {
                    if (el) inputs.current[a.id] = el
                  }}
                  type="file"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label={t("cashBook.check.statement")}
                  accept=".xml,application/xml,text/xml"
                  onChange={(e) => {
                    void load(a, e.target.files?.[0])
                    e.target.value = "" // The same file can be chosen again.
                  }}
                />
                <Button type="button" variant="outline" size="sm" aria-describedby={`file-hint-${a.id}`} onClick={() => inputs.current[a.id]?.click()}>
                  {t("cashBook.check.choose")}
                </Button>
                <p id={`file-hint-${a.id}`} className="text-xs text-muted-foreground">
                  {t("cashBook.check.chooseHint")}
                </p>
                {fileErrors[a.id] && (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {fileErrors[a.id]}
                  </p>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`bank-${a.id}`}>{t("cashBook.check.bankBalance")}</Label>
                  <Input
                    id={`bank-${a.id}`}
                    type="number"
                    step="0.01"
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    value={v.bank}
                    onChange={(e) => {
                      setError(null)
                      set(a.id, { bank: e.target.value })
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`day-${a.id}`}>{t("cashBook.check.on")}</Label>
                  <Input
                    id={`day-${a.id}`}
                    type="date"
                    max={today}
                    value={v.day}
                    onChange={(e) => set(a.id, { day: e.target.value })}
                  />
                </div>
              </div>
              {/* Always mounted: a live region that arrives with its text is often not read. */}
              <div aria-live="polite" className="space-y-1 text-sm">
                {check && (
                  <>
                    <p className={cn("font-medium", checkTone(check))}>{statementText(t, check)}</p>
                    <p className="text-muted-foreground">
                      {t("cashBook.check.bookAt", { date: dayLabel(check.day), book: eurCents(check.book), bank: eurCents(check.bank) })}
                    </p>
                    {detail && <p className="text-muted-foreground">{detail}</p>}
                    {kept && (
                      <p className="text-muted-foreground">
                        {t("cashBook.check.earlier", { date: dayLabel(kept) })}
                      </p>
                    )}
                  </>
                )}
              </div>
              {comparison && (
                <StatementDays
                  accountId={a.id}
                  comparison={comparison}
                  statement={statement}
                  sent={sent}
                  openItems={openItems}
                  onAdd={
                    onAddLine &&
                    ((line, lineDay, index, openNow, pays) => {
                      setSent((s) => ({ ...s, [`${a.id}|${index}`]: openNow }))
                      onAddLine({
                        direction: line.amount > 0 ? "in" : "out",
                        bankLine: true,
                        amount: Math.abs(line.amount),
                        date: lineDay,
                        description: line.description,
                        accountId: a.id,
                        ...(pays && { pays }),
                      })
                    })
                  }
                />
              )}
              {!comparison && sinceRows && rows.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                    {t("cashBook.check.rowsSince", { n: rows.length, since: sinceText(t, sinceRows, v.day) })}
                  </summary>
                  <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                    {rows.map((r) => (
                      <li key={r.key} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">
                          {dayLabel(r.day)} · {r.description}
                        </span>
                        <span className="shrink-0 tabular-nums">{eurCents(r.delta)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )
        })}
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          {t("kit.cancel")}
        </Button>
        <Button type="button" disabled={updateAccount.isPending} onClick={save}>
          {t("cashBook.check.save")}
        </Button>
      </DialogFooter>
    </>
  )
}

const FILE_ERRORS = {
  notCamt: "cashBook.check.file.notCamt",
  noAmount: "cashBook.check.file.noAmount",
  several: "cashBook.check.file.several",
  noBalance: "cashBook.check.file.noBalance",
  notEur: "cashBook.check.file.notEur",
  noSum: "cashBook.check.file.noSum",
} as const

function statementErrorText(t: Translator, e: StatementError): string {
  const f = e.figures
  return t(FILE_ERRORS[e.code], { opening: eurCents(f?.opening ?? 0), sum: eurCents(f?.sum ?? 0), closing: eurCents(f?.closing ?? 0) })
}

/** The days where the bank and the Cash Book differ, both sides' lines, matched ones greyed. */
function StatementDays({
  accountId,
  comparison,
  statement,
  sent,
  openItems,
  onAdd,
}: {
  accountId: string
  comparison: StatementComparison
  statement: BankStatement
  sent: Record<string, number>
  openItems: OpenItems | undefined
  onAdd: ((line: { amount: number; description: string }, day: string, index: number, openNow: number, pays?: BankLinePays) => void) | undefined
}) {
  const t = useTranslations()
  const { opening, days, onlyDayDiffers, count } = comparison
  // Open bank lines per identical line, and the statement index of a day's n-th line.
  const open = new Map<string, number>()
  for (const d of days) for (const l of d.bankLines) if (!l.matched) open.set(sig({ ...l, day: d.day }), (open.get(sig({ ...l, day: d.day })) ?? 0) + 1)
  const indexOf = (day: string, n: number) => statement.entries.flatMap((e, i) => (e.day === day ? [i] : []))[n]
  // A line sent to Add Movement that the Cash Book has by now: fewer identical lines are open than when it was sent.
  const added = statement.entries.filter((e, i) => {
    const was = sent[`${accountId}|${i}`]
    return was !== undefined && (open.get(sig(e)) ?? 0) < was
  })
  return (
    <div className="space-y-3 text-sm">
      <p aria-live="polite" className={cn("font-medium", count === 0 ? "text-success-soft-foreground" : "text-info-soft-foreground")}>
        {t("cashBook.check.days", { n: count })}
      </p>
      {opening && (
        <p>
          {t("cashBook.check.opening", { bank: eurCents(opening.bank), book: eurCents(opening.book), date: dayLabel(opening.day) })}
        </p>
      )}
      {days.map((d) => (
        <div key={d.day} className="space-y-1 rounded-md border p-3">
          <h4 className="font-medium">
            {t("cashBook.check.dayHead", { date: dayLabel(d.day), bank: eurCents(d.bank), book: eurCents(d.book) })}
          </h4>
          <ul className="space-y-1" aria-label={t("cashBook.check.bankLines", { date: dayLabel(d.day) })}>
            {d.bankLines.map((l, i) => (
              <BankLineRow
                key={i}
                line={l}
                day={d.day}
                openItems={openItems}
                onPick={onAdd && ((pays) => onAdd(l, d.day, indexOf(d.day, i), open.get(sig({ ...l, day: d.day })) ?? 0, pays))}
              />
            ))}
          </ul>
          <ul className="space-y-1" aria-label={t("cashBook.check.bookRows", { date: dayLabel(d.day) })}>
            {d.bookLines.map((l) => (
              <li key={l.key} className={cn("flex justify-between gap-3", l.matched && "text-muted-foreground")}>
                <span className="min-w-0 truncate">
                  {t("cashBook.check.bookLine", { description: l.description })}
                  {l.matched && ` ${t("cashBook.check.matched")}`}
                </span>
                <span className="shrink-0 tabular-nums">{eurCents(l.delta)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {onlyDayDiffers.length > 0 && (
        <div>
          <p className="font-medium">{t("cashBook.check.onlyDay")}</p>
          <ul className="space-y-1 text-muted-foreground">
            {onlyDayDiffers.map((p, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">
                  {t("cashBook.check.slip", { description: p.description, bank: dayLabel(p.bankDay), book: dayLabel(p.bookDay) })}
                </span>
                <span className="shrink-0 tabular-nums">{eurCents(p.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {added.length > 0 && (
        <ul className="space-y-1 text-muted-foreground" aria-label={t("cashBook.check.addedList")}>
          {added.map((e, i) => (
            <li key={i} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                {t("cashBook.check.added", { date: dayLabel(e.day), description: e.description })}
              </span>
              <span className="shrink-0 tabular-nums">{eurCents(e.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The words a proposal goes by: its button, its menu line and the reason Add Movement's band gives. */
function proposalWords(t: Translator, p: Proposal, amount: number) {
  if (p.kind === "invoice") {
    const total = invoiceTotal(p.invoice)
    const because =
      p.named === "number"
        ? t("cashBook.check.proposal.because.number")
        : p.named === "client"
          ? t("cashBook.check.proposal.because.client")
          : p.shortfall > 0
            ? t("cashBook.check.proposal.because.near", { short: eurCents(p.shortfall) })
            : t("cashBook.check.proposal.because.total")
    return {
      label: t("monthEnd.markNumberPaid", { number: p.invoice.number }),
      sub: t("cashBook.check.proposal.invoiceSub", { client: p.client || t("invoices.unknownCustomer"), total: eurCents(total), date: dayLabel(format(p.invoice.createdAt, "yyyy-MM-dd")) }),
      because,
      pays: { type: "invoice", invoiceId: p.invoice.id, because } satisfies BankLinePays,
    }
  }
  if (p.kind === "supplier") {
    const ref = p.bill.expense.documentRef ?? p.bill.expense.description
    const because =
      p.named === "reference"
        ? t("cashBook.check.proposal.because.reference")
        : p.named === "name"
          ? t("cashBook.check.proposal.because.supplier")
          : t("cashBook.check.proposal.because.owes", { ref })
    return {
      label: t("cashBook.owed.suppliers.payNamed", { ref }),
      sub: t("cashBook.check.proposal.supplierSub", { name: p.bill.expense.description, owed: eurCents(p.bill.owed) }),
      because,
      pays: { type: "supplier_payment", expenseId: p.bill.expense.id, because } satisfies BankLinePays,
    }
  }
  const month = formatYearMonth(p.month, "MMMM")
  const because = t("cashBook.check.proposal.because.recurring", { name: p.estimate.description, month })
  return {
    label: t("cashBook.check.proposal.record", { name: p.estimate.description }),
    sub: t("cashBook.check.proposal.recurringSub", { amount: eurCents(amount) }),
    because,
    pays: { type: "cost", estimateId: p.estimate.id, because } satisfies BankLinePays,
  }
}

const REASONS = {
  number: "cashBook.check.proposal.why.reason.number",
  client: "cashBook.check.proposal.why.reason.client",
  only: "cashBook.check.proposal.why.reason.only",
} as const

const OTHERS = {
  invoice: "cashBook.check.proposal.others.invoice",
  supplier: "cashBook.check.proposal.others.supplier",
  recurring: "cashBook.check.proposal.others.recurring",
} as const

/** What sits under the button: why the first proposal, or that the list is open, or that nothing fits. */
function whyText(t: Translator, proposals: Proposal[], decided: boolean, amount: number): string {
  const first = proposals[0]
  if (!first) return t(amount > 0 ? "cashBook.check.proposal.none.in" : "cashBook.check.proposal.none.out", { amount: eurCents(Math.abs(amount)) })
  if (!decided) return t("cashBook.check.proposal.several", { n: proposals.length })
  const more = proposals.length > 1 ? ` ${t(OTHERS[first.kind], { n: proposals.length - 1 })}` : ""
  if (first.kind === "invoice") {
    const head = t("cashBook.check.proposal.why.invoice", { number: first.invoice.number, client: first.client || t("invoices.unknownCustomer"), total: eurCents(invoiceTotal(first.invoice)) })
    const reason = t(REASONS[first.named ?? "only"])
    // After a shortfall the reason is a sentence of its own.
    const rest = first.shortfall > 0 ? `${t("cashBook.check.proposal.short", { short: eurCents(first.shortfall) })} ${reason.charAt(0).toUpperCase()}${reason.slice(1)}` : reason
    return `${head} ${rest}${more}`
  }
  if (first.kind === "supplier") {
    return `${t("cashBook.check.proposal.why.supplier", { name: first.bill.expense.description, ref: first.bill.expense.documentRef ?? "", owed: eurCents(first.bill.owed) })}${more}`
  }
  return `${t("cashBook.check.proposal.why.recurring", { name: first.estimate.description, net: eurCents(first.net), vat: eurCents(first.vat), hasVat: first.vat > 0 ? "yes" : "no", cadence: (first.estimate.recurrenceMonths ?? 1) === 1 ? "month" : "other", every: first.estimate.recurrenceMonths ?? 1, month: formatYearMonth(first.month, "MMMM") })}${more}`
}

/**
 * One unmatched bank line: Add to Cash Book as before when nothing fits, else a button naming the likeliest
 * record (or, when two fit equally, one that opens the list) with the other candidates under the arrow.
 * Picking writes nothing: it opens Add Movement set to that record.
 */
function BankLineRow({
  line,
  day,
  openItems,
  onPick,
}: {
  line: { amount: number; description: string; matched: boolean }
  day: string
  openItems: OpenItems | undefined
  onPick: ((pays?: BankLinePays) => void) | undefined
}) {
  const t = useTranslations()
  const whyId = useId()
  const [menu, setMenu] = useState(false)
  const main = useRef<HTMLButtonElement>(null)
  const unmatched = !line.matched && onPick
  const { proposals, decided } = unmatched && openItems ? proposeFor(line, day, openItems) : { proposals: [], decided: false }
  const words = proposals.map((p) => proposalWords(t, p, Math.abs(line.amount)))
  return (
    <li className={cn("space-y-1", line.matched && "text-muted-foreground")}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 basis-48 break-words">
          {t("cashBook.check.bankLine", { description: line.description })}
          {line.matched && ` ${t("cashBook.check.matched")}`}
        </span>
        <span className="flex max-w-full items-center gap-2 max-sm:w-full">
          <span className="tabular-nums max-sm:mr-auto">{eurCents(line.amount)}</span>
          {unmatched && words.length === 0 && (
            <Button type="button" size="sm" variant="outline" className="max-sm:flex-1" aria-describedby={openItems ? whyId : undefined} onClick={() => onPick()}>
              {t("cashBook.check.add")}
            </Button>
          )}
          {unmatched && words.length > 0 && (
            <DropdownMenu open={menu} onOpenChange={setMenu}>
              <span className="inline-flex min-w-0 items-stretch max-sm:flex-1">
                <Button
                  ref={main}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-auto min-h-8 min-w-0 flex-1 whitespace-normal py-1 rounded-r-none border-r-0 bg-info-soft text-info-soft-foreground hover:bg-info-soft/70 pointer-coarse:min-h-11"
                  aria-describedby={whyId}
                  {...(!decided && { "aria-haspopup": "menu" as const, "aria-expanded": menu })}
                  onClick={() => (decided ? onPick(words[0].pays) : setMenu(true))}
                >
                  {decided ? words[0].label : t("cashBook.check.proposal.choose")}
                </Button>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-l-none bg-info-soft px-2 text-info-soft-foreground hover:bg-info-soft/70 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    aria-label={t("cashBook.check.proposal.more", { amount: eurCents(line.amount), date: dayLabel(day) })}
                  >
                    <ChevronDown aria-hidden className="h-3.5 w-3.5" />
                  </Button>
                </DropdownMenuTrigger>
              </span>
              <DropdownMenuContent
                align="end"
                className="w-[min(24rem,calc(100vw-1.5rem))]"
                // Opened by the main button when nothing is decided: Escape goes back to it, not to the arrow.
                onCloseAutoFocus={(e) => {
                  if (decided) return
                  e.preventDefault()
                  main.current?.focus()
                }}
              >
                {/* The proposal is the checked one; with no clear favourite none is. */}
                <DropdownMenuRadioGroup value={decided ? "0" : ""}>
                  {words.map((w, k) => (
                    <DropdownMenuRadioItem key={k} value={String(k)} className="items-start pointer-coarse:min-h-11" onSelect={() => onPick(w.pays)}>
                      <span>
                        <span className="block font-medium">{w.label}</span>
                        <span className="block text-xs text-muted-foreground">{w.sub}</span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="items-start pl-8 pointer-coarse:min-h-11" onSelect={() => onPick()}>
                  <span>
                    <span className="block font-medium">{t("cashBook.check.add")}</span>
                    <span className="block text-xs text-muted-foreground">{t("cashBook.check.proposal.addHint")}</span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>
      </div>
      {unmatched && openItems && (
        <p id={whyId} className="text-xs text-muted-foreground">
          {whyText(t, proposals, decided, line.amount)}
        </p>
      )}
    </li>
  )
}
