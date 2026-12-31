"use client"

import { onlyChanged } from "@alter-ego/kernel/changes"
import { decimal } from "@alter-ego/kernel/currency"
import { Button } from "@alter-ego/ui/ui/button"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { Textarea } from "@alter-ego/ui/ui/textarea"
import { toast } from "@alter-ego/ui/use-toast"
import { useTranslations } from "next-intl"
import { useEffect, useMemo, useRef, useState } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { useCreateJournalEntry, useDeleteJournalEntry, useUpdateJournalEntry } from "@/hooks/use-journal"
import { useCreateMeeting } from "@/hooks/use-meetings"
import { useDeleteTimecard, useSetTimecard } from "@/hooks/use-timecards"
import { useCrmMessages } from "@/lib/crm-messages"
import { pointerOptions } from "@/lib/journal-threads"
import { entryName, issueLines } from "@/lib/solution-journal"
import { cellLimits, hoursEdit, hoursRefusal, monthPlanDays, weekDays, weekMonday, weekPeople } from "@/lib/timecards"
import { JOURNAL_LINE_MAX, journalEntrySchemas, meetingSchemas } from "@/types/schemas"

import type { Allocation, Assignment, Collaborator, Engagement, JournalEntry, JournalKind, MeetingHealth, Timecard } from "@/types"

/** A Radix Select item cannot hold "" or null. */
const NONE = "none"
const OWNER = "you"
const KINDS = ["work", "decision", "event", "call"] as const
const HEALTHS = ["green", "yellow", "red"] as const

/** What opened the form: a day to add to, an entry to continue, or one to edit. `key` changes at each opening. */
export type DayRequest = { key: number; date: string; follows?: string; entry?: JournalEntry }

type Fields = {
  date: string
  who: string
  /** null = not typed: the field shows what the day holds, and nothing is written. */
  hours: string | null
  kind: JournalKind | "call"
  time: string
  text: string
  follows: string
  next: string
  health: MeetingHealth | typeof NONE
}

/** What makes "what happened" given, and what an edit compares. */
const happened = (f: Fields) => [f.date, f.time, f.text, f.follows, f.next, f.health]

const start = ({ date, follows, entry }: DayRequest): Fields => ({
  date: entry?.date ?? date,
  who: OWNER,
  hours: null,
  kind: entry?.kind ?? "work",
  time: entry?.time ?? "",
  text: entry?.text ?? "",
  follows: entry?.follows ?? follows ?? NONE,
  next: entry?.next ?? "",
  health: NONE,
})

/** What a save or a delete took off a day: an entry, or a person's hours (null = the owner's). */
export type DayGone = { entry?: string; who?: string | null }

export interface DayFormData {
  userId: string | undefined
  engagement: Engagement
  today: string
  /** The solution an entry added here is filed on, when the contract builds one. */
  solutionId: string | null
  /** The whole journal: what an entry may continue. */
  journal: JournalEntry[]
  timecards: Timecard[]
  engagements: Engagement[]
  allocations: Allocation[]
  assignments: Assignment[]
  collaborators: Collaborator[]
}

/**
 * With something typed, a link to another page asks first (Discard Changes), and so does the browser
 * on a reload or a closed tab. Not the dialogs' useLeaveGuard: the links here are the whole page's.
 * ponytail: Back and a push from code leave without asking; a router guard if lost text gets reported.
 */
function useAskBeforeLeaving(dirty: boolean) {
  const t = useTranslations()
  const [held, setHeld] = useState<HTMLAnchorElement | null>(null)
  const going = useRef(false)
  useEffect(() => {
    if (!dirty) return
    const unload = (ev: BeforeUnloadEvent) => ev.preventDefault()
    // On the document, capturing: before the router's own handler sees the click.
    const click = (ev: MouseEvent) => {
      const link = (ev.target as Element).closest<HTMLAnchorElement>("a[href]")
      if (!link || going.current || link.target === "_blank" || ev.metaKey || ev.ctrlKey || ev.shiftKey) return
      if (link.pathname === location.pathname && link.search === location.search) return
      ev.preventDefault()
      ev.stopPropagation()
      setHeld(link)
    }
    window.addEventListener("beforeunload", unload)
    document.addEventListener("click", click, true)
    return () => {
      window.removeEventListener("beforeunload", unload)
      document.removeEventListener("click", click, true)
    }
  }, [dirty])

  const ask = (
    <ConfirmDeleteDialog
      open={!!held}
      isPending={false}
      onOpenChange={(open) => !open && setHeld(null)}
      title={t("solutionPage.discard.title")}
      description={t("solutionPage.discard.description")}
      confirmLabel={t("solutionPage.discard.title")}
      cancelLabel={t("solutionPage.discard.keep")}
      onConfirm={() => {
        going.current = true
        held?.click()
        going.current = false
        setHeld(null)
      }}
    />
  )
  return { ask }
}

/**
 * One date, its hours and what happened, each optional and at least one given. Hours go through the
 * Hours page's rules and writes, an entry through Log Work's schema and hooks, a call to the meetings.
 * Both are checked before either is written; when one write fails the other's part is cleared, so
 * saving again writes it once.
 */
export function DayForm({ request, data, onDirty, onDone, onCancel }: {
  request: DayRequest
  data: DayFormData
  onDirty: (dirty: boolean) => void
  /** Saved or deleted: close, and show that day. `gone` is what may have left it with nothing. */
  onDone: (date: string, gone?: DayGone) => void
  onCancel: () => void
}) {
  const t = useTranslations()
  const messages = useCrmMessages()
  const { userId, engagement: e, today, journal } = data
  const editing = request.entry ?? null
  const setTimecard = useSetTimecard(userId)
  const deleteTimecard = useDeleteTimecard(userId)
  const createEntry = useCreateJournalEntry(userId)
  const updateEntry = useUpdateJournalEntry(userId)
  const removeEntry = useDeleteJournalEntry(userId)
  const createMeeting = useCreateMeeting(userId)
  const schemas = useMemo(() => journalEntrySchemas(messages), [messages])
  const [form, setForm] = useState(() => start(request))
  const [saved, setSaved] = useState(() => start(request))
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const timeInput = useRef<HTMLInputElement>(null)

  const set = (patch: Partial<Fields>) => {
    setForm((f) => ({ ...f, ...patch }))
    setErrors([])
  }
  /** Where the focus goes once the fields are enabled again: a save disables the button that had it. */
  const refocus = useRef<"textarea" | "[role=alert]" | null>(null)
  useEffect(() => {
    if (saving || !refocus.current) return
    root.current?.querySelector<HTMLElement>(refocus.current)?.focus()
    refocus.current = null
  })
  const dirty = form.hours !== saved.hours || happened(form).some((v, i) => v !== happened(saved)[i])
  useEffect(() => onDirty(dirty), [dirty, onDirty])
  useEffect(() => () => onDirty(false), [onDirty])
  useEffect(() => {
    root.current?.scrollIntoView?.({ block: "start" })
    root.current?.querySelector<HTMLElement>("textarea")?.focus({ preventScroll: true })
  }, [])

  const leaving = useAskBeforeLeaving(dirty)
  const isCall = form.kind === "call"
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(form.date)
  const people = validDate
    ? weekPeople({ engagement: e, assignments: data.assignments, collaborators: data.collaborators, timecards: data.timecards, days: weekDays(weekMonday(form.date, new Date())), you: t("timecards.you") })
    : []
  const onDay = people.length ? people : [{ id: null, name: t("timecards.you") }]
  // Someone not on the contract that week falls back to the owner.
  const who = onDay.some((p) => p.id === form.who) ? form.who : null
  // Who can also fall back with nothing touched here (an assignment removed elsewhere): what was typed goes.
  if (form.hours !== null && form.who !== (who ?? OWNER)) setForm({ ...form, hours: null })
  const stored = data.timecards.find((c) => c.engagementId === e.id && c.date === form.date && (c.collaboratorId ?? null) === who)?.hours ?? 0
  const home = { engagementId: e.id, solutionId: editing ? editing.solutionId : data.solutionId }
  const followOptions = pointerOptions(journal, home, editing, "follows")
  const follows = followOptions.some((x) => x.id === form.follows) ? form.follows : NONE

  async function save(another: boolean) {
    const labels = { date: t("journalDialog.date"), time: t("journalDialog.time"), text: t("contractPage.day.happened"), next: t("journalDialog.next") }
    if (timeInput.current?.validity.badInput) return setErrors(issueLines([{ path: ["time"], message: messages.invalidTime }], labels))
    // Emptied over stored hours is typed too: it deletes them, as on the Hours page.
    const typedHours = form.hours !== null && (form.hours.trim() !== "" || stored > 0)
    const typedEntry = !!(form.text.trim() || form.next.trim() || form.time || follows !== NONE || (isCall && form.health !== NONE))
    const writesEntry = editing ? happened(form).some((v, i) => v !== happened(saved)[i]) : typedEntry
    if (!typedHours && !writesEntry) {
      if (editing) return onDone(form.date)
      return setErrors([t("contractPage.day.nothing")])
    }
    if (!validDate) return setErrors(issueLines([{ path: ["date"], message: messages.invalidDate }], labels))

    // Hours: the grid's own reading of the cell, so the form never writes what the grid would refuse.
    const edit = typedHours
      ? hoursEdit(
          form.hours!,
          {
            stored,
            refusal: hoursRefusal(e, form.date, today),
            ...cellLimits({
              timecards: data.timecards,
              engagements: data.engagements,
              engagement: e,
              date: form.date,
              who,
              plannedDays: monthPlanDays(e, data.allocations, form.date.slice(0, 7), today.slice(0, 7)),
            }),
          },
          t,
        )
      : null
    const refused = edit?.kind === "invalid" ? [edit.message] : []

    // What happened: parsed before anything is written.
    let writeEntry: (() => Promise<unknown>) | null = null
    if (writesEntry) {
      const fields = { date: form.date, time: form.time || null, text: form.text, follows: follows === NONE ? null : follows, next: form.next.trim() || null }
      if (isCall) {
        if (fields.next || fields.follows) return setErrors([...refused, t("contractPage.day.callKeepsNone")])
        if (form.date > today) return setErrors([...refused, t("consulting.meeting.future")])
        const parsed = meetingSchemas(messages).create.safeParse({
          clientId: e.clientId,
          engagementId: e.id,
          date: form.date,
          time: fields.time,
          health: form.health === NONE ? null : form.health,
          text: form.text,
        })
        if (!parsed.success) return setErrors([...refused, ...issueLines(parsed.error.issues, labels)])
        writeEntry = () => createMeeting.mutateAsync(parsed.data)
      } else if (editing) {
        const parsed = schemas.update.safeParse(fields)
        if (!parsed.success) return setErrors([...refused, ...issueLines(parsed.error.issues, labels)])
        // Against the entry as the form opened on it: one field edited writes that one.
        const opening = {
          date: saved.date, time: saved.time || null, text: saved.text,
          follows: saved.follows === NONE ? null : saved.follows, next: saved.next.trim() || null,
        }
        // A stored entry the schema refuses is compared as it is: what was corrected must still be written.
        const changed = onlyChanged(schemas.update.safeParse(opening).data ?? opening, parsed.data)
        if (Object.keys(changed).length > 0) writeEntry = () => updateEntry.mutateAsync({ id: editing.id, input: changed })
      } else {
        const parsed = schemas.create.safeParse({ solutionId: data.solutionId, engagementId: e.id, clientId: e.clientId, kind: form.kind, ...fields })
        if (!parsed.success) return setErrors([...refused, ...issueLines(parsed.error.issues, labels)])
        writeEntry = () => createEntry.mutateAsync(parsed.data as Parameters<typeof createEntry.mutateAsync>[0])
      }
    }
    if (refused.length) return setErrors(refused)

    const person = who ? { collaboratorId: who } : {}
    const writeHours =
      edit?.kind === "set"
        ? () => setTimecard.mutateAsync({ engagementId: e.id, date: form.date, hours: edit.hours, ...person })
        : edit?.kind === "delete"
          ? () => deleteTimecard.mutateAsync({ engagementId: e.id, date: form.date, ...person })
          : null

    setErrors([])
    setSaving(true)
    const tried = async (write: (() => Promise<unknown>) | null) => {
      try {
        await write?.()
        return true
      } catch {
        // The app-wide toast says why; the form says which part is still unsaved.
        return false
      }
    }
    const hoursOk = await tried(writeHours)
    const entryOk = await tried(writeEntry)
    setSaving(false)

    if (!hoursOk || !entryOk) {
      if (hoursOk && writeHours) {
        setForm((f) => ({ ...f, hours: null }))
        refocus.current = "[role=alert]"
        return setErrors([t("contractPage.day.onlyHours")])
      }
      if (entryOk && writeEntry) {
        // Saved: an edit's fields become the baseline, a new entry's are emptied.
        const next = editing ? form : { ...start({ key: 0, date: form.date }), who: form.who, hours: form.hours }
        setForm(next)
        setSaved({ ...next, hours: null })
        refocus.current = "[role=alert]"
        return setErrors([t("contractPage.day.onlyEntry")])
      }
      refocus.current = "[role=alert]"
      return setErrors([t("consulting.meeting.saveFailed")])
    }

    const title = !writeEntry ? t("contractPage.day.hoursSaved") : isCall ? t("contractPage.day.callSaved") : t("contractPage.day.saved")
    toast({ title, ...(edit?.kind === "set" && edit.warning ? { description: edit.warning } : {}) })
    if (!another) return onDone(form.date, edit?.kind === "delete" && !writeEntry ? { who } : undefined)
    refocus.current = "textarea"
    const next = { ...start({ key: 0, date: form.date }), who: form.who }
    setForm(next)
    setSaved(next)
  }

  const heading = editing ? t("contractPage.day.editTitle") : t("contractPage.day.add")
  const optional = <span className="font-normal text-muted-foreground">{t("contractPage.day.optional")}</span>
  const control = "text-base sm:text-sm pointer-coarse:min-h-11"

  return (
    <div ref={root} role="group" aria-label={heading} className="scroll-mt-20 rounded-xl border p-4 sm:p-5">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(ev) => {
          ev.preventDefault()
          void save(false)
        }}
      >
        {/* Nothing is typed, or cancelled, under a save: what it writes is what the fields show. */}
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h3 className="text-[17px] font-semibold">{heading}</h3>
          <div className="space-y-1">
            <Label htmlFor="day-date">{t("journalDialog.date")}</Label>
            <Input id="day-date" type="date" className={`w-44 ${control}`} value={form.date} onChange={(ev) => set({ date: ev.target.value, hours: null })} />
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,5fr)] lg:gap-7">
          <fieldset className="min-w-0 space-y-2">
            <legend className="mb-2 text-[15px] font-semibold">
              {t("contractPage.day.hours")} {optional}
            </legend>
            <div className="grid grid-cols-[minmax(0,1fr)_5.25rem] gap-2.5">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="day-who">{t("contractPage.day.who")}</Label>
                <Select value={who ?? OWNER} onValueChange={(v) => set({ who: v, hours: null })}>
                  <SelectTrigger id="day-who" className={control}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {onDay.map((p) => (
                      <SelectItem key={p.id ?? OWNER} value={p.id ?? OWNER}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="day-hours">{t("contractPage.day.hours")}</Label>
                <Input
                  id="day-hours"
                  inputMode="decimal"
                  className={control}
                  value={form.hours ?? (stored ? decimal(stored) : "")}
                  // The hours are of the person shown, even one Who fell back to.
                  onChange={(ev) => set({ hours: ev.target.value, who: who ?? OWNER })}
                />
              </div>
            </div>
            <p className="text-meta text-muted-foreground">
              {stored ? t("contractPage.day.has", { hours: decimal(stored) }) : t("contractPage.day.oneTotal")}
            </p>
          </fieldset>
          <fieldset className="min-w-0 space-y-2.5">
            <legend className="mb-2 text-[15px] font-semibold">
              {t("contractPage.day.happened")} {optional}
            </legend>
            <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2.5">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="day-type">{t("contractPage.day.type")}</Label>
                {/* The kind of a filed entry never changes. */}
                <Select value={form.kind} disabled={!!editing} onValueChange={(v) => set({ kind: v as Fields["kind"] })}>
                  <SelectTrigger id="day-type" className={control}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {k === "call" ? t("contractPage.day.call") : t(`journalDialog.kinds.${k}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="day-time">{t("journalDialog.time")}</Label>
                <Input ref={timeInput} id="day-time" type="time" className={control} value={form.time} onChange={(ev) => set({ time: ev.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="day-text">{t("contractPage.day.text")}</Label>
              <Textarea
                id="day-text"
                rows={6}
                className="text-base leading-normal sm:text-sm"
                value={form.text}
                onChange={(ev) => set({ text: ev.target.value })}
              />
            </div>
            {isCall && (
              <div className="space-y-1">
                <Label htmlFor="day-health">{t("consulting.meeting.contractStatus")}</Label>
                <Select value={form.health} onValueChange={(v) => set({ health: v as Fields["health"] })}>
                  <SelectTrigger id="day-health" className={control}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("consulting.health.none")}</SelectItem>
                    {HEALTHS.map((h) => (
                      <SelectItem key={h} value={h}>
                        {t(`consulting.health.${h}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {/* A call keeps neither: filled already, they stay in sight until cleared. */}
            {(!isCall || !!form.next || follows !== NONE) && (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="day-follows">{t("journalDialog.continues")}</Label>
                  <Select value={follows} onValueChange={(v) => set({ follows: v })}>
                    <SelectTrigger id="day-follows" className={control}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t("journalDialog.nothing")}</SelectItem>
                      {followOptions.map((x) => (
                        <SelectItem key={x.id} value={x.id}>
                          {entryName(x)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="min-w-0 space-y-1">
                  <Label htmlFor="day-next">{t("contractPage.day.next")}</Label>
                  <Input id="day-next" maxLength={JOURNAL_LINE_MAX} className={control} value={form.next} onChange={(ev) => set({ next: ev.target.value })} />
                </div>
              </div>
            )}
          </fieldset>
        </div>
        {errors.length > 0 && (
          <ul role="alert" tabIndex={-1} className="space-y-1 text-sm text-destructive">
            {errors.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {editing && (
            <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive pointer-coarse:min-h-11" onClick={() => setConfirmDelete(true)}>
              {t("contractPage.day.delete")}
            </Button>
          )}
          <Button type="button" variant="outline" className="pointer-coarse:min-h-11" onClick={onCancel}>
            {t("consulting.common.cancel")}
          </Button>
          {!editing && (
            <Button type="button" variant="outline" className="pointer-coarse:min-h-11" disabled={saving} onClick={() => void save(true)}>
              {t("contractPage.day.saveAnother")}
            </Button>
          )}
          <Button type="submit" className="pointer-coarse:min-h-11" disabled={saving}>
            {t("consulting.common.save")}
          </Button>
        </div>
        </fieldset>
      </form>
      {leaving.ask}
      {editing && (
        <ConfirmDeleteDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title={t("contractPage.day.delete")}
          description={t("solutionPage.journal.deleteDescription", { date: editing.date })}
          confirmLabel={t("contractPage.day.delete")}
          isPending={removeEntry.isPending}
          onConfirm={() => removeEntry.mutate(editing.id, { onSuccess: () => onDone(editing.date, { entry: editing.id }) })}
        />
      )}
    </div>
  )
}
