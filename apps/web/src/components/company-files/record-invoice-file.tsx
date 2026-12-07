"use client"

import { PageLoader } from "@alter-ego/ui/page/page-state"
import Link from "next/link"
import { useTranslations } from "next-intl"

import { InvoiceFileView, ViewerToolbar } from "@/components/company-files/invoice-file-view"
import { useAuth } from "@/hooks/use-auth"
import { useCompanyExpenses } from "@/hooks/use-company-expenses"
import { useInvoices } from "@/hooks/use-invoices"
import { fileIdOf } from "@/lib/invoice-files"

import type { InvoiceFile } from "@/types"

const NOUN = { cost: { label: "files.viewer.openCost", list: "/costs" }, invoice: { label: "files.viewer.openInvoice", list: "/invoices" } } as const

/** A viewer page that has no invoice to show: the toolbar with its h1, and why. */
function Notice({ noun, title, children, openId }: { noun: keyof typeof NOUN; title: string; children: React.ReactNode; openId?: string }) {
  const t = useTranslations()
  return (
    <div className="min-h-screen bg-muted">
      <ViewerToolbar heading={title} back={{ href: NOUN[noun].list }} />
      <div className="mx-auto max-w-xl p-4 text-sm sm:p-6">
        <p role="alert" className="rounded-xl border bg-background p-5">
          {children}
        </p>
        {openId && (
          <Link href={`${NOUN[noun].list}?open=${encodeURIComponent(openId)}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
            {t(NOUN[noun].label)}
          </Link>
        )}
      </div>
    </div>
  )
}

/**
 * One file of one cost or one invoice, read as an invoice: the one `fileId` names, or with none named (a link or a
 * Back from before several files) the record's first XML or signed XML. Back and Open the Cost return to the record's own dialog.
 */
function Shown({ noun, id, title, files, fileId }: { noun: keyof typeof NOUN; id: string; title: string; files: InvoiceFile[]; fileId?: string }) {
  const t = useTranslations()
  const file = fileId !== undefined ? files.find((f) => fileIdOf(f.path) === fileId) : files.find((f) => f.kind !== "pdf")
  if (fileId !== undefined && !file) {
    return (
      <Notice noun={noun} title={title} openId={id}>
        {t("files.viewer.fileGone", { noun })}
      </Notice>
    )
  }
  if (!file) return <Notice noun={noun} title={title}>{t("files.viewer.noFile", { title })}</Notice>
  return <InvoiceFileView file={file} title={title} back={{ href: `${NOUN[noun].list}?open=${encodeURIComponent(id)}`, label: t(NOUN[noun].label) }} />
}

export function CostInvoiceFile({ id, fileId }: { id: string; fileId?: string }) {
  const t = useTranslations()
  const { user } = useAuth()
  const { data, isPending, isError } = useCompanyExpenses(user?.id)
  if (isPending) return <PageLoader />
  if (isError) return <Notice noun="cost" title={t("files.viewer.cost")}>{t("files.viewer.costLoadFailed")}</Notice>
  const cost = data?.find((c) => c.id === id)
  if (!cost) return <Notice noun="cost" title={t("files.viewer.cost")}>{t("files.viewer.costMissing")}</Notice>
  return <Shown noun="cost" id={id} title={cost.description} files={cost.files} fileId={fileId} />
}

export function InvoiceInvoiceFile({ id, fileId }: { id: string; fileId?: string }) {
  const t = useTranslations()
  const { user } = useAuth()
  const { data, isPending, isError } = useInvoices(user?.id)
  if (isPending) return <PageLoader />
  if (isError) return <Notice noun="invoice" title={t("files.viewer.invoice")}>{t("files.viewer.invoiceLoadFailed")}</Notice>
  const invoice = data?.find((i) => i.id === id)
  if (!invoice) return <Notice noun="invoice" title={t("files.viewer.invoice")}>{t("files.viewer.invoiceMissing")}</Notice>
  return <Shown noun="invoice" id={id} title={t("invoices.sheet.titleOpened", { kind: "invoice", number: invoice.number })} files={invoice.files} fileId={fileId} />
}
