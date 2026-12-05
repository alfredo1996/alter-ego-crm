"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { useToast } from "@alter-ego/ui/use-toast"
import { Unplug } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { SettingsRow } from "@/components/settings/settings-section"
import { useAuth } from "@/hooks/use-auth"


/** Revokes every OAuth grant (Claude and other MCP connectors) of the signed-in user. */
export function ConnectorsSection() {
  const { getIdToken } = useAuth()
  const { toast } = useToast()
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  async function disconnect() {
    setPending(true)
    try {
      const idToken = await getIdToken()
      const res = await fetch("/api/oauth/disconnect", {
        method: "POST",
        headers: { authorization: `Bearer ${idToken}` },
      })
      if (!res.ok) throw new Error("disconnect failed")
      const { revoked } = (await res.json()) as { revoked: number }
      toast({ title: t("settings.connectors.disconnected"), description: t("settings.connectors.tokensRevoked", { count: revoked }) })
      setOpen(false)
    } catch {
      toast({ title: t("settings.connectors.disconnectFailed"), variant: "destructive" })
    } finally {
      setPending(false)
    }
  }

  return (
    <SettingsRow label={t("settings.connectors.title")} hint={t("settings.connectors.hint")}>
      <Button variant="outline" size="lg" onClick={() => setOpen(true)}>
        <Unplug />
        {t("settings.connectors.disconnectAll")}
      </Button>
      <ConfirmDeleteDialog
        open={open}
        onOpenChange={setOpen}
        title={t("settings.connectors.disconnectAll")}
        description={t("settings.connectors.dialogDescription")}
        onConfirm={disconnect}
        isPending={pending}
        confirmLabel={t("settings.connectors.disconnect")}
        pendingLabel={t("settings.connectors.disconnecting")}
        cancelLabel={t("settings.cancel")}
      />
    </SettingsRow>
  )
}
