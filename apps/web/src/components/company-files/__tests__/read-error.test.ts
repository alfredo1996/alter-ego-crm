import { describe, expect, it } from "vitest"

import { InvoiceReadError } from "@/lib/fattura-pa"

import { readErrorText, refusalText } from "../read-error"

import type { FatturaPA } from "@/lib/fattura-pa"
import type { Translator } from "@/lib/translate"

// A translator that names the key and its values: the words are in messages/en.json and it.json.
const t = ((key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key)) as unknown as Translator

describe("readErrorText", () => {
  it.each(["noXml", "notXml", "notInvoice", "pdf", "base64", "zip", "zipSize", "other"] as const)("words %s through the app's messages, so the Italian page reads it in Italian", (code) => {
    expect(readErrorText(t, new InvoiceReadError("English only.", code))).toBe(`files.viewer.readError.${code}`)
  })
})

describe("refusalText", () => {
  const invoice = { number: "NC-7", supplier: { name: "Studio Esempio S.r.l." } } as FatturaPA
  it.each([
    [{ kind: "several", count: 3 } as const, 'fill.refused.severalTitle {"count":3}', "fill.refused.severalText"],
    [{ kind: "credit" } as const, "fill.refused.creditTitle", 'fill.refused.creditText {"name":"Studio Esempio S.r.l.","number":"NC-7"}'],
    [{ kind: "integration" } as const, "fill.refused.integrationTitle", "fill.refused.integrationText"],
  ])("words %j", (refusal, title, text) => expect(refusalText(t, refusal, invoice)).toEqual({ title, text }))
})
