"use client"

import { resolveLanguage, setAppLanguage, type AppLanguage } from "@alter-ego/kernel/locale"
import { usePathname } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { Fragment, useEffect, useSyncExternalStore, type ReactNode } from "react"

import { catalogs } from "@/messages"
import { useSettingsStore } from "@/stores/settings-store"

const subscribeNever = () => () => {}

/**
 * The app's language. The server renders English (so the routes stay static); the first client render
 * matches it, and from the next one the stored setting is resolved against the browser. The app's pages
 * render only after sign-in, on the client, so none of them paints English first. A switch remounts the page
 * under it, because the money and date formats are read from the kernel, not from context: every view formats again.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const setting = useSettingsStore((s) => s.language)
  // False while hydrating (the server's language stands), true from the first client render after it.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false)
  const language: AppLanguage = hydrated ? resolveLanguage(setting, navigator.language) : "en"
  // The docs choose their own <html lang> (/en/docs, /it/docs): the app language must not overwrite it.
  const inDocs = /^\/(en|it)\/docs(\/|$)/.test(usePathname() ?? "")
  // ponytail: a module-level setting read at render. A server render is synchronous from here to the
  // children, and the pages format money after sign-in, on the client; a per-request context is the upgrade
  // path if a server-rendered page ever prints money.
  setAppLanguage(language)

  useEffect(() => {
    if (!inDocs) document.documentElement.lang = language
  }, [language, inDocs])

  return (
    <NextIntlClientProvider locale={language} messages={catalogs[language]} timeZone="Europe/Rome">
      <Fragment key={language}>{children}</Fragment>
    </NextIntlClientProvider>
  )
}
