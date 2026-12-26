"use client"

import { decimal } from "@alter-ego/kernel/currency"
import { formatDate, formatShortDate, formatYearMonth } from "@alter-ego/kernel/dates"
import { Button } from "@alter-ego/ui/ui/button"
import { Input } from "@alter-ego/ui/ui/input"
import { ToastAction } from "@alter-ego/ui/ui/toast"
import { toast } from "@alter-ego/ui/use-toast"
import { useViewParams } from "@alter-ego/ui/use-view-params"
import { cn } from "@alter-ego/ui/utils"
import { useQueryClient } from "@tanstack/react-query"
import { parseISO } from "date-fns"
import { Plus } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react"

import { DayEntry } from "@/components/contract/day-entry"
import { DayForm, type DayFormData, type DayGone, type DayRequest } from "@/components/contract/day-form"
import { Section } from "@/components/contract/section"
import { MeetingDialog } from "@/components/crm/meeting-dialog"
import { useUpdateJournalEntry } from "@/hooks/use-journal"
import { DAY_FILTERS, dayByDay, findDays, shownMonth, type Day, type DayFilter } from "@/lib/day-by-day"
import { countIn, formatContractQuantity, hoursToDays, inContractUnit } from "@/lib/engagements"
import { openThreads } from "@/lib/journal-threads"

import type { ContractFigures } from "@/lib/contract-page"
import type { Client, JournalEntry, Meeting, Solution } from "@/types"

/** A narrowed list draws this many days at a time; a month is drawn whole. */
const PAGE = 30

/** What the rest of the page asks of the section: its header's button and the months of Numbers. */
export type DayByDayHandle = { add: () => void; showMonth: (yearMonth: string) => void }

/**
 * The contract's story: what is still open, a bar of its months, and the days of one month, each with
 * the hours of every person and every entry and call. A filter or a search goes over every month. The
 * month and the filter are in the address; what is typed is not.
 */
export function DayByDay({ ref, client, figures, meetings, unfiled, ...data }: DayFormData & {
  ref?: Ref<DayByDayHandle>
  client: Client | undefined
  figures: ContractFigures
  meetings: Meeting[]
  /** Entries on the contract's solutions that carry no contract, so no day here shows them. */
  unfiled: { solution: Solution; n: number }[]
}) {
  const t = useTranslations()
  const { userId, engagement: e, today, journal, timecards, collaborators } = data
  const [params, go] = useViewParams()
  const update = useUpdateJournalEntry(userId)
  const [query, setQuery] = useState("")
  const [full, setFull] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState(PAGE)
  const [request, setRequest] = useState<DayRequest | null>(null)
  const [call, setCall] = useState<Meeting | null>(null)
  const [blocked, setBlocked] = useState(false)
  /** An element to bring into view once it is drawn, after this render or a later one. */
  const target = useRef<string | null>(null)
  const [, redraw] = useState(0)
  const dirty = useRef(false)
  const form = useRef<HTMLDivElement>(null)
  const openings = useRef(0)

  const days = dayByDay({ engagementId: e.id, entries: journal, meetings, timecards, collaborators })
  const { months, month } = shownMonth(params.get("month"), days, figures)
  const queryClient = useQueryClient()
  const bar = useRef<HTMLDivElement>(null)
  // The bar's own scroll, never the page's (scrollIntoView would move that too).
  useEffect(() => {
    const block = bar.current?.querySelector(`[data-month="${month}"]`)
    if (!block) return
    const [outer, inner] = [bar.current!.getBoundingClientRect(), block.getBoundingClientRect()]
    bar.current!.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2
  }, [month])
  const filter: DayFilter = DAY_FILTERS.find((f) => f === params.get("kind")) ?? "all"
  const narrowed = filter !== "all" || query.trim() !== ""
  const found = findDays(days, filter, query)
  const listed = narrowed ? found.slice(0, shown) : days.filter((d) => d.date.startsWith(month))
  const threads = openThreads(journal, today).filter(({ entry }) => entry.engagementId === e.id)

  const onDirty = useCallback((is: boolean) => {
    dirty.current = is
    if (!is) setBlocked(false)
  }, [])
  /** Opening the form over something typed would lose it: say so and go to it instead. */
  function openForm(next: Omit<DayRequest, "key">) {
    if (request && dirty.current) {
      setBlocked(true)
      form.current?.scrollIntoView?.({ block: "start" })
      return
    }
    setBlocked(false)
    // A day still waited for must not take the focus from the form later.
    target.current = null
    setRequest({ ...next, key: ++openings.current })
  }
  function showMonth(yearMonth: string) {
    setQuery("")
    go({ month: yearMonth, kind: null })
  }
  useImperativeHandle(ref, () => ({
    add: () => openForm({ date: today }),
    showMonth: (yearMonth) => {
      showMonth(yearMonth)
      scrollTo("day-month")
    },
  }))
  function scrollTo(id: string) {
    target.current = id
    redraw((n) => n + 1)
  }
  useEffect(() => {
    const element = target.current && document.getElementById(target.current)
    if (!element) return
    element.scrollIntoView?.({ block: "start" })
    element.focus({ preventScroll: true })
    target.current = null
  })

  function done(date: string, gone?: DayGone) {
    const edited = request?.entry?.id
    setRequest(null)
    // From a search or a filter, what was saved and is still among the results keeps them.
    if (narrowed && edited) {
      // The list as refetched after the write: `journal` is from before it.
      const entries = queryClient.getQueryData<JournalEntry[]>(["journal", userId]) ?? journal
      const left = findDays(dayByDay({ engagementId: e.id, entries, meetings, timecards, collaborators }), filter, query).flatMap((d) => d.items)
      if (gone?.entry) return scrollTo("day-month")
      if (left.some((i) => i.id === edited)) return scrollTo(`entry-${edited}`)
    }
    showMonth(date.slice(0, 7))
    const day = days.find((d) => d.date === date)
    const emptied = !!gone && !day?.items.some((i) => i.id !== gone.entry) && !day?.hours.some((h) => h.who !== gone.who)
    scrollTo(emptied ? "day-month" : `day-${date}`)
  }

  function cancel() {
    const edited = request?.entry?.id
    setRequest(null)
    // The month may have changed under the form: a target never drawn would take the focus later.
    scrollTo(edited && document.getElementById(`entry-${edited}`) ? `entry-${edited}` : "day-month")
  }

  function drop(entry: JournalEntry) {
    // The form holds the step it opened with: saved after the drop, it would write it back.
    if (request?.entry?.id === entry.id) {
      if (dirty.current) {
        setBlocked(true)
        form.current?.scrollIntoView?.({ block: "start" })
        return
      }
      setRequest(null)
    }
    const next = entry.next
    update.mutate(
      { id: entry.id, input: { next: null } },
      {
        onSuccess: () => {
          scrollTo("day-month")
          toast({
            title: t("contractPage.day.dropped"),
            action: (
              <ToastAction altText={t("contractPage.day.undo")} onClick={() => update.mutate({ id: entry.id, input: { next } })}>
                {t("contractPage.day.undo")}
              </ToastAction>
            ),
          })
        },
      },
    )
  }

  const { unit, total, used, gap, runOut, allPlanned } = figures
  const left = figures.left ?? 0
  // The days with no month, or over plan, as Hours says them; with neither, "all in the plan" when it is (allPlanned).
  const rest = gap
    ? t.markup(gap > 0 ? "plan.remaining.toPlan" : "plan.remaining.overPlan", { qty: countIn(Math.abs(gap), unit), b: (chunks) => chunks })
    : allPlanned && t("contractPage.day.allPlanned")
  const planned = figures.months.filter((m) => m.yearMonth <= figures.currentMonth).reduce((s, m) => s + m.planned, 0)
  const summary =
    total === null
      ? t("contractPage.day.usedNoCap", { used: countIn(used, unit), planned: countIn(planned, unit) })
      : `${t("contractPage.day.used", { used: decimal(inContractUnit(used, unit)), total: countIn(total, unit) })}${total > 0 ? ` · ${Math.round((100 * used) / total)}%` : ""}`
  const remaining =
    total === null
      ? e.endMonth === null ? t("contractPage.day.noEnd") : t("contractPage.figures.noCap")
      : [
          [t("contractPage.day.left", { left: countIn(left, unit) }), rest].filter(Boolean).join(", "),
          runOut && t(runOut.past ? "contractPage.day.ranOut" : "contractPage.day.runsOut", { month: formatYearMonth(runOut.month, "MMM yyyy") }),
        ].filter(Boolean).join(" · ")

  const byMonth = new Map(figures.months.map((m) => [m.yearMonth, m]))
  const nameOf = (who: string | null) => (who === null ? t("timecards.you") : (collaborators.find((c) => c.id === who)?.name ?? "—"))

  const monthHours = listed.reduce((s, d) => s + d.hours.reduce((n, h) => n + (d.date <= today ? h.hours : 0), 0), 0)
  const scheduled = listed.reduce((s, d) => s + d.hours.reduce((n, h) => n + (d.date > today ? h.hours : 0), 0), 0)
  const count = (list: Day[]) => list.reduce((n, d) => n + d.items.length, 0)
  // A search also lists the days it found by an hour note.
  const results = found.reduce((n, d) => n + d.items.length + d.hours.length, 0)
  const heading = narrowed
    ? query.trim()
      ? t("contractPage.day.foundQuery", { query: query.trim(), n: results })
      : t("contractPage.day.foundFilter", { filter: t(`solutionPage.journal.filter.${filter}`), n: results })
    : [
        formatYearMonth(month, "MMMM yyyy"),
        monthHours
          ? t("contractPage.day.worked", { days: countIn(hoursToDays(monthHours), unit), hours: decimal(monthHours), unit })
          : (byMonth.get(month)?.planned ?? 0) > 0 && month >= figures.currentMonth
            ? t("contractPage.day.planned", { days: countIn(byMonth.get(month)!.planned, unit) })
            : null,
        scheduled ? t("contractPage.day.scheduled", { hours: decimal(scheduled) }) : null,
        count(listed) ? t("contractPage.day.entries", { n: count(listed) }) : null,
      ].filter(Boolean).join(" · ")

  const dayName = (date: string) => formatDate(parseISO(date), date.slice(0, 4) === today.slice(0, 4) ? "EEE d MMM" : "EEE d MMM yyyy")

  return (
    <Section
      id="day"
      title={t("contractPage.day.title")}
      description={t("contractPage.day.desc")}
      actions={
        <Button variant="ghost" className="-mr-3 pointer-coarse:min-h-11" onClick={() => openForm({ date: today })}>
          <Plus aria-hidden /> {t("contractPage.day.add")}
        </Button>
      }
    >
      {threads.map(({ entry, days: waiting }) => (
        <div key={entry.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-xl border border-area bg-area-soft px-4 py-3.5 [overflow-wrap:anywhere]">
          <div className="min-w-0 flex-[1_1_17rem]">
            <p className="text-meta font-semibold text-area-ink">{t("contractPage.day.stillOpen", { days: waiting })}</p>
            <p className="font-medium">{entry.next}</p>
            <p className="text-meta text-muted-foreground">{t("contractPage.day.leftOn", { date: formatShortDate(parseISO(entry.date), parseISO(today)) })}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="pointer-coarse:min-h-11" onClick={() => openForm({ date: today, follows: entry.id })}>
              {t("contractPage.day.continue")}
            </Button>
            <Button variant="outline" className="pointer-coarse:min-h-11" disabled={update.isPending} onClick={() => drop(entry)}>
              {t("contractPage.day.drop")}
            </Button>
          </div>
        </div>
      ))}

      {unfiled.map(({ solution, n }) => (
        <p key={solution.id} className="text-meta text-muted-foreground [overflow-wrap:anywhere]">
          {t.rich("contractPage.day.unfiled", {
            n,
            name: solution.name,
            link: (chunks) => (
              <Link href={`/solutions/${solution.id}`} className="inline-flex items-center underline underline-offset-4 pointer-coarse:min-h-11">
                {chunks}
              </Link>
            ),
          })}
        </p>
      ))}

      <div ref={form} className="scroll-mt-20 empty:hidden">
        {blocked && (
          <p role="alert" className="mb-2 text-sm text-destructive">
            {t("contractPage.day.finishFirst")}
          </p>
        )}
        {request && (
          <DayForm key={request.key} request={request} data={data} onDirty={onDirty} onDone={done} onCancel={cancel} />
        )}
      </div>

      <div className="rounded-xl border p-4">
        <div className="flex flex-wrap justify-between gap-x-5 gap-y-0.5 text-sm">
          <span className="font-semibold">{summary}</span>
          <span className="text-muted-foreground">{remaining}</span>
        </div>
        {/* Its own sideways scroll: a long contract never moves the page. */}
        <div ref={bar} role="group" aria-label={t("contractPage.day.months")} className="mt-1 flex gap-1 overflow-x-auto p-1">
          {months.map((ym) => {
            const m = byMonth.get(ym)
            const logged = m?.logged ?? 0
            const plan = m?.planned ?? 0
            const on = ym === month && !narrowed
            const q = (n: number) => formatContractQuantity({ unit }, n)
            const past = ym < figures.currentMonth
            const current = ym === figures.currentMonth
            const [done, of] = [decimal(inContractUnit(logged, unit)), decimal(inContractUnit(plan, unit))]
            return (
              <button
                key={ym}
                type="button"
                data-month={ym}
                aria-pressed={on}
                aria-label={t("contractPage.day.monthName", { month: formatYearMonth(ym, "MMMM yyyy"), logged: countIn(logged, unit), planned: countIn(plan, unit) })}
                onClick={() => showMonth(ym)}
                style={{ flexGrow: Math.max(plan, 1) }}
                // Wide enough for "28.25 d", and on a desktop the current one for "23.75 of 20".
                className={cn(current && "sm:min-w-22", "min-h-15 min-w-14 flex-[1_1_0] rounded-sm pt-2 pb-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
              >
                <span className={cn("block h-3.5 overflow-hidden rounded bg-muted", on && "ring-2 ring-area ring-offset-2 ring-offset-background")}>
                  <span className="block h-full bg-area" style={{ width: `${plan ? Math.min(100, (100 * logged) / plan) : logged ? 100 : 0}%` }} />
                </span>
                <span className={cn("mt-1.5 block font-mono text-xs leading-tight whitespace-nowrap", on && "font-semibold")}>
                  {formatYearMonth(ym, months.length > 12 && (ym === months[0] || ym.endsWith("-01")) ? "MMM yy" : "MMM")}
                  <br />
                  {current ? (
                    <>
                      {/* A phone's block has no room for the words. */}
                      <span className="sm:hidden">{`${done}/${of}`}</span>
                      <span className="max-sm:hidden">{t("contractPage.day.monthOf", { logged: done, planned: of })}</span>
                    </>
                  ) : (
                    q(past ? logged : plan)
                  )}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("contractPage.day.show")} className="flex flex-wrap gap-2">
          {DAY_FILTERS.map((f) => (
            <Button
              key={f}
              type="button"
              size="sm"
              variant={filter === f ? "default" : "outline"}
              aria-pressed={filter === f}
              className="rounded-full pointer-coarse:min-h-11"
              onClick={() => {
                setShown(PAGE)
                go({ kind: f === "all" ? null : f })
              }}
            >
              {t(`solutionPage.journal.filter.${f}`)}
            </Button>
          ))}
        </div>
        <Input
          type="search"
          aria-label={t("contractPage.day.searchLabel")}
          placeholder={t("contractPage.day.search")}
          className="min-w-0 flex-[1_1_11rem] text-base sm:text-sm pointer-coarse:min-h-11"
          value={query}
          onChange={(ev) => {
            setShown(PAGE)
            setQuery(ev.target.value)
          }}
        />
        <Button variant="link" className="px-1 pointer-coarse:min-h-11" aria-pressed={full} onClick={() => setFull(!full)}>
          {full ? t("contractPage.day.short") : t("contractPage.day.full")}
        </Button>
      </div>

      <div>
        <h3 id="day-month" tabIndex={-1} className="scroll-mt-20 text-base font-semibold">{heading}</h3>
        {days.length === 0 ? (
          <div className="mt-2 flex flex-col items-start gap-2">
            <p className="text-sm text-muted-foreground">{t("contractPage.day.empty")}</p>
            <Button variant="outline" className="pointer-coarse:min-h-11" onClick={() => openForm({ date: today })}>
              <Plus aria-hidden /> {t("contractPage.day.add")}
            </Button>
          </div>
        ) : (
          listed.length === 0 && (
            <p className="mt-2 text-sm text-muted-foreground">{t(narrowed ? "contractPage.day.noMatch" : "contractPage.day.monthEmpty")}</p>
          )
        )}
        {listed.map((day) => (
          <article key={day.date} id={`day-${day.date}`} tabIndex={-1} aria-label={dayName(day.date)} className="mt-3 grid scroll-mt-20 grid-cols-[minmax(0,1fr)] gap-x-5 gap-y-2 border-t pt-4 sm:grid-cols-[6rem_minmax(0,1fr)]">
            <div className="flex items-center justify-between gap-2 sm:block">
              <p className="font-semibold">{dayName(day.date)}</p>
              <Button
                variant="ghost"
                size="sm"
                className="-ml-3 text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label={t("contractPage.day.addTo", { date: formatDate(parseISO(day.date), "d MMM") })}
                onClick={() => openForm({ date: day.date })}
              >
                <Plus aria-hidden /> {t("contractPage.day.addShort")}
              </Button>
            </div>
            <div className="flex min-w-0 flex-col gap-3.5">
              {day.hours.length > 0 && (
                <ul className="flex flex-col gap-0.5 [overflow-wrap:anywhere]">
                  {day.hours.map((h) => (
                    <li key={h.who ?? "you"} className="flex flex-wrap gap-x-3">
                      <span className="font-semibold tabular-nums">{decimal(h.hours)} h</span>
                      <span>{nameOf(h.who)}</span>
                      {h.note && <span className="text-muted-foreground">{h.note}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {day.items.map((item) => (
                <DayEntry
                  key={item.id}
                  item={item}
                  journal={journal}
                  contractId={e.id}
                  today={today}
                  open={open.has(item.id)}
                  full={full}
                  onToggle={() => setOpen((s) => new Set(s.has(item.id) ? [...s].filter((x) => x !== item.id) : [...s, item.id]))}
                  onEdit={() => (item.type === "call" ? setCall(item.meeting) : openForm({ date: item.entry.date, entry: item.entry }))}
                  onGo={(entry) => {
                    showMonth(entry.date.slice(0, 7))
                    scrollTo(`entry-${entry.id}`)
                  }}
                />
              ))}
            </div>
          </article>
        ))}
        {narrowed && found.length > shown && (
          <Button variant="outline" className="mt-3 pointer-coarse:min-h-11" onClick={() => setShown((n) => n + PAGE)}>
            {t("solutionPage.journal.older")}
          </Button>
        )}
      </div>
      <MeetingDialog
        open={call !== null}
        meeting={call}
        userId={userId}
        clientId={e.clientId}
        clientName={client?.name ?? ""}
        engagementId={e.id}
        onClose={() => setCall(null)}
      />
    </Section>
  )
}
