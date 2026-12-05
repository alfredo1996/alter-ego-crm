"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { useToast } from "@alter-ego/ui/use-toast"
import { Download } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { SettingsRow } from "./settings-section"
import { getBackend, useAuth } from "../../host"
import { fetchFullExport, downloadJson, fullExportFileName } from "../../lib/full-export"

export function DataExportSection() {
  const t = useTranslations("finance.settings")
  const { user } = useAuth()
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)

  async function handleExport() {
    if (!user) return
    setBusy(true)
    try {
      const now = new Date()
      const data = await fetchFullExport(getBackend().db, user.id, now)
      downloadJson(data, fullExportFileName(now))
      toast({ title: t("data.downloaded"), description: t("data.downloadedHint") })
    } catch (err) {
      toast({
        title: t("data.exportFailed"),
        description: err instanceof Error ? err.message : t("common.unknownError"),
        variant: "destructive",
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsRow label={t("data.backup")} hint={t("data.backupHint")}>
      <Button variant="outline" size="lg" onClick={handleExport} disabled={busy}>
        <Download />
        {busy ? t("data.preparing") : t("data.export")}
      </Button>
    </SettingsRow>
  )
}
