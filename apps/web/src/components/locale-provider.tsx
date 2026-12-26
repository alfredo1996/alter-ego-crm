"use client"

import { resolveLanguage, setAppLanguage, type AppLanguage } from "@alter-ego/kernel/locale"
import { defaultLabels, KitLabelsProvider, type KitLabels } from "@alter-ego/ui/labels"
import { useCurrentRecordTitle } from "@alter-ego/ui/record-title"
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
 * The tab's title, from the catalog and the route (the pages' static `metadata` is English: it stays for the first paint,
 * crawlers and no-JS). A route with no title of its own (sign-in, not-found) reads the brand, as the server's does.
 * Next streams a route's metadata `<title>` after it commits the route, in front of the one already there, so a
 * single write on a route change can be overwritten with English: an observer on the head writes ours back.
 */
function TabTitle({ skip }: { skip: boolean }) {
  const t = useTranslations()
  const path = usePathname() ?? ""
  // A detail page's record, once it has loaded (useRecordTitle); the generic word until then.
  const record = useCurrentRecordTitle()
  const [, first = "", second] = path.split("/")
  const slug = first as keyof (typeof catalogs)["en"]["nav"]["item"]
  let title = "Alter Ego"
  if (path === "/oauth/authorize") title = t("consent.title")
  else if (first === "upload") title = t("upload.title")
  else if (second && path.endsWith("/file")) title = t("tab.invoiceFile")
  else if (second && record) title = record
  else if (second && first === "clients") title = t("tab.client")
  else if (second && first === "contracts") title = t("tab.contract")
  else if (second && first === "solutions") title = t("tab.solution")
  else if (second && first === "accounts") title = t("tab.account")
  // Only a section's own page: /invoices/xyz and /settings/foo are not-found pages, and the nested routes are all named above.
  else if (!second && t.has(`nav.item.${slug}`)) title = t(`nav.item.${slug}`)
  // As the getter reads it back (spaces trimmed and collapsed): a record's name as stored would never compare
  // equal, and each write would call the observer again, for ever.
  title = title.replace(/[\t\n\f\r ]+/g, " ").trim()
  useEffect(() => {
    if (skip) return
    const write = () => {
      if (document.title !== title) document.title = title
    }
    write()
    const observer = new MutationObserver(write)
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [title, skip])
  return null
}

/**
 * The app's language. The server renders nothing outside the docs (so the routes stay static and never paint English
 * to an Italian user); the first client render matches it, and from the next one the stored setting is resolved
 * against the browser and the page appears. A switch remounts the page
 * under it, because the money and date formats are read from the kernel, not from context: every view formats again.
 */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const setting = useSettingsStore((s) => s.language)
  // False while hydrating (nothing paints yet), true from the first client render after it.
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
      <TabTitle skip={!hydrated || inDocs} />
      <KitLabelsBridge>
        {/* Blank until the language is known, so an Italian user never reads English first (sign-in, sign-up and the not-found pages share this gate). The docs paint at once: they carry their own language. */}
        <Fragment key={language}>{hydrated || inDocs ? children : null}</Fragment>
      </KitLabelsBridge>
    </NextIntlClientProvider>
  )
}
