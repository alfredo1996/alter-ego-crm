"use client"

import { resolveLanguage, setAppLanguage, type AppLanguage } from "@alter-ego/kernel/locale"
import { NextIntlClientProvider } from "next-intl"
import { Fragment, useEffect, useSyncExternalStore, type ReactNode } from "react"

import { LANGUAGE_COOKIE } from "@/lib/language-cookie"
import en from "@/messages/en.json"
import it from "@/messages/it.json"
import { useSettingsStore } from "@/stores/settings-store"

const catalogs = { en, it }
const subscribeNever = () => () => {}

/**
 * The app's language. It starts as the language the server rendered (`initialLanguage`, from a cookie the
 * client wrote), so hydration matches; after mount it resolves the stored setting against the browser and
 * switches if they differ. A switch remounts the page under it, because the money and date formats are read
 * from the kernel, not from context: every view formats again.
 */
export function LocaleProvider({ initialLanguage, children }: { initialLanguage: AppLanguage; children: ReactNode }) {
  const setting = useSettingsStore((s) => s.language)
  // False while hydrating (the server's language stands), true from the first client render after it.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false)
  const language = hydrated ? resolveLanguage(setting, navigator.language) : initialLanguage
  // ponytail: a module-level setting read at render. A server render is synchronous from here to the
  // children, and the pages format money after sign-in, on the client; a per-request context is the upgrade
  // path if a server-rendered page ever prints money.
  setAppLanguage(language)

  useEffect(() => {
    document.documentElement.lang = language
    document.cookie = `${LANGUAGE_COOKIE}=${language}; path=/; max-age=31536000; samesite=lax`
  }, [language])

  return (
    <NextIntlClientProvider locale={language} messages={catalogs[language]} timeZone="Europe/Rome">
      <Fragment key={language}>{children}</Fragment>
    </NextIntlClientProvider>
  )
}
