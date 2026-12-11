"use client"

import { eurCents } from "@alter-ego/kernel/currency"
import { formatDate, parseYearMonth } from "@alter-ego/kernel/dates"
import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { useTranslations } from "next-intl"
import { useRef, useState, useSyncExternalStore } from "react"

import { AuthAlert, AuthCard, AuthShell } from "@/components/auth/auth-shell"
import { formatFileSize, INVOICE_FILE_EXTENSION, invoiceFileKind } from "@/lib/invoice-files"

import type { UploadPageState } from "@/lib/upload-page"
import type { InvoiceFileKind } from "@/types"

const subscribeNothing = () => () => undefined

type Ready = Extract<UploadPageState, { state: "ready" }>

/** Why a picked file is not sent, before any request: over the limit, not a file the app takes, or not the kind the link is for. */
export function refusalOf(file: { name: string; size: number }, link: { kind: InvoiceFileKind; maxBytes: number; declaredSize: number | null }): "size" | "type" | "mismatch" | "empty" | "declared" | null {
  const kind = invoiceFileKind(file.name)
  if (!kind) return "type"
  if (kind !== link.kind) return "mismatch"
  if (file.size === 0) return "empty"
  if (file.size > link.maxBytes) return "size"
  // The route accepts a smaller file, but complete_upload then refuses it against the declared size.
  return link.declaredSize !== null && file.size !== link.declaredSize ? "declared" : null
}

type Phase =
  | { at: "idle" }
  | { at: "chosen"; file: File }
  | { at: "refused"; file: File; why: NonNullable<ReturnType<typeof refusalOf>> }
  | { at: "sending"; file: File; sent: number }
  | { at: "arrived" }
  | { at: "failed" }
  | { at: "invalid" }

/**
 * The page behind create_upload_url's pageUrl. The token in the address is the only credential, so there is no
 * sign-in. It only sends the bytes (PUT): the row changes at complete_upload, never here.
 */
export function UploadFile({ token, view }: { token: string; view: UploadPageState }) {
  const t = useTranslations()
  const input = useRef<HTMLInputElement>(null)
  const [phase, setPhase] = useState<Phase>(view.state === "invalid" ? { at: "invalid" } : view.received ? { at: "arrived" } : { at: "idle" })
  const [copied, setCopied] = useState(false)
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false)

  if (phase.at === "invalid" || view.state === "invalid") {
    return (
      <AuthShell>
        <AuthCard title={t("upload.invalidTitle")} subtitle={t("upload.invalid")}>
          {null}
        </AuthCard>
      </AuthShell>
    )
  }
  const link: Ready = view

  const choose = (file: File | undefined) => {
    if (!file) return
    const why = refusalOf(file, link)
    setPhase(why ? { at: "refused", file, why } : { at: "chosen", file })
  }

  // XMLHttpRequest, not fetch: only it reports how much of the body has gone.
  const send = (file: File) => {
    const xhr = new XMLHttpRequest()
    xhr.open("PUT", `/api/uploads/${token}`)
    xhr.upload.onprogress = (e) => e.lengthComputable && setPhase({ at: "sending", file, sent: e.loaded })
    // After the claim the route fails the upload on 400, 413 and 500, so a retry would only meet 409: that link is gone.
    xhr.onload = () => setPhase(xhr.status === 201 ? { at: "arrived" } : [400, 404, 409, 410, 413, 500].includes(xhr.status) ? { at: "invalid" } : { at: "failed" })
    xhr.onerror = () => setPhase({ at: "failed" })
    setPhase({ at: "sending", file, sent: 0 })
    xhr.send(file)
  }

  const limit = formatFileSize(link.maxBytes)
  // A cost's day is a local midnight: the server (UTC) and the browser would print different days, so only the browser prints it.
  const date = !mounted ? "" : link.target === "invoice" ? formatDate(parseYearMonth(link.date.slice(0, 7)), "MMMM yyyy") : formatDate(new Date(link.date))
  const doneWord = t("upload.doneWord")
  const refusal = (p: Extract<Phase, { at: "refused" }>) =>
    p.why === "size"
      ? t("upload.tooBig", { name: p.file.name, limit })
      : p.why === "empty"
        ? t("upload.empty", { name: p.file.name })
        : p.why === "declared"
          ? t("upload.wrongSize", { name: p.file.name, size: formatFileSize(link.declaredSize ?? 0) })
          : t("upload.wrongType", { expected: link.name, extension: INVOICE_FILE_EXTENSION[link.kind] })

  return (
    <AuthShell>
      <AuthCard
        title={t("upload.title")}
        subtitle={t("upload.lead", { extension: INVOICE_FILE_EXTENSION[link.kind], limit })}
        footer={t("upload.footer")}
      >
        <div className="mb-4 rounded-lg bg-muted px-3 py-3 text-sm">
          <div className="text-xs text-muted-foreground">{link.target === "cost" ? t("upload.kind.cost") : t("upload.kind.invoice")}</div>
          <div className="font-medium">{link.label}</div>
          <div className="text-muted-foreground">
            {/* As the Costs table shows a row: net, to the cent, plus VAT. */}
            {eurCents(link.amount)}
            {link.vat !== 0 && ` ${t("costs.recurring.plusVat", { amount: eurCents(link.vat) })}`}
            {date && ` · ${date}`}
          </div>
          <div className="mt-2 break-all font-mono text-xs">{link.name}</div>
          <div className="sr-only">{t("upload.expected", { name: link.name })}</div>
        </div>

        {phase.at === "arrived" ? (
          <div className="space-y-3">
            <StatusPill tone="success">{t("upload.arrived")}</StatusPill>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm">{t("upload.writeDone", { word: doneWord })}</p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => navigator.clipboard.writeText(doneWord).then(() => setCopied(true))}
              >
                {copied ? t("upload.copied") : t("upload.copy")}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">{t("upload.arrivedNote")}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <input
              ref={input}
              id="upload-file"
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-label={t("upload.fileLabel")}
              accept={link.kind === "p7m" ? ".p7m" : INVOICE_FILE_EXTENSION[link.kind]}
              onChange={(e) => choose(e.target.files?.[0])}
            />
            {phase.at === "idle" && (
              <button
                type="button"
                className="flex min-h-24 w-full items-center justify-center rounded-lg border-2 border-dashed px-4 text-center text-sm text-muted-foreground"
                onClick={() => input.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  choose(e.dataTransfer.files[0])
                }}
              >
                {t("upload.drop")}
              </button>
            )}
            {phase.at === "refused" && <AuthAlert>{refusal(phase)}</AuthAlert>}
            {phase.at === "failed" && <AuthAlert>{t("upload.failed")}</AuthAlert>}
            {(phase.at === "chosen" || phase.at === "sending") && (
              <p className="break-all text-sm">
                {phase.file.name} <span className="text-muted-foreground">({formatFileSize(phase.file.size)})</span>
              </p>
            )}
            {phase.at === "sending" && (
              <div className="space-y-1">
                <div
                  role="progressbar"
                  aria-label={t("upload.progress")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round((phase.sent / phase.file.size) * 100)}
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div className="h-full bg-primary" style={{ width: `${(phase.sent / phase.file.size) * 100}%` }} />
                </div>
                <p className="text-sm text-muted-foreground">
                  {t("upload.sending", { sent: formatFileSize(phase.sent), total: formatFileSize(phase.file.size) })}
                </p>
              </div>
            )}
            {phase.at !== "sending" && (
              <div className="flex flex-col gap-2">
                {(phase.at === "idle" || phase.at === "chosen") && (
                  <Button type="button" size="lg" className="w-full" disabled={phase.at === "idle"} onClick={() => phase.at === "chosen" && send(phase.file)}>
                    {t("upload.submit")}
                  </Button>
                )}
                {phase.at !== "idle" && (
                  <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => input.current?.click()}>
                    {t("upload.chooseAnother")}
                  </Button>
                )}
              </div>
            )}
            <p className="text-sm text-muted-foreground">{t("upload.expires", { minutes: link.minutesLeft })}</p>
          </div>
        )}
      </AuthCard>
    </AuthShell>
  )
}
