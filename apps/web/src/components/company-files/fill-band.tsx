"use client"

import { Button } from "@alter-ego/ui/ui/button"
import { cn } from "@alter-ego/ui/utils"
import { FileText, Upload } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useEffect, useRef, useState, type ReactNode } from "react"

/** A button in the band: Add It as a Cost, Record It as an Invoice. */
export interface BandAction {
  label: string
  /** The page the other form lives on: the link runs `onClick` (which leaves the file there) and goes. */
  href: string
  onClick: () => void
}

/** A link's click that leaves the file for the next page: not a new tab, where this page would keep it for a later visit. */
export const handOffClick = (onClick: () => void) => (e: React.MouseEvent) => {
  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) onClick()
}

function ActionLink({ action }: { action: BandAction }) {
  return (
    <Button asChild size="sm" className="max-sm:flex-1">
      <Link href={action.href} onClick={handOffClick(action.onClick)}>
        {action.label}
      </Link>
    </Button>
  )
}

/** The "From the file" tag beside a label whose value the XML filled in. */
export function FromFileTag({ className }: { className?: string }) {
  const t = useTranslations()
  return (
    <span className={cn("rounded-full bg-muted px-2 py-px text-[11px] font-semibold text-muted-foreground", className)}>{t("fill.tag")}</span>
  )
}

/**
 * The band at the top of Record Invoice and New Cost. It is the one place an XML fills a form: empty it
 * is a drop zone, filled it names the file with a line of what to check, and a file the form cannot use
 * is refused in red with the way to the other form. A file dropped under Invoice Files never comes here.
 */
export function FillBand({
  noun,
  filled,
  refusal,
  onFile,
  onClear,
  onImport,
  disabled,
}: {
  noun: "invoice" | "cost"
  /** The file the form was filled from, and the line under it. */
  filled?: { name: string; text: string; action?: BandAction }
  /** Why the last file filled nothing. */
  refusal?: { title: string; text: string; action?: BandAction }
  onFile: (file: File) => void
  onClear: () => void
  /** Costs only: opens Import Invoices, for several files at once. */
  onImport?: () => void
  disabled?: boolean
}) {
  const t = useTranslations()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const choose = () => input.current?.click()
  // The form behind a filled or refused band is new, so the button that was pressed is gone: focus lands on the band's line.
  const line = useRef<HTMLDivElement>(null)
  const announced = filled !== undefined || refusal !== undefined
  useEffect(() => {
    if (announced) line.current?.focus()
  }, [announced])
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      if (!disabled) setDragging(true)
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setDragging(false)
      const file = e.dataTransfer.files[0]
      if (file && !disabled) onFile(file)
    },
  }
  const chooser = (
    <input
      ref={input}
      type="file"
      className="sr-only"
      tabIndex={-1}
      aria-label={t("fill.chooseLabel")}
      accept=".xml,.p7m,application/xml,text/xml"
      disabled={disabled}
      onChange={(e) => {
        const file = e.target.files?.[0]
        if (file) onFile(file)
        e.target.value = "" // The same file can be chosen again.
      }}
    />
  )

  if (refusal) {
    return (
      <div role="alert" {...drop} className="flex flex-wrap items-start gap-3 rounded-[10px] border border-destructive/50 bg-destructive/5 p-3">
        {chooser}
        <div ref={line} tabIndex={-1} className="min-w-0 flex-1 basis-56 space-y-1 outline-none">
          <p className="text-sm font-medium">{refusal.title}</p>
          {refusal.text && <p className="text-[0.8rem] leading-relaxed text-muted-foreground">{refusal.text}</p>}
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          {refusal.action && <ActionLink action={refusal.action} />}
          <Button type="button" variant="outline" size="sm" className="max-sm:flex-1" disabled={disabled} onClick={choose}>
            {t("fill.chooseAnother")}
          </Button>
        </div>
      </div>
    )
  }

  if (filled) {
    return (
      <div {...drop} className="flex flex-wrap items-start gap-3 rounded-[10px] border bg-muted/40 p-3">
        {chooser}
        <FileText aria-hidden className="mt-0.5 size-5 flex-none text-muted-foreground" />
        <div ref={line} role="status" tabIndex={-1} className="min-w-0 flex-1 basis-56 space-y-1 outline-none">
          <p className="text-sm font-medium [overflow-wrap:anywhere]">{t("fill.filledFrom", { name: filled.name })}</p>
          <p className="text-[0.8rem] leading-relaxed text-muted-foreground">{filled.text}</p>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          {filled.action && <ActionLink action={filled.action} />}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-sm:flex-1"
            disabled={disabled}
            onClick={() => {
              onClear()
              // The form is rebuilt without the file: its first button is where focus belongs.
              setTimeout(() => document.querySelector<HTMLElement>("[data-fill-choose]")?.focus(), 0)
            }}
          >
            {t("fill.clear")}
          </Button>
        </div>
      </div>
    )
  }

  const hint: ReactNode =
    noun === "cost" && onImport
      ? t.rich("fill.costHint", {
          import: (chunks) => (
            <Button type="button" variant="link" className="h-auto p-0 text-[0.8rem]" onClick={onImport}>
              {chunks}
            </Button>
          ),
        })
      : t(noun === "cost" ? "fill.costHintPlain" : "fill.invoiceHint")
  return (
    <div
      {...drop}
      className={cn("flex flex-wrap items-center gap-3 rounded-[10px] border border-dashed bg-muted/40 p-3", dragging && "border-foreground bg-muted")}
    >
      {chooser}
      <Upload aria-hidden className="size-5 flex-none text-muted-foreground" />
      <div className="min-w-0 flex-1 basis-56 space-y-1">
        <p className="text-sm font-medium">{t(noun === "cost" ? "fill.costTitle" : "fill.invoiceTitle")}</p>
        <p className="text-[0.8rem] leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      <Button type="button" variant="outline" size="sm" className="max-sm:w-full" disabled={disabled} data-fill-choose onClick={choose}>
        {t("fill.chooseButton")}
      </Button>
    </div>
  )
}
