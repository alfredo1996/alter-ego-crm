import { createTranslator } from "next-intl"

import { z } from "./lib/zod"
import english from "./messages/en.json"
import italian from "./messages/it.json"

import type { AppLanguage } from "@alter-ego/kernel/locale"

/** The cap the rules hold too (rent.rules). */
export const MAX_RENT = 1_000_000

/** A property is also a cost centre, and a cost centre allows 60 (schemas `project`, crm.rules): a longer house would save here and fail on its first movement. */
export const MAX_PROPERTY = 60

type Field = "firstName" | "surname" | "tenant" | "property" | "start" | "end" | "rent" | "contribution" | "agreedAmount" | "note"

const CATALOGS = { en: english, it: italian }
/** The sentences of a form error, in a language: the same catalog the page reads, so the schemas keep no English of their own. */
const sayIn = (language: AppLanguage) => createTranslator({ locale: language, messages: CATALOGS[language], namespace: "rent.errors" })

/** The tenant form's rules worded in a language: a page passes its own, the adapters and the MCP tools take `createTenantSchema` (English). */
export function tenantSchema(language: AppLanguage = "en") {
  const t = sayIn(language)
  const text = (max: number, what: Field) => z.string().trim().min(1, t("required", { what })).max(max, t("tooLong", { what }))
  const optionalText = (max: number) =>
    z
      .string()
      .trim()
      .max(max, t("tooLongShort"))
      .nullish()
      .transform((v) => v || null)
  return z.object({
    firstName: text(100, "firstName"),
    surname: text(100, "surname"),
    taxId: optionalText(50),
    street: optionalText(200),
    postcode: optionalText(20),
    city: optionalText(100),
    province: optionalText(50),
    country: optionalText(100),
  })
}

/** The lease form's rules, worded in a language; see `tenantSchema`. */
export function leaseSchema(language: AppLanguage = "en") {
  const t = sayIn(language)
  const text = (max: number, what: Field) => z.string().trim().min(1, t("required", { what })).max(max, t("tooLong", { what }))
  const optionalText = (max: number) =>
    z
      .string()
      .trim()
      .max(max, t("tooLongShort"))
      .nullish()
      .transform((v) => v || null)
  // z.iso.date() knows the calendar: 2026-02-31 is refused, so dayLabel can never throw on a stored lease.
  const isoDate = (what: Field) => z.iso.date(t("required", { what }))
  const amount = (what: Field) =>
    z.number(t("required", { what })).min(0, t("negative", { what })).max(MAX_RENT, t("tooHigh", { what }))

  return z
    .object({
      tenantId: text(200, "tenant"),
      property: text(MAX_PROPERTY, "property"),
      room: optionalText(100),
      rent: amount("rent"),
      contribution: amount("contribution")
        .nullish()
        .transform((v) => v ?? null),
      startDate: isoDate("start"),
      endDate: isoDate("end"),
      paidBy: optionalText(100),
      // At most 24 months, the cap the rules hold too (they cannot check the entries, this does).
      agreedMonths: z
        .record(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, t("agreedMonth")), z.object({ amount: amount("agreedAmount"), note: z.string().trim().max(200, t("tooLong", { what: "note" })).default("") }))
        .refine((m) => Object.keys(m).length <= 24, t("tooManyAgreed"))
        .nullish()
        .transform((v) => v ?? {}),
    })
    .refine((l) => l.endDate >= l.startDate, { path: ["endDate"], message: t("endBeforeStart") })
}

export const createTenantSchema = tenantSchema("en")
export const createLeaseSchema = leaseSchema("en")
