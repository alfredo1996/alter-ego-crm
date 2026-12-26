"use client"

import { isoDate } from "@alter-ego/kernel/dates"
import { ContentCard } from "@alter-ego/ui/page/content-card"
import { EmptyPrompt } from "@alter-ego/ui/page/empty-prompt"
import { StatusPill, TagChip } from "@alter-ego/ui/page/status-pill"
import { Button } from "@alter-ego/ui/ui/button"
import { cn } from "@alter-ego/ui/utils"
import { AlertTriangle } from "lucide-react"
import { useTranslations } from "next-intl"

import { IN_TONE, OUT_TONE } from "@/components/cash-book/movements-tab"
import { ClientLink } from "@/components/entity-link"
import { clientsOweBy, dayLabel, deposits, ownerLoanBalance, round2, supplierDocuments } from "@/lib/cash-book"
import { eurCents } from "@/lib/invoices"

import type { SupplierDocument } from "@/lib/cash-book"
import type { Client, CompanyExpense, CompanyLoan, CompanyMovement, Engagement, Invoice } from "@/types"
import type { ReactNode } from "react"

const sum = (values: number[]) => round2(values.reduce((s, v) => s + v, 0))

/**
 * Who owes what to whom: clients to the company, the company to its suppliers
 * and to the owner, and the deposits it holds or paid. Company-wide, whatever
 * the account chip.
 */
export function OwedHeldTab({
  invoices,
  engagements,
  clients,
  expenses,
  loans,
  movements,
  onPay,
}: {
  invoices: Invoice[]
  engagements: Pick<Engagement, "id" | "clientId">[]
  clients: Pick<Client, "id" | "name">[]
  expenses: CompanyExpense[]
  loans: CompanyLoan[]
  movements: CompanyMovement[]
  /** Pay on a supplier invoice: Add Movement, filled in. */
  onPay: (bill: SupplierDocument) => void
}) {
  const t = useTranslations()
  const owe = clientsOweBy(invoices, engagements)
  const bills = supplierDocuments(expenses, movements)
  const open = bills.docs.filter((b) => b.owed > 0)
  const held = deposits(movements)
  const toGiveBack = held.filter((d) => d.kind === "deposit_held")
  const toGetBack = held.filter((d) => d.kind === "deposit_paid")
  const owner = ownerLoanBalance(loans, expenses)
  const clientName = (id: string | null) => clients.find((c) => c.id === id)?.name ?? t("cashBook.owed.unknownCustomer")

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <p className="text-meta text-muted-foreground">
        {t("cashBook.owed.intro")}
      </p>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <Card flow="in" title={t("cashBook.owed.clients.title")} total={sum(owe.map((c) => c.amount))} help={t("cashBook.owed.clients.help")}>
          {owe.length === 0 ? (
            <EmptyPrompt variant="inline" title={t("cashBook.owed.clients.empty")} />
          ) : (
            <Lines>
              {owe.map((c) => (
                <Line key={c.clientId ?? "none"} flow="in" label={<ClientLink id={clients.find((x) => x.id === c.clientId)?.id}>{clientName(c.clientId)}</ClientLink>} value={c.amount} />
              ))}
            </Lines>
          )}
        </Card>

        <Card
          flow="out"
          title={t("cashBook.owed.suppliers.title")}
          total={bills.owed}
          help={t("cashBook.owed.suppliers.help")}
        >
          {open.length === 0 ? (
            <EmptyPrompt variant="inline" title={t("cashBook.owed.suppliers.empty")} />
          ) : (
            <Lines>
              {open.map((b) => (
                <li key={b.expense.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                      <TagChip>{b.expense.documentRef}</TagChip>
                      <span className="min-w-0 [overflow-wrap:anywhere]">{b.expense.description}</span>
                    </p>
                    <p className="text-meta text-muted-foreground tabular-nums">
                      {t("cashBook.owed.suppliers.line", { date: dayLabel(isoDate(b.expense.date)), total: eurCents(b.total), paid: eurCents(b.paid) })}
                      {b.expense.project ? ` · ${b.expense.project}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <StatusPill tone="danger" className="tabular-nums">
                      {t("cashBook.owed.suppliers.owed", { amount: eurCents(b.owed) })}
                    </StatusPill>
                    <Button size="sm" variant="outline" onClick={() => onPay(b)} aria-label={t("cashBook.owed.suppliers.payNamed", { ref: b.expense.documentRef ?? "" })}>
                      {t("cashBook.owed.suppliers.pay")}
                    </Button>
                  </div>
                </li>
              ))}
            </Lines>
          )}
          {bills.dangling.length > 0 && (
            <Warning>
              {t("cashBook.owed.suppliers.dangling", { n: bills.dangling.length, amount: eurCents(sum(bills.dangling.map((m) => m.amount))) })}
            </Warning>
          )}
        </Card>

        <Card flow="out" title={t("cashBook.owed.deposits.title")} total={sum(toGiveBack.map((d) => d.amount))} help={t("cashBook.owed.deposits.help")}>
          {toGiveBack.length === 0 ? (
            <EmptyPrompt variant="inline" title={t("cashBook.owed.deposits.empty")} />
          ) : (
            <Lines>
              {toGiveBack.map((d) => (
                <Line key={d.counterparty} flow="out" label={d.counterparty} value={d.amount} />
              ))}
            </Lines>
          )}
          {toGetBack.length > 0 && (
            <>
              <h3 className="border-t border-hairline pt-3 text-meta font-medium text-subtle-foreground">{t("cashBook.owed.deposits.paid")}</h3>
              <Lines>
                {toGetBack.map((d) => (
                  <Line key={`paid-${d.counterparty}`} flow="in" label={d.counterparty} value={d.amount} />
                ))}
              </Lines>
            </>
          )}
        </Card>

        <Card
          flow="out"
          title={t("cashBook.owed.owner.title")}
          total={Math.max(0, owner.total)}
          help={t("cashBook.owed.owner.help")}
        >
          <Lines>
            <Line label={t("cashBook.owed.owner.lent")} value={owner.lent} />
            <Line label={t("cashBook.owed.owner.card")} value={owner.card} />
            <Line label={t("cashBook.owed.owner.repaid")} value={-owner.repaid || 0} />
          </Lines>
          {owner.total < 0 && (
            <Warning>
              {t("cashBook.owed.owner.over", { amount: eurCents(-owner.total) })}
            </Warning>
          )}
        </Card>
      </div>
    </div>
  )
}

/** Owed to the company is money in (green), owed by it is money out (red). */
type Flow = "in" | "out"
const FLOW = { in: IN_TONE, out: OUT_TONE } as const

/** One of the four: its name, its total, one line of what it counts. Named by its title. */
function Card({ title, total, help, flow, children }: { title: string; total: number; help: string; flow: Flow; children: ReactNode }) {
  return (
    <ContentCard as="section" aria-label={title} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
          <span className={cn("text-lg font-semibold tracking-[-0.01em] whitespace-nowrap tabular-nums", total > 0 && FLOW[flow])}>{eurCents(total)}</span>
        </div>
        <p className="text-meta text-muted-foreground">{help}</p>
      </div>
      {children}
    </ContentCard>
  )
}

function Lines({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-hairline border-t border-hairline text-sm">{children}</ul>
}

function Line({ label, value, flow }: { label: ReactNode; value: number; flow?: Flow }) {
  return (
    <li className="flex justify-between gap-3 py-2.5">
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <span className={cn("shrink-0 tabular-nums", flow && value > 0 && FLOW[flow])}>{eurCents(value)}</span>
    </li>
  )
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-1.5 text-meta text-info-soft-foreground">
      <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}
