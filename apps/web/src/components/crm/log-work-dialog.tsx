"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@alter-ego/ui/ui/dialog"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { toast } from "@alter-ego/ui/use-toast"
import { useTranslations } from "next-intl"
import { useMemo, useRef, useState } from "react"

import { useCreateJournalEntry, useUpdateJournalEntry } from "@/hooks/use-journal"
import { useCrmMessages } from "@/lib/crm-messages"
import { engagementLabel } from "@/lib/engagements"
import { byMoment, linkOptions, replacementOf } from "@/lib/journal-threads"
import { entryName, linesOf, stepNumberOf } from "@/lib/solution-journal"
import { nowStep } from "@/lib/solutions"
import { JOURNAL_LINE_MAX, JOURNAL_TEXT_MAX, journalEntrySchemas } from "@/types/schemas"

import type { Engagement, JournalEntry, JournalKind, Solution } from "@/types"

const NO_STEP = "none"
const NONE = "none"

interface Props {
  /** The entry being edited; "new" files one; null = closed. */
  entry: JournalEntry | "new" | null
  /** Changes at each opening, so a draft never outlives the dialog it was typed in. */
  session: number
  solution: Solution
  /** The whole journal: what an entry may continue or replace. */
  entries: JournalEntry[]
  /** The contracts of the solution's client. */
  engagements: Engagement[]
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

function LogWorkBody({ entry, solution, entries, engagements, userId, today, onClose }: Omit<Props, "session" | "entry"> & { entry: JournalEntry | "new" }) {
  const t = useTranslations("journalDialog")
  const tAll = useTranslations()
  const messages = useCrmMessages()
  const schemas = useMemo(() => journalEntrySchemas(messages), [messages])
  const create = useCreateJournalEntry(userId)
  const update = useUpdateJournalEntry(userId)
  const editing = entry === "new" ? null : entry
  // A decision entry is one line; a new session defaults to the Now step. The kind of a filed entry never changes.
  const [kind, setKind] = useState<JournalKind>(editing?.kind ?? "work")
  const isDecision = kind === "decision"
  const [contract, setContract] = useState((editing ? editing.engagementId : solution.engagementId) ?? NONE)
  const [time, setTime] = useState(editing?.time ?? "")
  const timeInput = useRef<HTMLInputElement>(null)
  const [follows, setFollows] = useState(editing?.follows ?? NONE)
  const [replaces, setReplaces] = useState(editing?.replaces ?? NONE)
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
  const engagementId = contract === NONE ? null : contract
  const solutionId = editing ? editing.solutionId : solution.id
  // What it already points at stays offered, wherever that entry is now, until the contract changes:
  // the adapters then check the pointer again.
  const options = (key: "follows" | "replaces", offered: (e: JournalEntry) => boolean) => {
    const kept = engagementId === editing?.engagementId ? editing[key] : null
    const near = new Set(linkOptions(entries, { engagementId, solutionId }, editing?.id ?? null, key).filter(offered).map((e) => e.id))
    return entries.filter((e) => e.id !== editing?.id && (near.has(e.id) || e.id === kept)).sort((a, b) => byMoment(b, a))
  }
  const followOptions = options("follows", () => true)
  const replaceOptions = options("replaces", (e) => e.kind === "decision" && !replacementOf(entries.filter((x) => x.id !== editing?.id), e.id))
  // A pick the contract no longer allows reads as none.
  const picked = (value: string, list: JournalEntry[]) => (list.some((e) => e.id === value) ? value : NONE)
  const followsId = picked(follows, followOptions)
  const replacesId = picked(replaces, replaceOptions)

  const editTitle = { work: t("titleEdit"), decision: t("titleDecision"), event: t("titleEvent") }
  const kindLabels: [JournalKind, string][] = [["work", t("kinds.work")], ["decision", t("kinds.decision")], ["event", t("kinds.event")]]
  const textLabel = isDecision ? t("decision") : kind === "event" ? t("happened") : t("did")

  async function submit() {
    // A half-typed time reads as "", which would save as no time at all.
    if (timeInput.current?.validity.badInput) {
      return setErrors([`${t("time")}: ${messages.invalidTime.charAt(0).toLowerCase()}${messages.invalidTime.slice(1)}`])
    }
    const stepTitle = step === NO_STEP ? null : (solution.steps[Number(step) - 1]?.title ?? null)
    // An entry whose step left the road keeps the title it was filed under unless another is picked.
    const kept = editing?.stepTitle && step === NO_STEP && stepNumberOf(solution.steps, editing.stepTitle) === null ? editing.stepTitle : stepTitle
    const fields = {
      engagementId,
      date,
      time: time || null,
      text: did,
      stepTitle: kept,
      follows: followsId === NONE ? null : followsId,
      next: next.trim() || null,
      ...(kind === "work" ? { decisions: linesOf(decided) } : {}),
      ...(isDecision ? { replaces: replacesId === NONE ? null : replacesId } : { links: linesOf(links) }),
    }
    const parsed = editing
      ? schemas.update.safeParse(fields)
      : schemas.create.safeParse({ solutionId: solution.id, clientId: solution.clientId, kind, ...fields })
    if (!parsed.success) {
      const field: Record<string, string> = { date: t("date"), time: t("time"), text: textLabel, decisions: t("decided"), links: t("links"), next: t("next"), stepTitle: t("step") }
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
      toast({ title: editing ? t("saved") : kind === "work" ? t("logged") : t("added") })
      onClose()
    } catch {
      setErrors([tAll("consulting.meeting.saveFailed")])
    }
  }

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle className="pr-6">{editing ? editTitle[editing.kind] : t("title")}</DialogTitle>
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
        {!editing && (
          <div className="space-y-2">
            <Label htmlFor="log-kind">{t("kind")}</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as JournalKind)}>
              <SelectTrigger id="log-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {kindLabels.map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="log-date">{t("date")}</Label>
            <Input id="log-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="log-time">{t("time")}</Label>
            <Input ref={timeInput} id="log-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="log-contract">{t("contract")}</Label>
          <Select value={contract} onValueChange={setContract}>
            <SelectTrigger id="log-contract">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("noContract")}</SelectItem>
              {engagements.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {engagementLabel(e)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="log-follows">{t("continues")}</Label>
          <Select value={followsId} onValueChange={setFollows}>
            <SelectTrigger id="log-follows">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t("nothing")}</SelectItem>
              {followOptions.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {entryName(e)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {isDecision && (
          <div className="space-y-2">
            <Label htmlFor="log-replaces">{t("replaces")}</Label>
            <Select value={replacesId} onValueChange={setReplaces}>
              <SelectTrigger id="log-replaces">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("nothing")}</SelectItem>
                {replaceOptions.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {entryName(e)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="log-did">{textLabel}</Label>
          <Textarea id="log-did" rows={3} autoFocus maxLength={JOURNAL_TEXT_MAX} value={did} onChange={(e) => setDid(e.target.value)} />
        </div>
        {kind === "work" && (
          <div className="space-y-2">
            <Label htmlFor="log-decided">{t("decided")}</Label>
            <Textarea id="log-decided" rows={2} value={decided} onChange={(e) => setDecided(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t("decidedHint")}</p>
          </div>
        )}
        {!isDecision && (
          <div className="space-y-2">
            <Label htmlFor="log-links">{t("links")}</Label>
            <Textarea id="log-links" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t("linksHint")}</p>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="log-next">{t("next")}</Label>
          <Input id="log-next" value={next} maxLength={JOURNAL_LINE_MAX} onChange={(e) => setNext(e.target.value)} />
        </div>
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
