"use client"

import { dateLocale } from "@alter-ego/kernel/dates"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { formatDistanceToNow } from "date-fns"
import { Check } from "lucide-react"
import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"

import { SettingsRow } from "@/components/settings/settings-section"
import { useFicStatus } from "@/hooks/use-fic-status"

import type { FicRefusal } from "@/types/fic"
import type { ReactNode } from "react"

const REFUSALS = {
  token: "settings.fic.refusedToken",
  scope: "settings.fic.refusedScope",
  forbidden: "settings.fic.refusedForbidden",
  several_companies: "settings.fic.severalCompanies",
  unknown_company: "settings.fic.unknownCompany",
  no_company: "settings.fic.noCompany",
} as const satisfies Record<FicRefusal, string>

const code = (chunks: ReactNode) => <code className="rounded-md border bg-muted px-1.5 py-px font-mono text-xs">{chunks}</code>

/** Whether the deployment's token reaches Fatture in Cloud, and which company it invoices for. */
export function FicSection() {
  const t = useTranslations()
  const locale = useLocale()
  const { data, isError, isFetching, dataUpdatedAt, refetch } = useFicStatus()

  const guide = (
    <Link href={`/${locale === "it" ? "it" : "en"}/docs/deployment/fatture-in-cloud`} className="inline-flex min-h-11 items-center self-start text-sm font-medium underline underline-offset-4 sm:min-h-0">
      {t("settings.fic.guide")}
    </Link>
  )
  const checkButton = (
    <Button variant="outline" size="lg" className="self-start" onClick={() => refetch()} disabled={isFetching}>
      {isFetching ? t("settings.fic.checking") : t("settings.fic.check")}
    </Button>
  )

  let state: ReactNode
  if (isError) {
    state = (
      <>
        <p className="text-sm">{t("settings.fic.unreachable")}</p>
        {checkButton}
      </>
    )
  } else if (!data) {
    state = <p className="text-sm text-muted-foreground">{t("settings.fic.checking")}</p>
  } else if (data.state === "not_set_up") {
    state = (
      <>
        <StatusPill className="self-start">{t("settings.fic.notSetUp")}</StatusPill>
        <p className="text-sm">{t.rich("settings.fic.setUpHint", { code })}</p>
        {guide}
      </>
    )
  } else if (data.state === "connected") {
    state = (
      <>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone="success" className="gap-1.5">
            <Check aria-hidden className="size-3" />
            {t("settings.fic.connected")}
          </StatusPill>
          <span className="text-[15px] font-medium break-words">{data.company}</span>
        </div>
        <p className="text-[13px] text-muted-foreground">
          {t("settings.fic.checked", { ago: formatDistanceToNow(dataUpdatedAt, { addSuffix: true, locale: dateLocale() }) })}
        </p>
        {checkButton}
      </>
    )
  } else {
    const tokenRefused = data.reason === "token" || data.reason === "scope" || data.reason === "forbidden"
    state = (
      <>
        <StatusPill tone="danger" className="self-start">
          {tokenRefused ? t("settings.fic.tokenRefused") : t("settings.fic.notConnected")}
        </StatusPill>
        <p className="text-sm break-words">{t.rich(REFUSALS[data.reason], { code, scope: data.scope ?? "", message: data.message ?? "" })}</p>
        {guide}
        {checkButton}
      </>
    )
  }

  return (
    <SettingsRow label={t("settings.fic.title")} hint={t("settings.fic.hint")}>
      <div aria-live="polite" className="flex min-w-0 flex-[1_1_320px] flex-col gap-2.5">
        {state}
      </div>
    </SettingsRow>
  )
}
