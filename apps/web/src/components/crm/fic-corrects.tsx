"use client"

import { formatDate } from "@alter-ego/kernel/dates"
import { Input } from "@alter-ego/ui/ui/input"
import { Label } from "@alter-ego/ui/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@alter-ego/ui/ui/select"
import { cn } from "@alter-ego/ui/utils"
import { AlertTriangle } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { useFicCorrected } from "@/hooks/use-fic-invoice"
import { eurCents, invoiceTotal } from "@/lib/invoices"
import { ficDay } from "@/types/fic"

import type { creditOffers } from "@/lib/fic/invoice"
import type { Invoice } from "@/types"

export type CreditOffers = ReturnType<typeof creditOffers>

/** "31 Dec 2026" of a "YYYY-MM-DD"; a date input also lets through a five-figure year, which is left as typed. */
export const isoWords = (date: string) => {
  const day = new Date(`${date}T00:00:00`)
  return Number.isNaN(day.getTime()) ? date : formatDate(day, "d MMM yyyy")
}

/** A typed date whose year can't be right. */
export const badYear = (date: string) => date !== "" && !ficDay.safeParse(date).success

/** Why there is nothing to credit: SDI never issued that invoice. */
export function NotIssued({ reason, number, created }: { reason: string; number: string; created?: boolean }) {
  const t = useTranslations()
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">{t("invoices.fic.notIssuedTitle", { reason, number })}</p>
      {/* Once the credit note is in Fatture in Cloud it can't be deleted here: the text says to send it after. */}
      <p>{t(created ? "invoices.fic.notIssuedSendText" : "invoices.fic.notIssuedText", { reason })}</p>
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
    /** Fatture in Cloud's once read, else the app's: the one in Fatture in Cloud may have been changed there. */
    number: read?.data?.number ?? picked?.number ?? "",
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
  /** The credit note's total with VAT, positive. */
  creditTotal: number
  /** The create was refused for the invoice picked: nothing to credit. */
  refused: boolean
}

export function CorrectsFields({ offers, corrects, period, creditDate, creditTotal, refused }: Props) {
  const t = useTranslations()
  const { id, setId, typed, setTyped, picked, read, readOf, known, date, number, notIssued } = corrects
  const byHand = !!read?.data && !known
  const { covering } = offers
  const hint =
    picked && covering.length === 1
      ? t(picked.id === covering[0].id ? "invoices.fic.correctsOnly" : "invoices.fic.correctsPicked", { period })
      : covering.length > 0
        ? t("invoices.fic.correctsSeveral", { count: covering.length, period })
        : t("invoices.fic.correctsNone", { period })
  const problem =
    byHand && badYear(typed)
      ? t("invoices.fic.yearCheck")
      : date && creditDate && date > creditDate
        ? t("invoices.fic.correctsAfter")
        : null
  const said = problem && <p id="fic-corrects-date-error" role="alert" className="text-sm text-destructive">{problem}</p>
  const option = (invoice: Invoice) => {
    const read = readOf(invoice)?.data
    const values = { number: read?.number ?? invoice.number, total: eurCents(invoiceTotal(invoice)) }
    const of = read?.date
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
            <Input
              id="fic-corrects-date"
              type="date"
              min="2000-01-01"
              max={creditDate}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-invalid={!!problem}
              aria-describedby={problem ? "fic-corrects-date-error" : undefined}
            />
            {said}
            <p className="text-[0.8rem] text-muted-foreground">{t("invoices.fic.correctsNoDate")}</p>
          </div>
        )}
      </div>
      {!byHand && said}
      {/* A warning only: a larger credit note can be right. Never issued already stops the create.
          Waits for the read, which gives the number and may say never issued. */}
      {picked && read?.data && !notIssued && !refused && creditTotal > invoiceTotal(picked) && (
        <p role="status" className="flex gap-2 rounded-md border border-info/50 bg-info-soft px-3 py-2 text-[0.8rem] text-info-soft-foreground">
          <AlertTriangle aria-hidden className="size-4 shrink-0" />
          {t("invoices.fic.correctsLarger", { credit: eurCents(creditTotal), number, total: eurCents(invoiceTotal(picked)) })}
        </p>
      )}
      {notIssued && picked && (
        <div role="alert" className="text-destructive">
          <NotIssued reason={notIssued} number={number} />
        </div>
      )}
    </div>
  )
}
