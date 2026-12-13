import { setAppLanguage } from "@alter-ego/kernel/locale"
import { createTranslator } from "next-intl"
import { describe, expect, it } from "vitest"

import { crmMessages } from "@/lib/crm-messages"
import { catalogs } from "@/messages"
import { clientSchemas, collaboratorSchemas, crmEnglish, engagementSchemas, journalEntrySchemas, opportunitySchemas, solutionSchemas, taskSchemas } from "@/types/schemas"

const words = (language: "en" | "it") =>
  crmMessages(createTranslator({ locale: language, messages: catalogs[language] }) as unknown as Parameters<typeof crmMessages>[0])
const first = (result: { success: boolean; error?: { issues: { message: string }[] } }) => result.error?.issues[0].message

describe("the Consulting schema messages", () => {
  it("are, under English, the words the adapters and the MCP tools already get", () => {
    const en = words("en")
    for (const key of Object.keys(crmEnglish) as (keyof typeof crmEnglish)[]) {
      const a = crmEnglish[key]
      const b = en[key]
      // A parameterised message is compared at a count and at a name; a character limit at 7 and at 1, where its noun is singular.
      const second = key === "atMostChars" ? 1 : "X"
      expect(typeof a === "function" ? [(a as (x: never) => string)(7 as never), (a as (x: never) => string)(second as never)] : a).toEqual(
        typeof b === "function" ? [(b as (x: never) => string)(7 as never), (b as (x: never) => string)(second as never)] : b,
      )
    }
  })

  it("read Italian from a schema built with the Italian words, one form per product", () => {
    const it_ = words("it")
    expect(first(clientSchemas(it_).create.safeParse({ name: "" }))).toBe("Il nome del cliente è obbligatorio")
    expect(first(clientSchemas(it_).create.safeParse({ name: "Acme", email: "x" }))).toBe("Email non valida")
    expect(first(opportunitySchemas(it_).create.safeParse({ clientId: "" }))).toBe("Scegli un cliente")
    expect(first(taskSchemas(it_).create.safeParse({ clientId: "c", title: "" }))).toBe("Il titolo è obbligatorio")
    expect(first(engagementSchemas(it_).create.safeParse({ clientId: "c", dailyRate: 0 }))).toBe("La tariffa deve essere maggiore di zero")
    expect(first(engagementSchemas(it_).amendment.safeParse({ from: "2026-09", dailyRate: null, addedDays: null, lastDay: null, lastDayBefore: null, note: null }))).toBe(
      "Un addendum cambia la tariffa giornaliera, i giorni o la fine",
    )
    expect(first(collaboratorSchemas(it_).create.safeParse({ name: "", type: "freelancer" }))).toBe("Il nome è obbligatorio")
    expect(first(solutionSchemas(it_).step.safeParse({ title: "" }))).toBe("Dai un nome al passo")
    const entry = { solutionId: "s1", clientId: "c1", date: "2026-09-01", text: "Did it" }
    expect(first(journalEntrySchemas(it_).create.safeParse({ ...entry, text: "" }))).toBe("Scrivi cosa è successo")
    expect(first(journalEntrySchemas(it_).create.safeParse({ ...entry, date: "1 settembre" }))).toBe("Data non valida: usa AAAA-MM-GG")
    expect(first(journalEntrySchemas(it_).create.safeParse({ ...entry, kind: "decision", decisions: ["a"] }))).toBe("Una decisione è una sola riga")
    expect(first(journalEntrySchemas(it_).create.safeParse({ ...entry, links: Array(11).fill("x") }))).toBe("Al massimo 10 link")
  })

  it("agree in number under Italiano at one and at many", () => {
    const it_ = words("it")
    expect([it_.atMostChars(1), it_.atMostChars(5000)]).toEqual(["Al massimo 1 carattere", "Al massimo 5000 caratteri"])
    expect([it_.atMostSteps(1), it_.atMostSteps(20)]).toEqual(["Al massimo 1 passo", "Al massimo 20 passi"])
    expect([it_.atMostDecisions(1), it_.atMostDecisions(10)]).toEqual(["Al massimo 1 decisione", "Al massimo 10 decisioni"])
  })

  it("stay English from the plain constants, whatever the app language", () => {
    setAppLanguage("it")
    try {
      expect(first(clientSchemas().create.safeParse({ name: "" }))).toBe("Client name is required")
    } finally {
      setAppLanguage("en")
    }
  })
})
