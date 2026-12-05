"use client"

import { formatNumericDate } from "@alter-ego/kernel/dates"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { TagChip } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { useToast } from "@alter-ego/ui/use-toast"
import { Copy, Key } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog"
import { SettingsRow } from "@/components/settings/settings-section"
import { useApiKeys, useCreateApiKey, useDeleteApiKey } from "@/hooks/use-api-keys"


export function ApiKeysSection({ userId }: { userId?: string }) {
  const { data: keys, isLoading } = useApiKeys()
  const createKey = useCreateApiKey()
  const deleteKey = useDeleteApiKey()
  const { toast } = useToast()
  const t = useTranslations()
  const [newKey, setNewKey] = useState<string | null>(null)
  // A tap on the trash revoked the key outright, like the tag and rule deletes; it asks first now.
  const [revoking, setRevoking] = useState<string | null>(null)

  if (!userId) return <SettingsRow label={t("settings.apiKeys.title")} hint={t("settings.apiKeys.signInHint")} />

  async function handleCreate() {
    try {
      const result = await createKey.mutateAsync()
      setNewKey(result.key)
      toast({ title: t("settings.apiKeys.created"), description: t("settings.apiKeys.createdHint") })
    } catch {
      toast({ title: t("settings.apiKeys.createFailed"), variant: "destructive" })
    }
  }

  async function handleCopy() {
    if (!newKey) return
    await navigator.clipboard.writeText(newKey)
    toast({ title: t("settings.apiKeys.copied") })
  }

  async function handleDelete(keyId: string) {
    try {
      await deleteKey.mutateAsync(keyId)
      setRevoking(null)
      toast({ title: t("settings.apiKeys.revoked") })
    } catch {
      toast({ title: t("settings.apiKeys.revokeFailed"), variant: "destructive" })
    }
  }

  return (
    <SettingsRow
      label={t("settings.apiKeys.title")}
      hint={t("settings.apiKeys.hint")}
      below={
        <>
          {newKey && (
            <div className="rounded-xl border border-warning/40 bg-warning-soft/60 p-3 text-warning-soft-foreground">
              <p className="mb-2 text-sm font-medium">{t("settings.apiKeys.copyNow")}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-md bg-background px-2 py-1 font-mono text-xs text-foreground">{newKey}</code>
                <Button variant="outline" size="icon" aria-label={t("settings.apiKeys.copy")} onClick={handleCopy}>
                  <Copy />
                </Button>
              </div>
            </div>
          )}

          {isLoading && <p className="text-sm text-muted-foreground">{t("settings.apiKeys.loading")}</p>}

          {keys && keys.length > 0 && (
            <ul className="flex flex-col divide-y divide-hairline rounded-xl border border-hairline">
              {keys.map((k) => (
                <li key={k.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1.5 py-1.5 pr-1.5 pl-3.5">
                  <TagChip className="px-2 py-[3px] text-[12.5px]">{k.prefix}</TagChip>
                  <span className="flex-1 text-[13px] text-muted-foreground">
                    {t.rich("settings.apiKeys.createdOn", {
                      date: formatNumericDate(new Date(k.createdAt)),
                      mono: (chunks) => <span className="font-mono text-xs">{chunks}</span>,
                    })}
                  </span>
                  <Button variant="ghost" size="lg" onClick={() => setRevoking(k.id)} disabled={deleteKey.isPending} aria-label={t("settings.apiKeys.revokeKey", { prefix: k.prefix })}>
                    {t("settings.apiKeys.revoke")}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {keys && keys.length === 0 && !newKey && <EmptyPrompt variant="inline" title={t("settings.apiKeys.none")} />}
        </>
      }
    >
      <Button variant="outline" size="lg" onClick={handleCreate} disabled={createKey.isPending}>
        <Key />
        {createKey.isPending ? t("settings.apiKeys.generating") : t("settings.apiKeys.generate")}
      </Button>

      <ConfirmDeleteDialog
        open={!!revoking}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={t("settings.apiKeys.revokeTitle")}
        description={t("settings.apiKeys.revokeDescription")}
        onConfirm={() => revoking && handleDelete(revoking)}
        isPending={deleteKey.isPending}
        confirmLabel={t("settings.apiKeys.revoke")}
        pendingLabel={t("settings.apiKeys.revoking")}
        cancelLabel={t("settings.cancel")}
      />
    </SettingsRow>
  )
}
