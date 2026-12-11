/**
 * The words the Plan's and the Deadlines' helpers write, in both languages: the load word under Your time, a month's hours
 * line, the dated list's labels, periods and overdue summary. The MCP and the helpers' own tests call them with no
 * translator and get English, so each default is checked here too.
 */
import { setAppLanguage } from "@alter-ego/kernel/locale"
import { createTranslator } from "next-intl"
import { afterEach, describe, expect, it } from "vitest"

import { loadWord } from "@/lib/capacity"
import { buildCompanyCalendar, groupByPeriod, overdueSummary } from "@/lib/company-calendar"
import { contractTimeline } from "@/lib/contract-timeline"
import { toRevenueSources } from "@/lib/engagement-burndown"
import { monthHours, hoursLine, planCells } from "@/lib/timecards"
import { catalogs } from "@/messages"

import type { CalendarItem } from "@/lib/company-calendar"
import type { Translator } from "@/lib/translate"
import type { CompanyDeadline, Engagement, Invoice } from "@/types"

const translator = (locale: "en" | "it") => createTranslator({ locale, messages: catalogs[locale] }) as unknown as Translator
const italian = translator("it")
afterEach(() => setAppLanguage("en"))

describe("loadWord", () => {
  it.each([
    [22, 17, { kind: "over", text: "5 in più" }],
    [17, 17, { kind: "full", text: "al completo" }],
    [16, 17, { kind: "free", text: "1 libero" }],
    [14.5, 17, { kind: "free", text: "2,5 liberi" }],
  ])("%s planned against %s available reads in Italian", (planned, available, expected) => {
    expect(loadWord(planned, available, italian)).toEqual(expected)
  })
})

const contract = { id: "e1", userId: "u", clientId: "c1", name: null, opportunityId: null, dailyRate: 500, vatApplicable: true, contractedDays: null, defaultDaysPerMonth: 10, startMonth: "2026-09", endMonth: null, endDate: null, isActive: true, notes: null } as Engagement

describe("hoursLine's titles", () => {
  const today = "2026-10-20"
  const cells = planCells([contract], [], "2026-10")
  const hours = monthHours([{ engagementId: "e1", date: "2026-09-01", hours: 8 }, { engagementId: "e1", date: "2026-09-02", hours: 4 }, { engagementId: "e1", date: "2026-10-30", hours: 8 }, { engagementId: "e1", date: "2026-08-31", hours: 8 }], today)
  const line = (yearMonth: string, t?: Translator, daysOff = 0) => hoursLine({ engagementId: "e1", end: null, yearMonth, today, cells, hours, daysOff, ...(t && { t }) })

  it("counts the days, the hours and the weekdays in Italian, with the hours still to come and the days off", () => {
    setAppLanguage("it")
    expect(line("2026-09", italian)?.title).toBe("1,5 gg da 12 h; ore in 2 giorni feriali su 22")
    expect(line("2026-10", italian, 2)?.title).toBe("1 gg da 8 h (8 h programmate); ore in 1 giorno feriale su 22, 2 di assenza")
  })

  it("says a month the plan does not count in Italian", () => {
    expect(line("2026-08", italian)?.title).toBe("Non è nel piano questo mese: imposta il mese di inizio del contratto in Clienti.")
  })

  it("stays English with no translator, as the MCP reads it", () => {
    expect(line("2026-09")?.title).toBe("1.5 d from 12 h; hours on 2 of 22 weekdays")
  })
})

describe("the dated list in Italian", () => {
  const NOW = new Date("2026-01-01")
  const deadline = { id: "d1", userId: "u1", title: "Parcella", date: new Date("2026-07-10"), kind: "admin", amount: 100, notes: null, isDone: false, createdAt: NOW, updatedAt: NOW } as CompanyDeadline
  const invoice = { id: "i1", userId: "u1", clientId: null, engagementId: "e1", number: "2026/14", fromMonth: null, yearMonth: "2026-04", amount: 5000, vat: 1100, dueDate: new Date("2026-05-31"), paidDate: null, paidAccountId: null, files: [], createdAt: NOW, updatedAt: NOW } as Invoice

  it("words an invoice, a budget that runs out and a deadline's owner, and names the client it cannot find", () => {
    const items = buildCompanyCalendar({
      deadlines: [deadline],
      invoices: [invoice],
      engagements: [{ ...contract, name: "Platform" }],
      clients: [],
      burnDowns: [{ sourceId: "e1", clientName: "Acme", cells: [], exhaustionMonth: "2026-09", cliffMonth: "2026-10", monthlyRevenueAtRisk: 5000 }],
      today: "2026-06-15",
      t: italian,
    })
    expect(items.map((i) => [i.label, i.detail])).toEqual([
      ["Fattura 2026/14", "Cliente sconosciuto"],
      ["Parcella", "Tua"],
      ["Budget di Platform esaurito", "Acme · dal piano"],
    ])
  })

  it("words the budget of a contract with no name without a made-up name", () => {
    const burnDowns = [{ sourceId: "e1", clientName: "Acme", cells: [], exhaustionMonth: "2026-09", cliffMonth: "2026-10", monthlyRevenueAtRisk: 5000 }]
    const labels = (t?: Translator) => buildCompanyCalendar({ engagements: [contract], burnDowns, today: "2026-06-15", t }).map((i) => i.label)
    expect(labels(italian)).toEqual(["Budget del contratto esaurito"])
    expect(labels()).toEqual(["Contract budget used up"])
  })

  it("stays English with no translator", () => {
    const [first] = buildCompanyCalendar({ invoices: [invoice], today: "2026-06-15" })
    expect([first.label, first.detail]).toEqual(["Invoice 2026/14", "Unknown client"])
  })

  it("titles the periods and writes their ranges in Italian", () => {
    setAppLanguage("it")
    const item = (date: string, o: Partial<CalendarItem> = {}): CalendarItem => ({ date, source: "manual", kind: "admin", label: date, detail: "", amount: null, isDone: false, ...o })
    const groups = groupByPeriod([item("2026-10-05"), item("2026-10-16"), item("2026-10-20"), item("2026-11-02"), item("2027-04-30"), item("2026-09-30", { isDone: true })], "2026-10-15", italian)
    expect(groups.map((g) => [g.title, g.range])).toEqual([
      ["Scadute", "prima di oggi"],
      ["Questa settimana", "15–18 ott"],
      ["Questo mese", "19–31 ott"],
      ["Più avanti", "nov 2026 – apr 2027"],
      ["Fatte", "prima le più recenti"],
    ])
  })

  it("sums what is late in Italian, each noun agreeing with its count", () => {
    const late = (source: CalendarItem["source"]): CalendarItem => ({ date: "2026-10-01", source, kind: "admin", label: "x", detail: "", amount: null, isDone: false })
    expect(overdueSummary([late("invoice"), late("task"), late("manual"), late("manual")], italian)).toBe("1 fattura, 1 attività, 2 scadenze")
    expect(overdueSummary([], italian)).toBe("Niente in ritardo")
  })
})

describe("a client that is gone", () => {
  // The contract's client "c1" is in no list: the Contracts timeline and the revenue sources (the Deadlines detail, the revenue cliff) name it.
  const timeline = (t?: Translator) =>
    contractTimeline({ today: "2026-10-20", from: "2026-07", clients: [], engagements: [contract as unknown as Engagement], opportunities: [], allocations: [], timecards: [], invoices: [], solutions: [], ...(t && { t }) }).bars[0].clientName
  const sources = (t?: Translator) => toRevenueSources({ engagements: [contract as unknown as Engagement], opportunities: [], clients: [], scenario: "committed", ...(t && { t }) })[0].clientName

  it.each([
    ["no translator (the MCP)", undefined, "Unknown client"],
    ["English", translator("en"), "Unknown client"],
    ["Italian", italian, "Cliente sconosciuto"],
  ])("is named under %s", (_name, t, expected) => {
    expect(timeline(t)).toBe(expected)
    expect(sources(t)).toBe(expected)
  })
})
