import { setAppLanguage } from "@alter-ego/kernel/locale"
import { createTranslator } from "next-intl"
import { afterEach, describe, expect, it } from "vitest"

import { editRefusal, leftAfter, leftKey, refuses, storedEndSentence } from "@/lib/contract-edit"
import { english, type Translator } from "@/lib/translate"
import enMessages from "@/messages/en.json"
import itMessages from "@/messages/it.json"
import { crmEnglish } from "@/types/schemas"

import type { Allocation, Engagement, Timecard } from "@/types"

const at = new Date(2026, 0, 1)
const contract: Engagement = {
  id: "e1", userId: "u1", clientId: "c1", name: "Migration", opportunityId: null, dailyRate: 700, vatApplicable: false,
  contractedDays: 80, defaultDaysPerMonth: 10, startMonth: "2026-01", endMonth: "2027-06", endDate: "2027-06-30", isActive: true,
  notes: null, createdAt: at, updatedAt: at,
  amendments: [{ from: "2027-03", dailyRate: null, addedDays: 10, lastDay: null, lastDayBefore: null, note: null }],
}
const hour = (date: string, engagementId = "e1", hours = 8): Timecard => ({ id: date, userId: "u1", engagementId, collaboratorId: null, date, hours, notes: null, createdAt: at, updatedAt: at })
const plan = (yearMonth: string, days: number): Allocation => ({ id: yearMonth, userId: "u1", engagementId: "e1", yearMonth, days, createdAt: at, updatedAt: at })

const NOTHING = { rateLocked: false, uncapped: null, stranded: null, invalid: false, unended: false }

describe("editRefusal: what Edit Contract refuses, on a contract with the edit laid over it", () => {
  it.each([
    ["a rename", { name: "New" }, [], NOTHING],
    ["the budget cleared under amendments", { contractedDays: null }, [], { ...NOTHING, uncapped: "Amendments add 10 days to this budget, so it can't become time and materials. Remove them with Amend Contract first." }],
    ["an end before an amendment", { endMonth: "2026-12", endDate: "2026-12-31" }, [], { ...NOTHING, stranded: "The end moves before the Mar 2027 amendment: it would never apply. Remove it with Amend Contract first." }],
    ["a start after the end", { startMonth: "2027-07" }, [], { ...NOTHING, invalid: true }],
    ["a new rate once hours exist", { dailyRate: 950 }, [hour("2026-10-01")], { ...NOTHING, rateLocked: true }],
    ["a new rate with hours on another contract only", { dailyRate: 950 }, [hour("2026-10-01", "e2")], NOTHING],
    ["a rename with hours", { name: "New" }, [hour("2026-10-01")], NOTHING],
    ["closed with no last day, started", { isActive: false, endMonth: null, endDate: null, startMonth: "2026-01" }, [], { ...NOTHING, unended: true }],
    ["closed with no last day and no start", { isActive: false, endMonth: null, endDate: null, startMonth: null }, [], { ...NOTHING, unended: true }],
    ["closed with no last day, not started", { isActive: false, endMonth: null, endDate: null, startMonth: "2999-01" }, [], NOTHING],
  ])("%s", (_, changed, hours, expected) => {
    const why = editRefusal(contract, changed, hours, crmEnglish, english)
    expect(why).toEqual(expected)
    expect(refuses(why)).toBe(JSON.stringify(expected) !== JSON.stringify(NOTHING))
  })
})

describe("editRefusal on a stored contract the schema already refuses", () => {
  it("passes the edit that corrects it, and no other", () => {
    const broken = { ...contract, amendments: [], startMonth: "2027-09" }
    expect(refuses(editRefusal(broken, { startMonth: "2026-01" }, [], crmEnglish, english))).toBe(false)
    expect(editRefusal(broken, { name: "New" }, [], crmEnglish, english).invalid).toBe(true)
  })
})

describe("storedEndSentence: what the contract says now", () => {
  afterEach(() => setAppLanguage("en"))
  const none = { endMonth: null, endDate: null }
  it.each([
    [{}, "It now ends on 30 Jun 2027.", "Ora la data di fine è 30 giu 2027."],
    [{ isActive: false }, "It is now closed, its last day 30 Jun 2027.", "Ora è chiuso, ultimo giorno 30 giu 2027."],
    [none, "It now has no end.", "Ora non ha una data di fine."],
    [{ ...none, isActive: false }, "It is now closed, with no last day.", "Ora è chiuso, senza un ultimo giorno."],
  ])("%j", (over, en, it_) => {
    for (const [language, messages, text] of [["en", enMessages, en], ["it", itMessages, it_]] as const) {
      setAppLanguage(language)
      expect(storedEndSentence({ ...contract, ...over }, createTranslator({ locale: language, messages }) as unknown as Translator)).toBe(text)
    }
  })
})

describe("leftAfter: what stays past a contract's end", () => {
  const hours = [hour("2026-10-20"), hour("2026-10-01"), hour("2026-11-02", "e2")]
  const rows = [plan("2026-11", 5), plan("2026-10", 3), plan("2026-12", 0)]
  it.each([
    ["an end", "2026-10-07", false, ["2026-10-20"], ["2026-11"]],
    ["closed with no end: every hour, no month", null, true, ["2026-10-01", "2026-10-20"], []],
    ["open with no end: nothing", null, false, [], []],
  ])("%s", (_, lastDay, closed, dates, months) => {
    const left = leftAfter("e1", lastDay, closed, hours, rows)
    expect([left.hours.map((c) => c.date), left.days.map((a) => a.yearMonth)]).toEqual([dates, months])
  })

  it("tells two reads apart by day, person and hours, not by their order", () => {
    const key = (list: Timecard[]) => leftKey(leftAfter("e1", "2026-10-07", false, list, []))
    const other = { ...hour("2026-10-20"), collaboratorId: "k1" }
    expect(key([other, hour("2026-10-20")])).toBe(key([hour("2026-10-20"), other]))
    expect(key([hour("2026-10-20")])).not.toBe(key([hour("2026-10-20", "e1", 4)]))
    expect(key([hour("2026-10-20")])).not.toBe(key([other]))
  })
})
