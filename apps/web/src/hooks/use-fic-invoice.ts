"use client"

import { useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback } from "react"

import { useAuth } from "@/hooks/use-auth"
import { downloadInvoiceFile } from "@/hooks/use-company-files"
import { readInvoiceBytes } from "@/lib/fattura-pa"
import { z } from "@/lib/zod"
import { ficCreateSchema, ficDay, ficDocumentSchema, ficOptionsSchema, ficRefreshSchema, ficSendSchema, type FicCreateBody, type FicDocument } from "@/types/fic"

import type { Invoice, InvoiceFic } from "@/types"

const failure = z.object({ error: z.string(), reason: z.string().optional(), scope: z.string().optional(), message: z.string().optional(), messages: z.array(z.string()).optional() })
export type FicFailure = z.infer<typeof failure>

/** A route's refusal, as it said it; `error` is "unreachable" when nothing readable came back. */
export class FicCallError extends Error {
  constructor(
    readonly body: FicFailure,
    /** Seconds, from `Retry-After`; 0 when it named none. */
    readonly retryAfter = 0,
  ) {
    super(`fic ${body.error}`)
  }
}

function useFicCall() {
  const { getIdToken } = useAuth()
  return useCallback(
    // `lost`: the error when the call left and nothing readable came back.
    async <S extends z.ZodType>(path: string, schema: S, body?: unknown, lost?: string): Promise<z.output<S>> => {
      const idToken = await getIdToken()
      try {
        const res = await fetch(path, {
          headers: { authorization: `Bearer ${idToken}` },
          ...(body !== undefined && { method: "POST", body: JSON.stringify(body) }),
        })
        const json: unknown = await res.json().catch(() => null)
        if (!res.ok) throw new FicCallError(failure.safeParse(json).data ?? { error: lost ?? "unreachable" }, Number(res.headers.get("retry-after")) || 0)
        return schema.parse(json)
      } catch (error) {
        if (!lost || error instanceof FicCallError) throw error
        throw new FicCallError({ error: lost })
      }
    },
    [getIdToken],
  )
}

const saidOf = (error: unknown) => (error instanceof FicCallError ? error.body.error : null)

/**
 * A page that didn't know an invoice went catches up with the document's answer. One that did keeps what it
 * has: the refresh runs beside that read and may hold a newer SDI status.
 */
function useCatchUp() {
  const queryClient = useQueryClient()
  return useCallback(
    (id: string, fic: InvoiceFic) =>
      queryClient.setQueriesData<Invoice[]>({ queryKey: ["invoices"] }, (list) => list?.map((i) => (i.id === id && !i.fic?.sentAt ? { ...i, fic } : i))),
    [queryClient],
  )
}

/** Writes what a route said it wrote onto the invoices already on screen. */
function usePatchInvoice() {
  const queryClient = useQueryClient()
  return useCallback(
    (id: string, patch: { fic: InvoiceFic | null; number?: string }) =>
      queryClient.setQueriesData<Invoice[]>({ queryKey: ["invoices"] }, (list) => list?.map((i) => (i.id === id ? { ...i, ...patch } : i))),
    [queryClient],
  )
}

// Every ask is a call against Fatture in Cloud's quota: one try, none on focus or reconnect (which would also
// reset a review being filled in).
const ONCE = { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: 0 } as const

export function useFicOptions(invoiceId: string) {
  const call = useFicCall()
  return useQuery({ queryKey: ["fic-options", invoiceId], queryFn: () => call(`/api/fic/options?invoice=${encodeURIComponent(invoiceId)}`, ficOptionsSchema), ...ONCE })
}

/** The linked document; one deleted in Fatture in Cloud clears the link here too. */
export function useFicDocument(invoiceId: string, enabled: boolean) {
  const call = useFicCall()
  const patch = usePatchInvoice()
  const catchUp = useCatchUp()
  return useQuery({
    queryKey: ["fic-document", invoiceId],
    queryFn: async (): Promise<FicDocument> => {
      const document = await call(`/api/fic/invoices/${invoiceId}`, ficDocumentSchema)
      if (document.state === "gone") patch(invoiceId, { fic: null })
      if (document.state !== "gone" && document.fic) catchUp(invoiceId, document.fic)
      return document
    },
    enabled,
    ...ONCE,
  })
}

/** The date on the XML kept with an invoice: of the file that is this invoice, never a credit note's or another number's. */
async function keptDate(invoice: Invoice): Promise<string | null> {
  for (const file of invoice.files) {
    try {
      const read = readInvoiceBytes(new Uint8Array(await (await downloadInvoiceFile(file)).arrayBuffer()), file.kind)
      const own = read.number.trim().toLowerCase() === invoice.number.trim().toLowerCase() && read.docType !== "TD04" && read.docType !== "TD08"
      const date = read.date.slice(0, 10)
      if (own && ficDay.safeParse(date).success) return date
    } catch {
      // A PDF, or a file that can't be read: no date from it.
    }
  }
  return null
}

/**
 * What a credit note needs of each invoice it may correct: its date, and why SDI never issued it. Fatture in
 * Cloud's document for a linked one, else the kept XML's date (read here: the parser needs the browser).
 */
export function useFicCorrected(invoices: Invoice[]) {
  const call = useFicCall()
  const patch = usePatchInvoice()
  const catchUp = useCatchUp()
  return useQueries({
    queries: invoices.map((invoice) => ({
      queryKey: ["fic-corrected", invoice.id],
      queryFn: async (): Promise<Pick<Extract<FicDocument, { state: "linked" }>, "number" | "date" | "notIssued">> => {
        let notIssued = null
        if (invoice.fic) {
          const document = await call(`/api/fic/invoices/${invoice.id}`, ficDocumentSchema)
          if (document.state !== "gone" && document.fic) catchUp(invoice.id, document.fic)
          if (document.state === "linked") {
            return { number: document.number, date: document.date, notIssued: document.notIssued }
          }
          // Another company's: nothing is read there, and the date is typed.
          if (document.state === "other_company") return { number: null, date: null, notIssued: document.notIssued }
          notIssued = document.notIssued
          patch(invoice.id, { fic: null })
        }
        return { number: null, date: await keptDate(invoice), notIssued }
      },
      ...ONCE,
    })),
  })
}

/** Until when Fatture in Cloud asked to be left alone. */
const heldUntil = new WeakMap<QueryClient, number>()

/**
 * What SDI says of the sent invoices, asked as Invoices or a sent one's sheet opens (the server skips those
 * read in the last 5 minutes) and written onto the invoices on screen. A sheet names its invoice, to be read first.
 */
export function useFicRefresh(enabled: boolean, invoiceId?: string) {
  const call = useFicCall()
  const patch = usePatchInvoice()
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: ["fic-refresh", invoiceId ?? null],
    queryFn: async () => {
      if (Date.now() < (heldUntil.get(queryClient) ?? 0)) throw new FicCallError({ error: "rate_limited" })
      try {
        const result = await call("/api/fic/refresh", ficRefreshSchema, { invoiceId })
        for (const { id, fic } of result.invoices) patch(id, { fic })
        return result
      } catch (error) {
        if (error instanceof FicCallError && error.retryAfter) heldUntil.set(queryClient, Date.now() + error.retryAfter * 1000)
        // The ones read before it failed are stored.
        void queryClient.invalidateQueries({ queryKey: ["invoices"] })
        throw error
      }
    },
    enabled,
    ...ONCE,
    // A sheet opening over the page asks again, whatever the app's freshness.
    staleTime: 0,
  })
}

export function useFicCreate(invoiceId: string) {
  const call = useFicCall()
  const patch = usePatchInvoice()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: FicCreateBody) => call(`/api/fic/invoices/${invoiceId}/create`, ficCreateSchema, body, "maybe_created"),
    // With no connection it fails at once: it must not go out later by itself.
    networkMode: "always",
    // The sheet says what went wrong itself.
    meta: { silent: true },
    // The link may be stored all the same.
    onError: (error) => {
      if (saidOf(error) === "maybe_created") void queryClient.invalidateQueries({ queryKey: ["invoices"] })
    },
    onSuccess: (result) => {
      if (result.state !== "created") return
      const { url, amountMismatch, corrects, number } = result
      queryClient.setQueryData(["fic-document", invoiceId], { state: "linked", url, amountMismatch, corrects, number, date: null, notIssued: null })
      patch(invoiceId, { fic: result.fic, number: result.number })
    },
  })
}

export function useFicSend(invoiceId: string) {
  const call = useFicCall()
  const patch = usePatchInvoice()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => call(`/api/fic/invoices/${invoiceId}/send`, ficSendSchema, {}, "maybe_sent"),
    networkMode: "always",
    meta: { silent: true },
    // One that did go is noticed by reading the document again.
    onError: (error) => {
      if (saidOf(error) === "maybe_sent") void queryClient.invalidateQueries({ queryKey: ["fic-document", invoiceId] })
    },
    onSuccess: (result) => {
      // One SDI has but the app couldn't record reads as sent here too: it must not be offered again.
      if (result.state === "sent" || result.state === "already_sent") patch(invoiceId, { fic: result.fic })
      if (result.state === "gone") patch(invoiceId, { fic: null })
      if (result.state === "amount_mismatch" || result.state === "other_company" || result.state === "no_reference") void queryClient.invalidateQueries({ queryKey: ["fic-document", invoiceId] })
    },
  })
}
