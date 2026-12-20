import { InvoiceReadError, readInvoiceFile, type FatturaPA, type FileRefusal } from "@/lib/fattura-pa"
import { INVOICE_FILE_NAME_MAX, invoiceFileProblem } from "@/lib/invoice-files"

import type { Translator } from "@/lib/translate"


const READ_ERRORS = {
  noXml: "files.viewer.readError.noXml",
  notXml: "files.viewer.readError.notXml",
  notInvoice: "files.viewer.readError.notInvoice",
  pdf: "files.viewer.readError.pdf",
  base64: "files.viewer.readError.base64",
  zip: "files.viewer.readError.zip",
  zipSize: "files.viewer.readError.zipSize",
  other: "files.viewer.readError.other",
} as const

const has = <T extends object>(table: T, key: string): key is Extract<keyof T, string> => Object.hasOwn(table, key)

/** Why a file cannot be read as an invoice, finishing the sentence that starts with its name, in the app's language. */
export function readErrorText(t: Translator, err: unknown): string {
  const code = err instanceof InvoiceReadError ? err.code : undefined
  if (code && has(READ_ERRORS, code)) return t(READ_ERRORS[code])
  return err instanceof InvoiceReadError ? err.message : t("files.viewer.readError.other")
}

/** Why a file the forms turn away fills nothing: the title and the line under it, with the numbers the file states. */
export function refusalText(t: Translator, refusal: FileRefusal, invoice: FatturaPA): { title: string; text: string } {
  switch (refusal.kind) {
    case "several":
      return { title: t("fill.refused.severalTitle", { count: refusal.count }), text: t("fill.refused.severalText") }
    case "credit":
      return { title: t("fill.refused.creditTitle"), text: t("fill.refused.creditText", { name: invoice.supplier.name, number: invoice.number }) }
    case "integration":
      return { title: t("fill.refused.integrationTitle"), text: t("fill.refused.integrationText") }
  }
}

const REFUSED = { type: "files.refused.type", name: "files.refused.name", size: "files.refused.size" } as const

/** Why a file is refused as an invoice file (its type, name or size), in the app's language. */
export const refusedFileText = (t: Translator, file: { name: string }, problem: keyof typeof REFUSED) => t(REFUSED[problem], { name: file.name, max: INVOICE_FILE_NAME_MAX })

/**
 * A file read for a form, or why it cannot be: the title and the line under it a band shows in red.
 * A file too big, too long a name or of another type is refused as the Invoice Files slot refuses it.
 */
export async function readFill(
  t: Translator,
  file: File,
): Promise<{ invoice: FatturaPA } | { refusal: { title: string; text: string } }> {
  const problem = invoiceFileProblem(file)
  if (problem) return { refusal: { title: refusedFileText(t, file, problem), text: "" } }
  try {
    return { invoice: await readInvoiceFile(file) }
  } catch (err) {
    return {
      refusal: {
        title: t("fill.readTitle", { name: file.name, reason: readErrorText(t, err).replace(/\.$/, "") }),
        text: t("fill.readHint", { pdf: err instanceof InvoiceReadError && err.code === "pdf" ? "yes" : "no" }),
      },
    }
  }
}
