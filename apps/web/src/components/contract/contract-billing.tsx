"use client"

import { decimal, eurCents } from "@alter-ego/kernel/currency"
import { formatYearMonth } from "@alter-ego/kernel/dates"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { Button } from "@alter-ego/ui/ui/button"
import { ChevronRight } from "lucide-react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { Section } from "@/components/contract/section"
import { InvoiceSheet, type InvoiceSheetState } from "@/components/crm/invoice-sheet"
import { MarkPaid, StatusBadge } from "@/components/crm/invoice-table"
import { ProvisionalNote } from "@/components/provisional-note"
import { countIn, inContractUnit } from "@/lib/engagements"
import { invoicePeriodLabel, invoiceStatus } from "@/lib/invoices"

import type { ContractFigures } from "@/lib/contract-page"
import type { Engagement, Invoice } from "@/types"

const ROW = "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm"
const HEADING = "text-sm font-semibold tabular-nums"

/** The months to invoice, each with Create Invoice, and the invoices with a share on this contract. */
export function ContractBillingSection({ userId, engagement, engagements, figures, invoices }: {
  userId: string | undefined
  engagement: Engagement
  engagements: Engagement[]
  figures: ContractFigures
  /** Every invoice: Mark Paid offers the customer's open credit notes. */
  invoices: Invoice[]
}) {
  const t = useTranslations()
  const [sheet, setSheet] = useState<InvoiceSheetState | null>(null)
  const { due, bills, current, currentMonth, unit, provisional } = figures
  const month = (ym: string) => formatYearMonth(ym, "MMM yyyy")
  const worked = current.worked > 0

  return (
    <Section
      id="billing"
      title={t("clientPage.sec.billing")}
      description={t("contractPage.billing.desc")}
      actions={
        <Button asChild variant="ghost" className="-mr-3 pointer-coarse:min-h-11">
          <Link href={`/invoices?customer=${engagement.clientId}#invoices`}>
            {t("clientPage.allInvoices")} <ChevronRight aria-hidden />
          </Link>
        </Button>
      }
    >
      {due.length === 0 && bills.length === 0 && !worked ? (
        <EmptyPrompt variant="inline" title={t(figures.used > 0 ? "contractPage.billing.noInvoice" : "contractPage.billing.empty")} />
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex min-w-0 flex-col">
            <h3 className={HEADING}>
              {due.length ? t("contractPage.billing.toInvoice", { amount: eurCents(figures.toInvoice) }) : t("contractPage.billing.nothingEnded")}
            </h3>
            <ProvisionalNote provisional={provisional} />
            <ul className="divide-y divide-hairline">
              {due.map((d) => (
                <li key={d.yearMonth} className={ROW}>
                  <span className="flex flex-col">
                    <span className="font-medium">{month(d.yearMonth)}</span>
                    {d.days !== null && (
                      <span className="text-meta text-muted-foreground">
                        {t("contractPage.billing.ofDays", { n: decimal(inContractUnit(d.days, unit)), total: countIn(d.logged, unit) })}
                      </span>
                    )}
                    {d.clientAmount > d.amount && (
                      <span className="text-meta text-muted-foreground">{t("contractPage.billing.ofClient", { amount: eurCents(d.clientAmount) })}</span>
                    )}
                  </span>
                  <span className="ml-auto tabular-nums">{eurCents(d.amount)}</span>
                  <Button
                    variant="outline"
                    size="lg"
                    aria-label={t("contractPage.billing.createFor", { month: formatYearMonth(d.yearMonth, "MMMM yyyy") })}
                    onClick={() => setSheet({ kind: "record", clientId: engagement.clientId, from: d.yearMonth, to: d.yearMonth })}
                  >
                    {t("invoices.create")}
                  </Button>
                </li>
              ))}
              {worked && (
                <li className={ROW}>
                  <span className="flex flex-col">
                    <span className="font-medium">{month(currentMonth)}</span>
                    <span className="text-meta text-muted-foreground">{t("contractPage.billing.inProgress")}</span>
                  </span>
                  <span className="tabular-nums">{eurCents(current.worked)}</span>
                </li>
              )}
            </ul>
          </div>
          <div className="flex min-w-0 flex-col">
            <h3 className={HEADING}>{t("contractPage.billing.invoiced", { amount: eurCents(figures.invoiced) })}</h3>
            <ul className="divide-y divide-hairline">
              {bills.map(({ invoice, part }) => (
                <li key={invoice.id} className={ROW}>
                  <span className="flex min-w-0 flex-col items-start">
                    <span className="font-medium">{invoicePeriodLabel(invoice)}</span>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="font-mono text-meta underline underline-offset-4 pointer-coarse:min-h-11"
                      onClick={() => setSheet({ kind: "edit", invoiceId: invoice.id })}
                    >
                      {invoice.number}
                    </button>
                  </span>
                  <span className="ml-auto flex flex-col items-end">
                    <span className="tabular-nums">{eurCents(part)}</span>
                    {part !== invoice.amount && <span className="text-meta text-muted-foreground">{t("contractPage.billing.ofInvoice", { amount: eurCents(invoice.amount) })}</span>}
                  </span>
                  <StatusBadge status={invoiceStatus(invoice)} />
                  {!invoice.paidDate && (
                    <MarkPaid userId={userId} invoice={invoice} invoices={invoices} engagements={engagements}>
                      <Button type="button" variant="outline" size="lg">
                        {invoice.amount < 0 ? t("invoices.settle") : t("invoices.markPaid")}
                      </Button>
                    </MarkPaid>
                  )}
                </li>
              ))}
            </ul>
            {bills.some((b) => b.part !== b.invoice.amount) && <p className="pt-2 text-meta text-muted-foreground">{t("contractPage.billing.shared")}</p>}
          </div>
        </div>
      )}
      <InvoiceSheet userId={userId} state={sheet} onStateChange={setSheet} />
    </Section>
  )
}
