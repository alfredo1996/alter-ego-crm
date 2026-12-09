import { createTranslator } from "next-intl"
import { describe, expect, it } from "vitest"

import { catalogs } from ".."
import it_ from "../it.json"
import { flatten } from "./catalogs.test"

type Lang = "en" | "it"
const say = (lang: Lang, key: string, values: Record<string, string | number>) =>
  (createTranslator({ locale: lang, messages: catalogs[lang] }) as unknown as (k: string, v: object) => string)(key, values)

// A count before a noun or a participle: at 1 the word agrees, at 2 it agrees in the plural.
const cases: { key: string; v1: Record<string, string | number>; v2: Record<string, string | number>; it1: string; it2: string; en1?: string; en2?: string }[] = [
  { key: "monthEnd.tallyDone", v1: { n: 1 }, v2: { n: 2 }, it1: "1 fatto", it2: "2 fatti" },
  { key: "monthEnd.tallyNa", v1: { n: 1 }, v2: { n: 2 }, it1: "1 non necessario", it2: "2 non necessari" },
  { key: "monthEnd.checkedN", v1: { n: 1 }, v2: { n: 2 }, it1: "1 controllato", it2: "2 controllati" },
  { key: "monthEnd.stepsDone", v1: { done: 1, total: 1 }, v2: { done: 1, total: 2 }, it1: "1 di 1 passo richiesto fatto", it2: "1 di 2 passi richiesti fatti", en1: "1 of 1 required step done", en2: "1 of 2 required steps done" },
  { key: "monthEnd.hoursUsedOn", v1: { count: 1, name: "Anna" }, v2: { count: 2, name: "Anna" }, it1: "Ore usate su 1 contratto, Anna", it2: "Ore usate su 2 contratti, Anna", en1: "Hours used on 1 contract, Anna", en2: "Hours used on 2 contracts, Anna" },
  { key: "monthEnd.reminder.suppliers", v1: { count: 1 }, v2: { count: 2 }, it1: "1 fattura fornitore ancora dovuta", it2: "2 fatture fornitore ancora dovute" },
  { key: "monthEnd.reminder.recurring", v1: { count: 1 }, v2: { count: 2 }, it1: "1 costo ricorrente non pagato", it2: "2 costi ricorrenti non pagati" },
  { key: "cashBook.undo.progress", v1: { done: 0, total: 1 }, v2: { done: 1, total: 2 }, it1: "0 di 1 fatto…", it2: "1 di 2 fatti…" },
  { key: "cashBook.undo.andMore", v1: { n: 1 }, v2: { n: 2 }, it1: " e un'altra", it2: " e altre 2" },
  { key: "cashBook.byMonth.dayOf", v1: { day: 1, days: 31 }, v2: { day: 2, days: 31 }, it1: "1 giorno su 31", it2: "2 giorni su 31" },
  { key: "cashBook.movements.showing", v1: { shown: 1, total: 1 }, v2: { shown: 2, total: 2 }, it1: "Mostro 1 riga su 1.", it2: "Mostro 2 righe su 2.", en1: "Showing 1 of 1 row.", en2: "Showing 2 of 2 rows." },
  { key: "cashBook.import.failed.title", v1: { done: 1, total: 1 }, v2: { done: 2, total: 2 }, it1: "L'importazione si è fermata dopo 1 scrittura su 1.", it2: "L'importazione si è fermata dopo 2 scritture su 2.", en1: "The import stopped after 1 of 1 write.", en2: "The import stopped after 2 of 2 writes." },
  { key: "cashBook.import.done.title", v1: { n: 1 }, v2: { n: 2 }, it1: "Importato: 1 modifica scritta.", it2: "Importato: 2 modifiche scritte.", en1: "Imported: 1 change written.", en2: "Imported: 2 changes written." },
  { key: "cashBook.import.status.ready", v1: { n: 1 }, v2: { n: 2 }, it1: "Pronto: 1 modifica, e ogni conto coincide con il foglio Saldo.", it2: "Pronto: 2 modifiche, e ogni conto coincide con il foglio Saldo.", en1: "Ready: 1 change, and every account matches the Saldo sheet.", en2: "Ready: 2 changes, and every account matches the Saldo sheet." },
  { key: "cashBook.import.file.rows", v1: { rows: 1, inAmount: "€1", outAmount: "€2" }, v2: { rows: 2, inAmount: "€1", outAmount: "€2" }, it1: "1 riga · entrate €1 · uscite €2", it2: "2 righe · entrate €1 · uscite €2", en1: "1 row · in €1 · out €2", en2: "2 rows · in €1 · out €2" },
  { key: "cashBook.import.file.dates", v1: { n: 1 }, v2: { n: 2 }, it1: "Date: 1 riga non ha il giorno nella cartella di lavoro. Prende il 1° del suo mese, segnato con ~, e Da sollecitare la elenca da correggere più tardi.", it2: "Date: 2 righe non hanno il giorno nella cartella di lavoro. Prendono il 1° del loro mese, segnato con ~, e Da sollecitare le elenca da correggere più tardi.", en1: "Dates: 1 row has no day in the workbook. It gets the 1st of its month, marked ~, and To Chase lists it to fix later.", en2: "Dates: 2 rows have no day in the workbook. They get the 1st of their month, marked ~, and To Chase lists them to fix later." },
  { key: "cashBook.import.review.intro", v1: { done: 0, total: 1 }, v2: { done: 1, total: 2 }, it1: "La cartella di lavoro da sola non sa dire cosa sono. Scegli per ognuna, oppure accetta i suggerimenti e cambia quelli sbagliati. 0 di 1 fatta.", it2: "La cartella di lavoro da sola non sa dire cosa sono. Scegli per ognuna, oppure accetta i suggerimenti e cambia quelli sbagliati. 1 di 2 fatte.", en1: "The workbook alone can't say what these are. Pick each one, or accept the suggestions and change the ones that are wrong. 0 of 1 done.", en2: "The workbook alone can't say what these are. Pick each one, or accept the suggestions and change the ones that are wrong. 1 of 2 done." },
  { key: "cashBook.import.plan.report.saved", v1: { n: 1 }, v2: { n: 2 }, it1: "Salvato prima dell'importazione: 1 modifica da scrivere.", it2: "Salvato prima dell'importazione: 2 modifiche da scrivere.", en1: "Saved before the import: 1 change to write.", en2: "Saved before the import: 2 changes to write." },
  { key: "cashBook.import.plan.report.written", v1: { done: 1, total: 1, day: "1 gen" }, v2: { done: 1, total: 2, day: "1 gen" }, it1: "Scritto: 1 su 1 modifica, il 1 gen", it2: "Scritto: 1 su 2 modifiche, il 1 gen", en1: "Written: 1 of 1 change, on 1 gen", en2: "Written: 1 of 2 changes, on 1 gen" },
  { key: "costs.under", v1: { n: 1 }, v2: { n: 2 }, it1: "Usa meno di 1 carattere.", it2: "Usa meno di 2 caratteri.", en1: "Keep it under 1 character.", en2: "Keep it under 2 characters." },
  { key: "costs.recurring.everyN", v1: { months: 1 }, v2: { months: 2 }, it1: "Ogni mese", it2: "Ogni 2 mesi", en1: "Every month", en2: "Every 2 months" },
  { key: "invoices.chart.empty", v1: { count: 1 }, v2: { count: 2 }, it1: "Nessuna fattura nell'ultimo mese.", it2: "Nessuna fattura negli ultimi 2 mesi.", en1: "No invoices in the last month.", en2: "No invoices in the last 2 months." },
]

describe.each(cases)("$key", ({ key, v1, v2, it1, it2, en1, en2 }) => {
  it("agrees in number under Italiano, at 1 and at 2", () => {
    expect([say("it", key, v1), say("it", key, v2)]).toEqual([it1, it2])
  })
  it("reads right under English too", () => {
    if (en1 && en2) expect([say("en", key, v1), say("en", key, v2)]).toEqual([en1, en2])
  })
})

it("says a recurring cost's state with the cost's gender", () => {
  expect(say("it", "costs.recurring.notRecorded", {})).toBe("non ancora registrato")
  expect(say("it", "costs.recurring.dueWhen", { late: "no", day: "15 dic" })).toBe("Scade il 15 dic · non ancora registrato")
  expect(say("it", "costs.recurring.ended", {})).toBe("Terminato")
  expect(say("it", "costs.recurring.paidFor", { month: "dic" })).toBe("Pagato per dic")
})

describe("the Italian catalog", () => {
  // A count placeholder written straight before a word needs an ICU plural, so the word agrees at 1. Invariable words are listed.
  const INVARIABLE = new Set(["di", "su", "da", "in", "e", "h", "file"])
  // Messages where the placeholder is not a bare count: the kit's singular and plural keys, `n` as an invoice number, `rows` already worded.
  const NOT_A_COUNT = /^(kit\.older|cashBook\.import\.plan\.(line|why)\.|cashBook\.export\.workbookSummary$)/
  const bare = (msg: string) => {
    let out = ""
    let depth = 0 // inside a plural or select block: its branches are checked by their own render above
    for (let i = 0; i < msg.length; i++) {
      if (!depth && /^\{\w+, (?:plural|select),/.test(msg.slice(i))) depth = 1
      else if (depth && msg[i] === "{") depth++
      else if (depth && msg[i] === "}") depth--
      else if (!depth) out += msg[i]
    }
    return out
  }

  it("has no bare count before a word that must agree with it", () => {
    const flat = (o: object, p = ""): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[p + k, v] as [string, string]] : flat(v, `${p}${k}.`)))
    const bad = flat(it_).filter(([k, v]) => !NOT_A_COUNT.test(k) && [...bare(v).matchAll(/\{(?:n|count|shown|rows|done|months)\}\s+([a-zà-ù]+)/g)].some((m) => !INVARIABLE.has(m[1])))
    expect(bad.map(([k]) => k)).toEqual([])
    expect(flatten(it_).length).toBeGreaterThan(0)
  })
})
