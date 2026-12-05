import { resolveLanguage, type AppLanguage } from "@alter-ego/kernel/locale"

/** The language the client last showed. The server reads it so its first render is already in that language. */
export const LANGUAGE_COOKIE = "ae-lang"

/**
 * The language a server render uses: the cookie the client wrote, else the request's Accept-Language
 * (the same rule Browser follows on the client), else English.
 */
export function serverLanguage(cookie: string | undefined, acceptLanguage: string | null): AppLanguage {
  if (cookie === "it" || cookie === "en") return cookie
  return resolveLanguage("browser", acceptLanguage?.split(",")[0]?.trim())
}
