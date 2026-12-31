"use client"

import { onlyChanged } from "@alter-ego/kernel/changes"
import { eur } from "@alter-ego/kernel/currency"
import { quarterMonths, formatYearMonth } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { format } from "date-fns"
import { Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useId, useMemo, useState } from "react"

import { AssignmentMeter } from "@/components/crm/assignment-meter"
import { useAllocations } from "@/hooks/use-allocations"
import { useAssignments, useCreateAssignment, useDeleteAssignment, useUpdateAssignment } from "@/hooks/use-assignments"
import { useAuth } from "@/hooks/use-auth"
import { useClients } from "@/hooks/use-clients"
import { useCollaborators } from "@/hooks/use-collaborators"
import { useEngagements } from "@/hooks/use-engagements"
import { useTimecards } from "@/hooks/use-timecards"
import { countedIn, liveAssignments, onContract, planOver } from "@/lib/assignment-plan"
import { assignmentUsage } from "@/lib/assignments"
import { useCrmMessages } from "@/lib/crm-messages"
import { rateAt } from "@/lib/engagement-burndown"
import { contractUnit, engagementLabel, perDay, rateIn } from "@/lib/engagements"
import { planCells } from "@/lib/timecards"
import { english, type Translator } from "@/lib/translate"
import { assignmentSchemas } from "@/types/schemas"

import type { Assignment, Collaborator, ContractUnit, Engagement } from "@/types"

const mon = (m: string) => formatYearMonth(m, "MMM yyyy")
const n = (x: number) => Number(x.toFixed(2))

/** "4 days a month, 6 in Nov": the default and the overrides inside the run. */
function daysLine(a: Assignment, t: Translator = english): string {
  const overrides = Object.entries(a.monthDays)
    .filter(([m]) => m >= a.from && (!a.until || m <= a.until))
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([m, d]) => t("collaborators.assignments.override", { n: n(d), month: formatYearMonth(m, "MMM") }))
  return [t("collaborators.assignments.daysLine", { n: n(a.defaultDays) }), ...overrides].join(", ")
}

/** What the form's fields write, in days whatever unit they are typed in. */
const termsOf = (f: { rate: string; from: string; until: string; days: string }, unit: ContractUnit) => ({
  dailyRate: (Number(f.rate) || 0) * perDay(unit),
  from: f.from,
  until: f.until || null,
  defaultDays: Number(f.days) / perDay(unit),
})

/**
 * The dialog's On Contracts section: this collaborator's assignments (a contract, a cost rate in its
 * unit, from and until, days a month), each with its usage, and the quarter's planned cost. Saved at
 * once, like the fee changes of Add Change are not: an assignment is its own record.
 */
export function CollaboratorAssignments({ collaborator, onDirtyChange }: { collaborator: Collaborator; onDirtyChange?: (dirty: boolean) => void }) {
  const t = useTranslations()
  const messages = useCrmMessages()
  const createAssignmentSchema = useMemo(() => assignmentSchemas(messages).create, [messages])
  const { user } = useAuth()
  const id = useId()
  const { data: assignments = [] } = useAssignments(user?.id)
  const { data: engagements = [] } = useEngagements(user?.id)
  const { data: clients = [] } = useClients(user?.id)
  const { data: timecards = [] } = useTimecards(user?.id)
  const { data: collaborators = [] } = useCollaborators(user?.id)
  const { data: allocations = [] } = useAllocations(user?.id)
  const create = useCreateAssignment(user?.id)
  const update = useUpdateAssignment(user?.id)
  const remove = useDeleteAssignment(user?.id)

  const today = format(new Date(), "yyyy-MM-dd")
  const thisMonth = today.slice(0, 7)
  // `opened`: what an edit's Save compares with, as the fields read when Edit was pressed.
  const [form, setForm] = useState<{ editing: Assignment | null; opened?: ReturnType<typeof termsOf> } | null>(null)
  const [engagementId, setEngagementId] = useState("")
  const [rate, setRate] = useState("")
  const [from, setFrom] = useState(thisMonth)
  const [until, setUntil] = useState("")
  const [days, setDays] = useState("")
  const [error, setError] = useState<string | null>(null)

  const mine = assignments.filter((a) => a.collaboratorId === collaborator.id)
  const byId = new Map(engagements.map((e) => [e.id, e]))
  const clientName = (e: Engagement) => clients.find((c) => c.id === e.clientId)?.name ?? ""
  const contractName = (e: Engagement) => `${clientName(e)} · ${engagementLabel(e)}`
  const open = (editing: Assignment | null) => {
    const e = editing ? byId.get(editing.engagementId) : undefined
    const fields = {
      rate: editing && e ? String(n(editing.dailyRate / perDay(contractUnit(e)))) : "",
      from: editing?.from ?? thisMonth,
      until: editing?.until ?? "",
      days: editing && e ? String(n(editing.defaultDays * perDay(contractUnit(e)))) : "",
    }
    setForm({ editing, opened: termsOf(fields, e ? contractUnit(e) : "day") })
    setEngagementId(editing?.engagementId ?? "")
    setRate(fields.rate)
    setFrom(fields.from)
    setUntil(fields.until)
    setDays(fields.days)
    setError(null)
  }

  const picked = byId.get(engagementId)
  const unit = picked ? contractUnit(picked) : "day"
  const taken = new Set(mine.map((a) => a.engagementId))
  const choices = engagements.filter((e) => (e.isActive || (e.endMonth && e.endMonth >= thisMonth)) && (form?.editing ? e.id === engagementId : !taken.has(e.id)))
  const terms = termsOf({ rate, from, until, days }, unit)
  const { dailyRate } = terms
  const billed = picked ? rateAt(picked, from) : 0

  const save = () => {
    const input = { collaboratorId: collaborator.id, engagementId, ...terms }
    const parsed = createAssignmentSchema.safeParse(input)
    if (!parsed.success) {
      setError(parsed.error.issues[0].message)
      return
    }
    const done = { onSuccess: () => setForm(null) }
    if (!form?.editing) return create.mutate(input, done)
    // From and Until are checked against each other.
    const changed = onlyChanged(form.opened ?? terms, terms, [["from", "until"]])
    if (Object.keys(changed).length === 0) return setForm(null)
    update.mutate({ id: form.editing.id, input: changed }, done)
  }

  // The form is "dirty" once something is typed or picked: the dialog's Save must not drop it.
  const dirty =
    !!form &&
    (form.editing
      ? rate !== String(n(form.editing.dailyRate / perDay(unit))) || from !== form.editing.from || until !== (form.editing.until ?? "") || Number(days) !== n(form.editing.defaultDays * perDay(unit))
      : !!(engagementId || rate || days || until))
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])

  const now = new Date()
  const q = (Math.floor(now.getMonth() / 3) + 1) as 1 | 2 | 3 | 4
  const cells = planCells(engagements, allocations, thisMonth)
  const live = liveAssignments(assignments, collaborators)
  const plan = planOver(
    mine,
    cells,
    quarterMonths(now.getFullYear(), q),
    (a, m) => {
      const e = byId.get(a.engagementId)
      return e ? rateAt(e, m) : 0
    },
    live,
  )

  return (
    <fieldset className="space-y-3 rounded-lg border p-3.5">
      <div className="flex items-center justify-between gap-3">
        <legend className="text-sm font-medium">{t("collaborators.assignments.title")}</legend>
        {!form && (
          <Button type="button" variant="ghost" size="sm" onClick={() => open(null)}>
            <Plus aria-hidden /> {t("collaborators.assignments.assign")}
          </Button>
        )}
      </div>

      {mine.length === 0 && !form && <p className="text-meta text-muted-foreground">{t("collaborators.assignments.none")}</p>}

      {mine.map((a) => {
        const e = byId.get(a.engagementId)
        if (!e) return null
        const eUnit = contractUnit(e)
        return (
          <div key={a.id} className="space-y-1.5 rounded-md bg-muted px-3 py-2.5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium [overflow-wrap:anywhere]">{contractName(e)}</span>
              <span className="flex shrink-0 gap-1">
                <Button type="button" variant="ghost" size="sm" aria-label={t("collaborators.assignments.editAria", { name: contractName(e) })} onClick={() => open(a)}>
                  {t("collaborators.assignments.edit")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("collaborators.assignments.removeAria", { name: contractName(e) })}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(a.id)}
                >
                  {t("collaborators.assignments.remove")}
                </Button>
              </span>
            </div>
            <p className="text-meta tabular-nums text-subtle-foreground">
              {t("collaborators.assignments.line", {
                rate: rateIn(a.dailyRate, contractUnit(e)),
                from: mon(a.from),
                until: a.until ? mon(a.until) : t("collaborators.card.contractEnd"),
                days: daysLine(a, t),
                billed: rateIn(rateAt(e, thisMonth), contractUnit(e)),
              })}
            </p>
            <AssignmentMeter
              label={t("collaborators.card.meterLabel", { unit: eUnit, name: contractName(e) })}
              usage={assignmentUsage(a, e, timecards, today, countedIn(a, onContract(live, e.id), cells, thisMonth))}
              unit={eUnit}
            />
          </div>
        )
      })}

      {form && (
        <div
          role="group"
          className="space-y-3 rounded-md border border-dashed p-3"
          aria-label={t(form.editing ? "collaborators.assignments.editGroup" : "collaborators.assignments.newGroup")}
          onKeyDown={(ev) => {
            // Enter in a field saves the assignment, not the collaborator form this sits in.
            if (ev.key === "Enter" && (ev.target as HTMLElement).tagName === "INPUT") {
              ev.preventDefault()
              save()
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={`${id}-contract`}>{t("collaborators.assignments.contract")}</Label>
            <Select value={engagementId} onValueChange={setEngagementId} disabled={!!form.editing}>
              <SelectTrigger id={`${id}-contract`}>
                <SelectValue placeholder={t("collaborators.assignments.pick")} />
              </SelectTrigger>
              <SelectContent>
                {choices.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {contractName(e)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor={`${id}-rate`}>{t("collaborators.assignments.rate", { unit })}</Label>
              <Input id={`${id}-rate`} type="number" inputMode="decimal" min="0" step="any" placeholder="280" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-days`}>{t("collaborators.assignments.daysMonth", { unit })}</Label>
              <Input id={`${id}-days`} type="number" inputMode="decimal" min="0" max={31 * perDay(unit)} step="any" placeholder="4" value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-from`}>{t("collaborators.assignments.from")}</Label>
              <Input id={`${id}-from`} type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-until`}>{t("collaborators.assignments.until")}</Label>
              <Input id={`${id}-until`} type="month" value={until} onChange={(e) => setUntil(e.target.value)} />
            </div>
          </div>
          {picked && dailyRate > 0 && (
            <p className="text-meta tabular-nums text-subtle-foreground" role="status">
              {t("collaborators.assignments.margin", {
                client: clientName(picked),
                rate: rateIn(billed, unit),
                amount: eur((billed - dailyRate) / perDay(unit)),
                unit,
                percent: billed > 0 ? `${Math.round(((billed - dailyRate) / billed) * 100)}%` : "—",
              })}
            </p>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setForm(null)}>{t("collaborators.assignments.cancel")}</Button>
            <Button type="button" onClick={save} disabled={create.isPending || update.isPending}>{t(form.editing ? "collaborators.assignments.save" : "collaborators.assignments.add")}</Button>
          </div>
        </div>
      )}

      {mine.length > 0 && (
        <p className="text-sm text-subtle-foreground tabular-nums" aria-label={t("collaborators.assignments.preview")}>
          {t.rich("collaborators.assignments.previewLine", {
            q,
            year: now.getFullYear(),
            cost: eur(plan.cost),
            days: t("consulting.common.quantity", { unit: "day", n: n(plan.days) }),
            margin: eur(plan.billed - plan.cost),
            b: (chunks) => <b className="text-foreground">{chunks}</b>,
          })}
        </p>
      )}
    </fieldset>
  )
}
