/**
 * The language of the app's formats. The app sets it from the user's setting; money and
 * dates read it, so no call site passes a locale. The kernel imports nothing app-side.
 */
export type AppLanguage = "en" | "it"
export type LanguageSetting = "browser" | AppLanguage

let current: AppLanguage = "en"

export function setAppLanguage(language: AppLanguage): void {
  current = language
}

export function getAppLanguage(): AppLanguage {
  return current
}

/** Browser follows the browser's language: Italian when it starts with "it", English otherwise. */
export function resolveLanguage(setting: LanguageSetting | null | undefined, browserLanguage?: string): AppLanguage {
  if (setting === "en" || setting === "it") return setting
  // "browser", and anything else a stored value could hold (an old build, a hand-edited store).
  return browserLanguage?.toLowerCase().startsWith("it") ? "it" : "en"
}

/** The Intl tag of each language's formats. */
export const INTL_LOCALE: Record<AppLanguage, string> = { en: "en-IE", it: "it-IT" }
