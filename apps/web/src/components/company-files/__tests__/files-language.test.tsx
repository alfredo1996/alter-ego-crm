/**
 * The invoice file slot and the viewer in both languages: the words, the dates and the refusals.
 * The behaviour is invoice-file-slot.test.tsx's and invoice-file-view.test.tsx's.
 */
import { readFileSync } from "node:fs"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { InvoiceFileView } from "@/components/company-files/invoice-file-view"
import { LocaleProvider } from "@/components/locale-provider"
import { NO_FILE_CHANGE } from "@/hooks/use-company-files"
import { useSettingsStore } from "@/stores/settings-store"

import { InvoiceFileSlot } from "../invoice-file-slot"

import type { InvoiceFile } from "@/types"

const stored = vi.hoisted(() => ({ blob: new Blob([]) as Blob }))
vi.mock("@/hooks/use-company-files", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  downloadInvoiceFile: async () => stored.blob,
  saveInvoiceFile: vi.fn(),
  saveBlob: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn() }), usePathname: () => "/costs" }))

afterEach(() => {
  cleanup()
  useSettingsStore.setState({ language: "en" })
})
const inLanguage = (language: "en" | "it", node: React.ReactNode) => {
  useSettingsStore.setState({ language })
  return <LocaleProvider>{node}</LocaleProvider>
}

const file = (name: string, kind: InvoiceFile["kind"]): InvoiceFile => ({ path: `users/u1/company-files/${name}`, name, kind, size: 14 * 1024, uploadedAt: new Date(2026, 8, 4) })

describe.each([
  {
    language: "it" as const, group: "File della fattura", drop: "Trascina qui il file della fattura, oppure", choose: "Scegli file", accepted: "XML, XML firmato (.p7m) o PDF · fino a 10 MB",
    meta: "XML FatturaPA firmato · 14 KB · aggiunto il 4 set", view: "Visualizza a.xml.p7m", more: "Altre azioni per a.xml.p7m", replace: "Sostituisci file…",
    refused: "notes.docx non può essere allegato: usa l'XML, il .p7m firmato o un PDF.", chooser: "Scegli il file della fattura",
  },
  {
    language: "en" as const, group: "Invoice Files", drop: "Drop the invoice file here, or", choose: "Choose File", accepted: "XML, signed XML (.p7m) or PDF · up to 10 MB",
    meta: "Signed FatturaPA XML · 14 KB · added 4 Sep", view: "View a.xml.p7m", more: "More actions for a.xml.p7m", replace: "Replace File…",
    refused: "notes.docx can't be attached: use the XML, the signed .p7m, or a PDF.", chooser: "Choose invoice file",
  },
])("the invoice file slot under $language", (w) => {
  const slot = (files: InvoiceFile[]) =>
    render(inLanguage(w.language, <InvoiceFileSlot stored={files} draft={NO_FILE_CHANGE} onDraftChange={() => {}} noun="invoice" viewHref="/invoices/i1/file" />))

  it("says what it takes, and refuses a wrong file in the language", () => {
    slot([])
    const group = screen.getByRole("group", { name: w.group })
    expect(group).toHaveTextContent(`${w.drop}${w.choose}${w.accepted}`)
    fireEvent.change(within(group).getByLabelText(w.chooser), { target: { files: [new File(["x"], "notes.docx")] } })
    expect(within(group).getByRole("alert")).toHaveTextContent(w.refused)
  })

  it("words a stored file's row, its View link and its menu", async () => {
    slot([file("a.xml.p7m", "p7m")])
    const group = screen.getByRole("group", { name: w.group })
    expect(group).toHaveTextContent(w.meta)
    expect(within(group).getByRole("link", { name: w.view })).toHaveAttribute("href", expect.stringContaining("/invoices/i1/file?file="))
    fireEvent.keyDown(within(group).getByRole("button", { name: w.more }), { key: "Enter" })
    expect(await screen.findByRole("menuitem", { name: w.replace })).toBeInTheDocument()
  })
})

describe.each([
  {
    language: "it" as const, h1: "Fattura 112/2026 · Studio Esempio S.r.l.", h2: "Fattura", date: "30 set 2026", vat: "P. IVA IT09999999990", lines: "Righe", discount: "Sconto 10%",
    summary: "Riepilogo IVA", back: "Indietro", download: "Scarica originale", print: "Stampa", footer: "Letto da standard-stream.xml.p7m (FatturaPA FPR12).",
  },
  {
    language: "en" as const, h1: "Invoice 112/2026 · Studio Esempio S.r.l.", h2: "Invoice", date: "30 Sep 2026", vat: "VAT IT09999999990", lines: "Lines", discount: "Discount 10%",
    summary: "VAT summary", back: "Back", download: "Download Original", print: "Print", footer: "Read from standard-stream.xml.p7m (FatturaPA FPR12).",
  },
])("the invoice viewer under $language", (w) => {
  const show = (name: string, kind: InvoiceFile["kind"], label: string) => {
    stored.blob = new Blob([readFileSync(`src/lib/__tests__/fixtures/fattura-pa/${name}`)])
    const f = file(name, kind)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(inLanguage(w.language, <QueryClientProvider client={client}><InvoiceFileView file={f} title="Studio costs" back={{ href: "/costs?open=c1", label }} /></QueryClientProvider>))
  }

  it("lays the document out in the language: names, labels, dates and the footer", async () => {
    show("standard-stream.xml.p7m", "p7m", "x")
    expect(await screen.findByRole("heading", { level: 1, name: w.h1 })).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 2, name: w.h2 })).toBeInTheDocument()
    expect(screen.getByText(w.date)).toBeInTheDocument()
    expect(screen.getByText(w.vat)).toBeInTheDocument()
    expect(within(screen.getByRole("table", { name: w.lines })).getByText(w.discount)).toBeInTheDocument()
    expect(screen.getByRole("table", { name: w.summary })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: w.back })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.download })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: w.print })).toBeInTheDocument()
    expect(screen.getByRole("contentinfo")).toHaveTextContent(w.footer)
  })
})

describe("the invoice viewer on a file that cannot be read", () => {
  it.each([
    ["it" as const, "Questo file non può essere letto come fattura", "è un PDF, non un XML FatturaPA.", "sul costo"],
    ["en" as const, "This file can't be read as an invoice", "is a PDF, not a FatturaPA XML.", "on the cost"],
  ])("words the reason and the way out under %s", async (language, heading, reason, on) => {
    stored.blob = new Blob(["%PDF"])
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(inLanguage(language, <QueryClientProvider client={client}><InvoiceFileView file={file("scan.pdf", "pdf")} title="Studio costs" back={{ href: "/costs?open=c1", label: "x" }} /></QueryClientProvider>))
    const alert = await screen.findByRole("alert")
    expect(within(alert).getByRole("heading", { name: heading })).toBeInTheDocument()
    expect(alert).toHaveTextContent(reason)
    expect(alert).toHaveTextContent(on)
  })
})
