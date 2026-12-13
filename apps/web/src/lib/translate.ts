import { createTranslator, type useTranslations } from "next-intl"

import { catalogs } from "@/messages"

/** What `useTranslations()` hands a component: a helper that words something takes it, so it never reads a hook. */
export type Translator = ReturnType<typeof useTranslations<never>>

/**
 * The English translator, for a caller with no component (a test, a helper's default): the same words the
 * catalog has under `en`, so a helper has one set of sentences, not an English copy of its own.
 */
export const english = createTranslator({ locale: "en", messages: catalogs.en }) as unknown as Translator

/** A translator that takes a key built at run time: what a helper's call site passes, since its keys are literals the catalog scan (messages/__tests__/catalogs.test.ts) reads in the forms `say(t)("…")`, `s("…")`, `refuse("…")` and `.rich("…")`.
 * A call it cannot read (a key passed in a variable) is unchecked: write the literal at the call. */
export type Say = (key: string, values?: Record<string, string | number>) => string
export const say = (t: Translator) => t as unknown as Say

/** A month name opens lowercase in Italian: a line that starts with one still starts with a capital. */
export const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
