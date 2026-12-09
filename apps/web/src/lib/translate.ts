import { createTranslator, type useTranslations } from "next-intl"

import { catalogs } from "@/messages"

/** What `useTranslations()` hands a component: a helper that words something takes it, so it never reads a hook. */
export type Translator = ReturnType<typeof useTranslations<never>>

/**
 * The English translator, for a caller with no component (a test, a helper's default): the same words the
 * catalog has under `en`, so a helper has one set of sentences, not an English copy of its own.
 */
export const english = createTranslator({ locale: "en", messages: catalogs.en }) as unknown as Translator
