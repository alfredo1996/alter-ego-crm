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
import { useState, type DragEvent } from "react"

import { useUpdateCompanyAccount } from "@/hooks/use-company-accounts"
import { parseCamt053, type BankStatement } from "@/lib/bank-statement"
import { checkAgainst, checkDetail, compareStatement, dayLabel, round2, rowsSinceCheck, statementCheck, statementLabel } from "@/lib/cash-book"
import { eurCents } from "@/lib/invoices"


import type { MovementPreset } from "@/components/cash-book/movement-dialog"
import type { CashRow, StatementCheck, StatementComparison } from "@/lib/cash-book"
import type { CompanyAccount } from "@/types"

type Typed = { bank: string; day: string }
/** A bank line the owner sent to Add Movement: it reads Added once the Cash Book has it. */
const lineKey = (accountId: string, day: string, amount: number, description: string) => `${accountId}|${day}|${amount}|${description}`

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
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" onCloseAutoFocus={onCloseAutoFocus}>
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
  const updateAccount = useUpdateCompanyAccount(userId)
  const [today] = useState(() => isoDate(new Date()))
  const [typed, setTyped] = useState<Record<string, Typed>>(() =>
    Object.fromEntries(accounts.map((a) => [a.id, { bank: "", day: day ?? today }])),
  )
  const [error, setError] = useState<string | null>(null)
  // The statements stay in this form (nothing is stored), and the form stays mounted under Add Movement.
  const [statements, setStatements] = useState<Record<string, BankStatement>>({})
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({})
  const [sent, setSent] = useState<Set<string>>(new Set())
  const set = (id: string, patch: Partial<Typed>) => setTyped((t) => ({ ...t, [id]: { ...t[id], ...patch } }))
  const parsed = (t: Typed) => (t.bank.trim() !== "" && Number.isFinite(Number(t.bank)) && t.day ? round2(Number(t.bank)) : null)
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
      setFileErrors((f) => ({ ...f, [a.id]: e instanceof Error ? e.message : "This file can't be read." }))
    }
  }

  const save = async () => {
    const filled = accounts.filter((a) => parsed(typed[a.id]) !== null)
    if (filled.length === 0) return setError("Type at least one bank balance.")
    if (filled.some((a) => typed[a.id].day > today)) return setError("A statement can't be dated in the future.")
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
          const answer = `${a.name}: ${statementLabel(checkAgainst(a, counted, parsed(typed[a.id])!, typed[a.id].day), eurCents)}`
          const kept = newer(a)
          return kept ? `${answer}, not saved: the ${dayLabel(kept)} check is newer.` : `${answer}.`
        })
        .join(" "),
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Check Balance</DialogTitle>
        <DialogDescription>
          Type the balance on each bank statement. The app compares it with the Cash Book at the end of the same day.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {accounts.map((a) => {
          const t = typed[a.id]
          const bank = parsed(t)
          const check = bank === null ? null : checkAgainst(a, counted, bank, t.day)
          const last = statementCheck(a, counted)
          const kept = newer(a)
          const { rows, since } = check && check.status !== "matches" ? rowsSinceCheck(a, counted, t.day) : { rows: [], since: "" }
          const detail = check && checkDetail(check, eurCents)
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
                <p className={cn("text-xs", checkTone(last))}>Last check: {statementLabel(last, eurCents)}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`file-${a.id}`}>Bank Statement</Label>
                <Input
                  id={`file-${a.id}`}
                  type="file"
                  accept=".xml,application/xml,text/xml"
                  aria-describedby={`file-hint-${a.id}`}
                  onChange={(e) => {
                    void load(a, e.target.files?.[0])
                    e.target.value = "" // The same file can be chosen again.
                  }}
                />
                <p id={`file-hint-${a.id}`} className="text-xs text-muted-foreground">
                  Drop or choose the statement as CAMT.053 (XML). It stays in this window and fills in the balance and the day.
                </p>
                {fileErrors[a.id] && (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {fileErrors[a.id]}
                  </p>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`bank-${a.id}`}>Bank Balance</Label>
                  <Input
                    id={`bank-${a.id}`}
                    type="number"
                    step="0.01"
                    inputMode="decimal"
                    className="text-right tabular-nums"
                    value={t.bank}
                    onChange={(e) => {
                      setError(null)
                      set(a.id, { bank: e.target.value })
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`day-${a.id}`}>On</Label>
                  <Input
                    id={`day-${a.id}`}
                    type="date"
                    max={today}
                    value={t.day}
                    onChange={(e) => set(a.id, { day: e.target.value })}
                  />
                </div>
              </div>
              {/* Always mounted: a live region that arrives with its text is often not read. */}
              <div aria-live="polite" className="space-y-1 text-sm">
                {check && (
                  <>
                    <p className={cn("font-medium", checkTone(check))}>{statementLabel(check, eurCents)}</p>
                    <p className="text-muted-foreground">
                      Cash Book at the end of {dayLabel(check.day)}: {eurCents(check.book)} · Bank: {eurCents(check.bank)}
                    </p>
                    {detail && <p className="text-muted-foreground">{detail}</p>}
                    {kept && (
                      <p className="text-muted-foreground">
                        Earlier than the last check, on {dayLabel(kept)}: compared only. Save Check keeps that one.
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
                    ((line, lineDay) => {
                      setSent((s) => new Set(s).add(lineKey(a.id, lineDay, line.amount, line.description)))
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
              {!comparison && rows.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                    {rows.length} {rows.length === 1 ? "row" : "rows"} {since}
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
          Cancel
        </Button>
        <Button type="button" disabled={updateAccount.isPending} onClick={save}>
          Save Check
        </Button>
      </DialogFooter>
    </>
  )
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
  sent: Set<string>
  onAdd: ((line: { amount: number; description: string }, day: string) => void) | undefined
}) {
  const { opening, days, onlyDayDiffers, count } = comparison
  // A line sent to Add Movement that the Cash Book has by now.
  const open = new Set(days.flatMap((d) => d.bankLines.filter((l) => !l.matched).map((l) => lineKey(accountId, d.day, l.amount, l.description))))
  const added = statement.entries.filter((e) => {
    const k = lineKey(accountId, e.day, e.amount, e.description)
    return sent.has(k) && !open.has(k)
  })
  return (
    <div className="space-y-3 text-sm">
      <p aria-live="polite" className={cn("font-medium", count === 0 ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400")}>
        {count === 0 ? "The statement matches the Cash Book." : `${count} ${count === 1 ? "day differs" : "days differ"}`}
      </p>
      {opening && (
        <p>
          The statement opens at {eurCents(opening.bank)} and the Cash Book had {eurCents(opening.book)} on {dayLabel(opening.day)}, the day before it:
          the gap is older than the statement.
        </p>
      )}
      {days.map((d) => (
        <div key={d.day} className="space-y-1 rounded-md border p-3">
          <h4 className="font-medium">
            {dayLabel(d.day)} · Bank {eurCents(d.bank)} · Cash Book {eurCents(d.book)}
          </h4>
          <ul className="space-y-1" aria-label={`Bank lines on ${dayLabel(d.day)}`}>
            {d.bankLines.map((l, i) => (
              <li key={i} className={cn("flex items-center justify-between gap-3", l.matched && "text-muted-foreground")}>
                <span className="min-w-0 truncate">
                  Bank · {l.description}
                  {l.matched && " (matched)"}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums">{eurCents(l.amount)}</span>
                  {!l.matched && onAdd && (
                    <Button type="button" size="sm" variant="outline" onClick={() => onAdd(l, d.day)}>
                      Add to Cash Book
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <ul className="space-y-1" aria-label={`Cash Book rows on ${dayLabel(d.day)}`}>
            {d.bookLines.map((l) => (
              <li key={l.key} className={cn("flex justify-between gap-3", l.matched && "text-muted-foreground")}>
                <span className="min-w-0 truncate">
                  Cash Book · {l.description}
                  {l.matched && " (matched)"}
                </span>
                <span className="shrink-0 tabular-nums">{eurCents(l.delta)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {onlyDayDiffers.length > 0 && (
        <div>
          <p className="font-medium">Only the day differs (not counted)</p>
          <ul className="space-y-1 text-muted-foreground">
            {onlyDayDiffers.map((p, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">
                  {p.description}: bank {dayLabel(p.bankDay)}, Cash Book {dayLabel(p.bookDay)}
                </span>
                <span className="shrink-0 tabular-nums">{eurCents(p.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {added.length > 0 && (
        <ul className="space-y-1 text-muted-foreground" aria-label="Added">
          {added.map((e, i) => (
            <li key={i} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                Added · {dayLabel(e.day)} · {e.description}
              </span>
              <span className="shrink-0 tabular-nums">{eurCents(e.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
