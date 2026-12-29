"use client"

import { formatDate } from "@alter-ego/kernel/dates"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { cn } from "@alter-ego/ui/utils"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { useFicCorrected } from "@/hooks/use-fic-invoice"
import { eurCents, invoiceTotal } from "@/lib/invoices"

import type { creditOffers } from "@/lib/fic/invoice"
import type { Invoice } from "@/types"

export type CreditOffers = ReturnType<typeof creditOffers>

/** "31 Dec 2026" of a "YYYY-MM-DD". */
export const isoWords = (date: string) => formatDate(new Date(`${date}T00:00:00`), "d MMM yyyy")

/** Why there is nothing to credit: SDI never issued that invoice. */
export function NotIssued({ reason, number }: { reason: string; number: string }) {
  const t = useTranslations()
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">{t("invoices.fic.notIssuedTitle", { reason, number })}</p>
      <p>{t("invoices.fic.notIssuedText", { reason })}</p>
    </div>
  )
}

/**
 * The invoice a credit note corrects: the one picked, and what is read of it. Read for those sharing a month and
 * for the one picked, never for every invoice of the customer. A null `offers` (an invoice) reads nothing.
 */
export function useCorrects(offers: CreditOffers | null) {
  const [id, setId] = useState(offers?.chosen ?? "")
  const [typed, setTyped] = useState("")
  const picked: Invoice | null = offers?.offers.find((i) => i.id === id) ?? null
  const wanted = offers ? [...offers.covering, ...(picked && !offers.covering.includes(picked) ? [picked] : [])] : []
  const reads = useFicCorrected(wanted)
  const readOf = (invoice: Invoice) => reads[wanted.findIndex((i) => i.id === invoice.id)]
  const read = picked ? readOf(picked) : undefined
  const known = read?.data?.date ?? null
  return {
    id,
    setId,
    typed,
    setTyped,
    picked,
    read,
    readOf,
    known,
    /** Fatture in Cloud's or the kept file's, else the one typed. */
    date: known ?? (read?.data ? typed || null : null),
    notIssued: read?.data?.notIssued ?? null,
  }
}

type Props = {
  offers: CreditOffers
  corrects: ReturnType<typeof useCorrects>
  /** The credit note's period, in words. */
  period: string
  /** The credit note's date, "YYYY-MM-DD": the invoice can't be dated after it. */
  creditDate: string
}

export function CorrectsFields({ offers, corrects, period, creditDate }: Props) {
  const t = useTranslations()
  const { id, setId, typed, setTyped, picked, read, readOf, known, date, notIssued } = corrects
  const byHand = !!read?.data && !known
  const { covering } = offers
  const hint =
    covering.length === 1 && picked?.id === covering[0].id
      ? t("invoices.fic.correctsOnly", { period })
      : picked && covering.length === 1
        ? t("invoices.fic.correctsPicked")
        : covering.length > 1
          ? t("invoices.fic.correctsSeveral", { count: covering.length, period })
          : t("invoices.fic.correctsNone", { period })
  const option = (invoice: Invoice) => {
    const values = { number: invoice.number, total: eurCents(invoiceTotal(invoice)) }
    const of = readOf(invoice)?.data?.date
    return of ? t("invoices.fic.correctsOptionDated", { ...values, date: isoWords(of) }) : t("invoices.fic.correctsOption", values)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className={cn("grid gap-4", byHand && "sm:grid-cols-2")}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="fic-corrects">{t("invoices.fic.corrects")}</Label>
          <Select value={id} onValueChange={(next) => {
            setId(next)
            setTyped("")
          }}>
            <SelectTrigger id="fic-corrects"><SelectValue placeholder={t("invoices.fic.correctsPick")} /></SelectTrigger>
            <SelectContent>
              {offers.offers.map((i) => (
                <SelectItem key={i.id} value={i.id}>{option(i)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p role="status" className="text-[0.8rem] text-muted-foreground">{read?.isFetching ? t("invoices.fic.loading") : hint}</p>
        </div>
        {byHand && (
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="fic-corrects-date">{t("invoices.fic.correctsDate")}</Label>
            <Input id="fic-corrects-date" type="date" max={creditDate} value={typed} onChange={(e) => setTyped(e.target.value)} />
            <p className="text-[0.8rem] text-muted-foreground">
              {t(picked && !picked.fic && picked.files.length === 0 ? "invoices.fic.correctsByHand" : "invoices.fic.correctsNoDate")}
            </p>
          </div>
        )}
      </div>
      {date && creditDate && date > creditDate && <p role="alert" className="text-destructive">{t("invoices.fic.correctsAfter")}</p>}
      {notIssued && picked && (
        <div role="alert" className="text-destructive">
          <NotIssued reason={notIssued} number={picked.number} />
        </div>
      )}
    </div>
  )
}
