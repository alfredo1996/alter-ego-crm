import en from "@/messages/en.json"
import { isModuleOn, MODULES } from "@/modules"

import type { ModuleId } from "@/modules"

// One source: the English catalog's consent.data, whose keys the catalog test pins to MODULES, so a new
// plugin id fails there until it has a phrase. The consent screen reads the catalog in the app's language.
const PHRASES: Record<ModuleId, string> = en.consent.data

/**
 * What this build runs, in words, lower-case: one phrase per plugin that is on, in MODULES order.
 * The manifest and the page's meta description read it (English); the OAuth consent screen builds the same
 * sentence from the catalog in the app's language. None names data the build does not have. Empty only if no plugin is on, which resolveModules never yields.
 */
export function enabledDataPhrase(): string {
  return MODULES.filter((m) => isModuleOn(m.id))
    .map((m) => PHRASES[m.id])
    .join("; ")
}

/** The same phrase with a capital, or "Alter Ego" as the guard for an empty set. */
export function appDescription(): string {
  const text = enabledDataPhrase()
  return text ? text[0]!.toUpperCase() + text.slice(1) : "Alter Ego"
}
