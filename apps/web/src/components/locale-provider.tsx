"use client"

import { resolveLanguage, setAppLanguage, type AppLanguage } from "@alter-ego/kernel/locale"
import { defaultLabels, KitLabelsProvider, type KitLabels } from "@alter-ego/ui/labels"
import { usePathname } from "next/navigation"
import { NextIntlClientProvider, useTranslations } from "next-intl"
import { Fragment, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react"

import { catalogs } from "@/messages"
import { useSettingsStore } from "@/stores/settings-store"

const subscribeNever = () => () => {}

/**
 * The words the UI kit owns (a close button's name, "Filters", the date presets), from the catalog's `kit` section,
 * handed to every kit component on every page (raw, because the kit fills its own {count} and {label}): a page not translated yet still has an Italian kit.
 */
function KitLabelsBridge({ children }: { children: ReactNode }) {
  const t = useTranslations()
  const labels = useMemo(
    () => Object.fromEntries((Object.keys(defaultLabels) as (keyof KitLabels)[]).map((key) => [key, t.raw(`kit.${key}`)])) as KitLabels,
    [t],
  )
  return <KitLabelsProvider labels={labels}>{children}</KitLabelsProvider>
}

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
      <KitLabelsBridge>
        <Fragment key={language}>{children}</Fragment>
      </KitLabelsBridge>
    </NextIntlClientProvider>
  )
}
