"use client"

import { eurShort } from "@alter-ego/kernel/currency"
import { formatDate, formatYearMonth } from "@alter-ego/kernel/dates"
import { parseISO } from "date-fns"


import type { NotSetItem } from "./details"
import type { Cell } from "./rent"
import type { Lease } from "./types"
import type { useTranslations } from "next-intl"

/** The namespace of every key in this file: the catalog scan reads it from here (a translator made with it, as the tests do, says "rent"). */
export const RENT_TRANSLATOR = { namespace: "rent" } as const

/** What a component hands in: the words below take a translator, so a test can hand them any language. */
export type RentT = ReturnType<typeof useTranslations<"rent">>

/** −€5, never a hyphen: the minus the page prints. */
export const money = (n: number) => eurShort(n).replace("-", "−")

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "October 2026" / "Ottobre 2026": a title, a pill, a list option. Money and dates follow the app's language through the kernel. */
export const fullMonth = (month: string) => cap(formatYearMonth(month))
/** "October 2026" / "ottobre 2026": the month inside a sentence. */
export const monthPhrase = (month: string) => formatYearMonth(month)
/** "October" / "ottobre". */
export const monthName = (month: string) => formatYearMonth(month, "MMMM")
/** "Oct" / "ott". */
export const shortMonth = (month: string) => formatYearMonth(month, "MMM")
/** "Sep 2026" / "set 2026", as the page says where a lease runs. */
export const monthLabel = (iso: string) => formatDate(parseISO(iso), "MMM yyyy")

/** Every sentence of the Rent page that is built from parts, in the language of the translator it is given. */
export function wordsOf(t: RentT) {
  const list = (items: string[]) => (items.length < 2 ? items.join("") : t("common.listAnd", { head: items.slice(0, -1).join(", "), last: items[items.length - 1] }))
  const item = (code: NotSetItem) => ({ room: t("notSet.room"), "tax ID": t("notSet.taxId"), residence: t("notSet.residence") })[code]

  /** The state in words, never colour alone: Paid, €150 short, Missing, Not yet, or what is due later. */
  const statusWord = (c: Cell): string => {
    switch (c.status) {
      case "paid":
        return t("status.paid")
      case "partial":
        return t("status.short", { amount: money(c.due - c.paid) })
      case "missing":
        return t("status.missing")
      case "not-yet":
        return t("status.notYet")
      case "due-later":
        return t("status.dueLater", { amount: money(c.due) })
      case "outside":
        return ""
    }
  }

  /** The small lines under the word: what was paid of what, an agreed amount, an offset, Not invoiced. */
  const statusNotes = (c: Cell): string[] => {
    const notes: string[] = []
    if (c.status === "partial") notes.push(t("status.of", { paid: money(c.paid), due: money(c.due) }))
    if (c.status === "not-yet" || c.status === "missing") notes.push(t("status.due", { amount: money(c.due) }))
    if (c.agreed) notes.push(t("status.agreed", { amount: money(c.agreed.amount) }))
    if (c.offset > 0) notes.push(t("status.offset", { amount: money(c.offset) }))
    if (c.status === "paid" && !c.invoiced) notes.push(t("status.notInvoiced"))
    return notes
  }

  /** "Elena Ivanova, September: paid, not invoiced": what a screen reader hears for a cell. */
  const cellName = (name: string, month: string, c: Cell) => {
    const extras = [
      c.agreed && t("grid.agreedAria", { amount: c.agreed.amount }),
      c.offset > 0 && t("grid.offsetAria", { amount: c.offset }),
      c.status === "paid" && !c.invoiced && t("grid.notInvoicedAria"),
    ].filter(Boolean)
    return t("grid.cell", { name, month: monthName(month), details: [statusWord(c).toLowerCase(), ...extras].join(", ") })
  }

  /** "Not set: room, tax ID", or null when nothing is missing. */
  const notSetLine = (items: NotSetItem[]) => (items.length ? t("notSet.line", { items: items.map(item).join(", ") }) : null)

  /** "Tax ID and residence not set" for the lease dialog's Edit Tenant link; null when nothing is missing. */
  const notSetWords = (items: NotSetItem[]) => {
    if (!items.length) return null
    const words = list(items.map(item))
    return t("notSet.words", { count: items.length, list: words, listCap: cap(words) })
  }

  /** A house header's room count: "2 rooms, 1 not set", "rooms not set", "1 room". Only rooms that are set are counted; a tenant with no room counts once. */
  const roomsText = (leases: Pick<Lease, "tenantId" | "room">[]): string => {
    const rooms = new Set(leases.flatMap((l) => (l.room ? [l.room] : [])))
    const unset = new Set(leases.filter((l) => !l.room).map((l) => l.tenantId)).size
    if (rooms.size === 0) return leases.length === 1 ? t("page.house.roomNotSet") : t("page.house.roomsNotSet")
    const count = t("page.house.rooms", { n: rooms.size })
    return unset ? t("page.house.roomsUnset", { rooms: count, n: unset }) : count
  }

  return { t, list, statusWord, statusNotes, cellName, notSetLine, notSetWords, roomsText }
}
