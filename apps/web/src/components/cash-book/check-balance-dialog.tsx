"use client"

import { isoDate } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { toast } from "@alter-ego/ui/use-toast"
import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"
import { useRef, useState, type DragEvent, type Ref } from "react"

import { checkDetailText, sinceText, statementText } from "@/components/cash-book/cash-words"
import { useUpdateCompanyAccount } from "@/hooks/use-company-accounts"
import { parseCamt053, StatementError, type BankStatement } from "@/lib/bank-statement"
import { checkAgainst, compareStatement, dayLabel, round2, rowsSinceCheck, statementCheck } from "@/lib/cash-book"
import { eurCents } from "@/lib/invoices"


import type { MovementPreset } from "@/components/cash-book/movement-dialog"
import type { CashRow, StatementCheck, StatementComparison } from "@/lib/cash-book"
import type { Translator } from "@/lib/translate"
import type { CompanyAccount } from "@/types"

type Typed = { bank: string; day: string }
/** What makes two bank lines the same line. */
const sig = (e: { day: string; amount: number; description: string }) => `${e.day}|${e.amount}|${e.description}`

/** "matches" green, a difference amber, the rest muted: the one look of a check. */
export function checkTone(check: StatementCheck): string {
  if (check.status === "matches") return "text-green-700 dark:text-green-400"
  if (check.status === "not_checked") return "text-muted-foreground"
  return "text-amber-700 dark:text-amber-400"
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
        {open && <CheckForm userId={userId} accounts={accounts} counted={counted} day={day} onAddLine={onAddLine} onClose={() => onOpenChange(false)} />}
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
  onClose,
}: {
  userId: string | undefined
  accounts: CompanyAccount[]
  counted: CashRow[]
  day: string | undefined
  onAddLine: ((preset: MovementPreset) => void) | undefined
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
                  onAdd={
                    onAddLine &&
                    ((line, lineDay, index, openNow) => {
                      setSent((s) => ({ ...s, [`${a.id}|${index}`]: openNow }))
                      onAddLine({
                        direction: line.amount > 0 ? "in" : "out",
                        bankLine: true,
                        amount: Math.abs(line.amount),
                        date: lineDay,
                        description: line.description,
                        accountId: a.id,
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
  onAdd,
}: {
  accountId: string
  comparison: StatementComparison
  statement: BankStatement
  sent: Record<string, number>
  onAdd: ((line: { amount: number; description: string }, day: string, index: number, openNow: number) => void) | undefined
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
      <p aria-live="polite" className={cn("font-medium", count === 0 ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400")}>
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
              <li key={i} className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1", l.matched && "text-muted-foreground")}>
                <span className="min-w-0 flex-1 basis-48 break-words">
                  {t("cashBook.check.bankLine", { description: l.description })}
                  {l.matched && ` ${t("cashBook.check.matched")}`}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums">{eurCents(l.amount)}</span>
                  {!l.matched && onAdd && (
                    <Button type="button" size="sm" variant="outline" onClick={() => onAdd(l, d.day, indexOf(d.day, i), open.get(sig({ ...l, day: d.day })) ?? 0)}>
                      {t("cashBook.check.add")}
                    </Button>
                  )}
                </span>
              </li>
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
