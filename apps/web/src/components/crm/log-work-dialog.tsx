"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { toast } from "@alter-ego/ui/use-toast"
import { useTranslations } from "next-intl"
import { useMemo, useState } from "react"

import { useCreateJournalEntry, useUpdateJournalEntry } from "@/hooks/use-journal"
import { useCrmMessages } from "@/lib/crm-messages"
import { linesOf, stepNumberOf } from "@/lib/solution-journal"
import { nowStep } from "@/lib/solutions"
import { JOURNAL_LINE_MAX, JOURNAL_TEXT_MAX, journalEntrySchemas } from "@/types/schemas"

import type { JournalEntry, Solution } from "@/types"

const NO_STEP = "none"

interface Props {
  /** The entry being edited; "new" files one; null = closed. */
  entry: JournalEntry | "new" | null
  /** Changes at each opening, so a draft never outlives the dialog it was typed in. */
  session: number
  solution: Solution
  userId: string | undefined
  today: string
  onClose: () => void
}

export function LogWorkDialog({ entry, session, ...rest }: Props) {
  return (
    <Dialog open={entry !== null} onOpenChange={(o) => !o && rest.onClose()}>
      {entry !== null && <LogWorkBody key={session} entry={entry} {...rest} />}
    </Dialog>
  )
}

function LogWorkBody({ entry, solution, userId, today, onClose }: Omit<Props, "session" | "entry"> & { entry: JournalEntry | "new" }) {
  const t = useTranslations("journalDialog")
  const tAll = useTranslations()
  const messages = useCrmMessages()
  const schemas = useMemo(() => journalEntrySchemas(messages), [messages])
  const create = useCreateJournalEntry(userId)
  const update = useUpdateJournalEntry(userId)
  const editing = entry === "new" ? null : entry
  // A decision entry is one line; a new session defaults to the Now step.
  const isDecision = editing?.kind === "decision"
  const now = nowStep(solution.steps)
  const [date, setDate] = useState(editing?.date ?? today)
  const [did, setDid] = useState(editing?.text ?? "")
  const [decided, setDecided] = useState(editing?.decisions.join("\n") ?? "")
  const [links, setLinks] = useState(editing?.links.join("\n") ?? "")
  const [next, setNext] = useState(editing?.next ?? "")
  const [step, setStep] = useState(
    editing ? String(stepNumberOf(solution.steps, editing.stepTitle) ?? NO_STEP) : now ? String(solution.steps.indexOf(now) + 1) : NO_STEP,
  )
  const [errors, setErrors] = useState<string[]>([])
  const saving = create.isPending || update.isPending

  async function submit() {
    const stepTitle = step === NO_STEP ? null : (solution.steps[Number(step) - 1]?.title ?? null)
    // An entry whose step left the road keeps the title it was filed under unless another is picked.
    const kept = editing?.stepTitle && step === NO_STEP && stepNumberOf(solution.steps, editing.stepTitle) === null ? editing.stepTitle : stepTitle
    const fields = {
      date,
      text: did,
      stepTitle: kept,
      ...(isDecision ? {} : { decisions: linesOf(decided), links: linesOf(links), next: next.trim() || null }),
    }
    const parsed = editing
      ? schemas.update.safeParse(fields)
      : schemas.create.safeParse({ solutionId: solution.id, clientId: solution.clientId, kind: "work", ...fields })
    if (!parsed.success) {
      const field: Record<string, string> = { date: t("date"), text: isDecision ? t("decision") : t("did"), decisions: t("decided"), links: t("links"), next: t("next"), stepTitle: t("step") }
      return setErrors(
        parsed.error.issues.map((i) => {
          const label = field[String(i.path[0])]
          return label ? `${label}: ${i.message.charAt(0).toLowerCase()}${i.message.slice(1)}` : i.message
        }),
      )
    }
    setErrors([])
    try {
      if (editing) await update.mutateAsync({ id: editing.id, input: parsed.data })
      else await create.mutateAsync(parsed.data as Parameters<typeof create.mutateAsync>[0])
      toast({ title: editing ? t("saved") : t("logged") })
      onClose()
    } catch {
      setErrors([tAll("consulting.meeting.saveFailed")])
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="pr-6">{editing ? (isDecision ? t("titleDecision") : t("titleEdit")) : t("title")}</DialogTitle>
        <DialogDescription>
          {editing ? t("descEdit", { date: editing.date, name: solution.name }) : t("descNew", { name: solution.name })}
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
          <Label htmlFor="log-date">{t("date")}</Label>
          <Input id="log-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="log-did">{isDecision ? t("decision") : t("did")}</Label>
          <Textarea id="log-did" rows={3} autoFocus maxLength={JOURNAL_TEXT_MAX} value={did} onChange={(e) => setDid(e.target.value)} />
        </div>
        {!isDecision && (
          <>
            <div className="space-y-2">
              <Label htmlFor="log-decided">{t("decided")}</Label>
              <Textarea id="log-decided" rows={2} value={decided} onChange={(e) => setDecided(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t("decidedHint")}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="log-links">{t("links")}</Label>
              <Textarea id="log-links" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t("linksHint")}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="log-next">{t("next")}</Label>
              <Input id="log-next" value={next} maxLength={JOURNAL_LINE_MAX} onChange={(e) => setNext(e.target.value)} />
            </div>
          </>
        )}
        <div className="space-y-2">
          <Label htmlFor="log-step">{t("step")}</Label>
          <Select value={step} onValueChange={setStep}>
            <SelectTrigger id="log-step">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_STEP}>{editing?.stepTitle && stepNumberOf(solution.steps, editing.stepTitle) === null ? t("gone", { title: editing.stepTitle }) : t("noStep")}</SelectItem>
              {solution.steps.map((s, i) => (
                <SelectItem key={i} value={String(i + 1)}>
                  {t("stepOption", { n: i + 1, title: s.title, now: s.state === "now" ? "yes" : "no" })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {errors.length > 0 && (
          <ul role="alert" className="space-y-1 text-sm text-destructive">
            {errors.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {tAll("consulting.common.cancel")}
          </Button>
          <Button type="submit" disabled={saving}>
            {editing ? t("saveEntry") : t("title")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
