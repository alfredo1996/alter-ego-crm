"use client"

import { onlyChanged, same } from "@alter-ego/kernel/changes"
import { formatYearMonth, parseYearMonth } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { cn } from "@alter-ego/ui/utils"
import { format, subMonths } from "date-fns"
import { ArrowLeft, ArrowRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { useRef, useState } from "react"

import { useMounted } from "@/hooks/use-mounted"
import { useCrmMessages } from "@/lib/crm-messages"
import { monthsFrom } from "@/lib/engagement-burndown"
import { followStep, saveStep, soleTitle, type StepDraft } from "@/lib/solutions"

import type { SolutionStep, SolutionStepPayer } from "@/types"

/** How a write of the road ended. "closed": its window went while the road was read. */
export type RoadWrite = "saved" | "changed" | "failed" | "closed"

/** The fields as a step fills them; a step still to be added takes the defaults. */
function draftOf(step: SolutionStep | undefined, today: string): StepDraft {
  return {
    title: step?.title ?? "",
    state: step?.state ?? "next",
    fromMonth: step?.fromMonth ?? today.slice(0, 7),
    toMonth: step?.toMonth ?? "",
    paidBy: step?.paidBy ?? null,
    goal: step?.goal ?? "",
    outcome: step?.outcome ?? "",
    doneOn: step?.state === "done" ? (step.doneOn ?? "") : today,
  }
}

/** A contract or an opportunity of the solution's client that can pay for a step. */
export interface StepPayerOption extends SolutionStepPayer {
  label: string
}

const NONE = "none"
const STATES: StepDraft["state"][] = ["done", "now", "next", "later"]

/** State as four segments: a radio group, so the arrow keys move and choose. */
function StateRadios({ value, onChange }: { value: StepDraft["state"]; onChange: (state: StepDraft["state"]) => void }) {
  const t = useTranslations()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  return (
    <div role="radiogroup" aria-labelledby="step-state" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
      {STATES.map((state, i) => (
        <button
          key={state}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="radio"
          aria-checked={value === state}
          tabIndex={value === state ? 0 : -1}
          onClick={() => onChange(state)}
          onKeyDown={(e) => {
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
            if (!step) return
            e.preventDefault()
            const to = (i + step + STATES.length) % STATES.length
            onChange(STATES[to])
            refs.current[to]?.focus()
          }}
          className={cn(
            "min-h-11 rounded-md px-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9",
            value === state ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t(`solutionPage.state.${state}`)}
        </button>
      ))}
    </div>
  )
}

/** A month as a Select (a month input is a free-text box in some desktop browsers): a year back to three ahead, and the value it holds. */
function MonthSelect({ id, value, today, optional, onChange }: { id: string; value: string; today: string; optional?: boolean; onChange: (month: string) => void }) {
  const t = useTranslations()
  const start = format(subMonths(parseYearMonth(today.slice(0, 7)), 12), "yyyy-MM")
  const months = [...new Set([...monthsFrom(start, 49), ...(value ? [value] : [])])].sort()
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {optional && <SelectItem value={NONE}>{t("solutionPage.step.noEnd")}</SelectItem>}
        {months.map((m) => (
          <SelectItem key={m} value={m}>
            {formatYearMonth(m)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const key = (p: SolutionStepPayer) => `${p.type}:${p.id}`

interface Props {
  /** The step being edited; "new" adds one at the end; null = closed. */
  index: number | "new" | null
  /** Changes at each opening, so a draft never outlives the dialog it was typed in. */
  session: number
  steps: SolutionStep[]
  solutionName: string
  payers: StepPayerOption[]
  /** How a payer the client does not list as open reads in Paid by (a won opportunity: its contract). */
  payerLabel: (payer: SolutionStepPayer) => string
  /** The road is being written: Move Earlier and Move Later wait. */
  busy: boolean
  today: string
  /**
   * Writes the road, only if it is still `shown`: "changed" wrote nothing and read it again.
   * `stillOpen` is asked once it has been read.
   */
  onSave: (shown: SolutionStep[], steps: SolutionStep[], stillOpen: () => boolean) => Promise<RoadWrite>
  onMove: (from: number, to: number) => void
  /** The step as shown, where it is, and whether its title named it alone. */
  onDelete: (step: SolutionStep, index: number, sole: boolean) => void
  onClose: () => void
}

export function StepDialog({ index, session, ...rest }: Props) {
  return (
    <Dialog open={index !== null} onOpenChange={(o) => !o && rest.onClose()}>
      {index !== null && <StepBody key={session} index={index} {...rest} />}
    </Dialog>
  )
}

function StepBody({ index, steps, solutionName, payers, payerLabel, busy, today, onSave, onMove, onDelete, onClose }: Omit<Props, "session" | "index"> & { index: number | "new" }) {
  const t = useTranslations()
  const messages = useCrmMessages()
  // The step opened on, and where it was last found: chat may write the road behind the dialog.
  const [opened, setOpened] = useState(() => (index === "new" ? undefined : { step: steps[index], sole: soleTitle(steps, steps[index].title) }))
  const [found, setFound] = useState(index === "new" ? -1 : index)
  const [draft, setDraft] = useState<StepDraft>(() => draftOf(opened?.step, today))
  const at = opened ? followStep(steps, opened.step, found, opened.sole) : -1
  const step = opened && at !== -1 ? steps[at] : opened?.step
  const sole = at !== -1 && soleTitle(steps, steps[at].title)
  // A field left alone takes what the step holds now; one typed here stays.
  if (opened && at !== -1 && (at !== found || sole !== opened.sole || !same(steps[at], opened.step))) {
    setOpened({ step: steps[at], sole })
    setFound(at)
    setDraft({ ...draftOf(steps[at], today), ...onlyChanged(draftOf(opened.step, today), draft, [["state", "doneOn"]]) })
  }
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const mounted = useMounted()
  // A message about the last click does not outlive the next change.
  const set = (patch: Partial<StepDraft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setErrors([])
  }
  const position = index === "new" ? steps.length + 1 : (at === -1 ? found : at) + 1
  // Removed or renamed meanwhile; not while a write of this dialog's own is landing.
  const gone = index !== "new" && at === -1 && !saving && !busy
  // A payer the step already has but the client no longer offers (a lost opportunity) stays choosable.
  const options = step?.paidBy && !payers.some((p) => key(p) === key(step.paidBy!)) ? [...payers, { ...step.paidBy, label: payerLabel(step.paidBy) }] : payers

  function move(to: number) {
    setErrors([])
    onMove(at, to)
  }

  async function submit() {
    if (index !== "new" && at === -1) return
    const result = saveStep(steps, index === "new" ? null : at, draft, today, t, messages)
    if ("errors" in result) return setErrors(result.errors)
    setErrors([])
    setSaving(true)
    const saved = await onSave(steps, result.steps, () => mounted.current)
    setSaving(false)
    if (saved === "failed") setErrors([t("consulting.meeting.saveFailed")])
    if (saved === "changed") setErrors([`${t("solutionPage.road.changed")} ${t("solutionPage.road.saveAgain")}`])
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="pr-6">{index === "new" ? t("solutionPage.step.add") : t("solutionPage.step.edit")}</DialogTitle>
        <DialogDescription>
          {index === "new"
            ? t("solutionPage.step.descNew", { position, name: solutionName })
            : t("solutionPage.step.descEdit", { position, total: Math.max(steps.length, position), name: solutionName })}
        </DialogDescription>
      </DialogHeader>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="step-title">{t("solutionPage.step.title")}</Label>
          <Input id="step-title" value={draft.title} maxLength={200} autoFocus={index === "new"} onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="space-y-2">
          <span id="step-state" className="text-sm leading-none font-medium">
            {t("solutionPage.step.state")}
          </span>
          <StateRadios value={draft.state} onChange={(state) => set({ state })} />
          <p className="text-xs text-muted-foreground">
            {t("solutionPage.step.stateHint")}
          </p>
        </div>
        {draft.state === "done" && (
          <div className="space-y-2">
            <Label htmlFor="step-done-on">{t("solutionPage.step.doneOn")}</Label>
            <Input id="step-done-on" type="date" max={today} className="w-44" value={draft.doneOn} onChange={(e) => set({ doneOn: e.target.value })} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="step-from">{t("solutionPage.step.from")}</Label>
            <MonthSelect id="step-from" value={draft.fromMonth} today={today} onChange={(fromMonth) => set({ fromMonth })} />
          </div>
          <div className="min-w-0 space-y-2">
            <Label htmlFor="step-to">{t("solutionPage.step.to")}</Label>
            <MonthSelect id="step-to" value={draft.toMonth} today={today} optional onChange={(toMonth) => set({ toMonth })} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="step-paid-by">{t("solutionPage.step.paidBy")}</Label>
          <Select
            value={draft.paidBy ? key(draft.paidBy) : NONE}
            onValueChange={(v) => {
              const hit = options.find((p) => key(p) === v)
              set({ paidBy: hit ? { type: hit.type, id: hit.id } : null })
            }}
          >
            <SelectTrigger id="step-paid-by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("solutionPage.step.nobody")}</SelectItem>
              {options.map((p) => (
                <SelectItem key={key(p)} value={key(p)}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {t("solutionPage.step.paidByHint")}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="step-goal">{t("solutionPage.step.goal")}</Label>
          <Textarea id="step-goal" rows={2} maxLength={1000} value={draft.goal} onChange={(e) => set({ goal: e.target.value })} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="step-outcome">{t("solutionPage.step.outcome")}</Label>
          <Textarea
            id="step-outcome"
            rows={2}
            maxLength={1000}
            value={draft.outcome}
            placeholder={t("solutionPage.step.outcomePlaceholder")}
            onChange={(e) => set({ outcome: e.target.value })}
          />
        </div>
        {(gone || errors.length > 0) && (
          <ul role="alert" className="space-y-1 text-sm text-destructive">
            {(gone ? [t("solutionPage.road.stepGone")] : errors).map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        {index !== "new" && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy || at <= 0} onClick={() => move(at - 1)}>
              <ArrowLeft aria-hidden /> {t("solutionPage.step.earlier")}
            </Button>
            <Button type="button" variant="outline" disabled={busy || at === -1 || at === steps.length - 1} onClick={() => move(at + 1)}>
              {t("solutionPage.step.later")} <ArrowRight aria-hidden />
            </Button>
          </div>
        )}
        <DialogFooter className="sm:justify-between">
          {index !== "new" ? (
            <Button type="button" variant="ghost" className="text-destructive" onClick={() => onDelete(step!, at === -1 ? found : at, opened!.sole)}>
              {t("solutionPage.step.delete")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("consulting.common.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {t("solutionPage.step.save")}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
