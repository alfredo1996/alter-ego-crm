import { createTranslator } from "next-intl"
import { describe, expect, it } from "vitest"

import { catalogs, packageCatalogs } from ".."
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
  { key: "rent.page.house.leaseCount", v1: { leases: 1, rooms: "1 camera" }, v2: { leases: 2, rooms: "2 camere" }, it1: "1 contratto · 1 camera", it2: "2 contratti · 2 camere", en1: "1 lease · 1 camera", en2: "2 leases · 2 camere" },
  { key: "rent.page.house.roomsUnset", v1: { rooms: "2 camere", n: 1 }, v2: { rooms: "2 camere", n: 2 }, it1: "2 camere, 1 non indicata", it2: "2 camere, 2 non indicate", en1: "2 camere, 1 not set", en2: "2 camere, 2 not set" },
  { key: "rent.page.standing.endsIn", v1: { n: 1 }, v2: { n: 2 }, it1: "termina tra 1 mese", it2: "termina tra 2 mesi", en1: "ends in 1 month", en2: "ends in 2 months" },
  { key: "rent.page.standing.endedAgo", v1: { n: 1 }, v2: { n: 2 }, it1: "terminato 1 mese fa", it2: "terminato 2 mesi fa", en1: "ended 1 month ago", en2: "ended 2 months ago" },
  { key: "rent.property.leases", v1: { n: 1 }, v2: { n: 2 }, it1: "1 contratto", it2: "2 contratti", en1: "1 lease", en2: "2 leases" },
  { key: "rent.payment.partial", v1: { count: 1, leftCount: 1, saved: "affitto", left: "contributo spese", reason: "offline" }, v2: { count: 2, leftCount: 1, saved: "affitto e contributo spese", left: "compensazione", reason: "offline" }, it1: "Salvato: affitto. Non salvato: contributo spese. offline", it2: "Salvati: affitto e contributo spese. Non salvato: compensazione. offline", en1: "The affitto is saved, but not the contributo spese: offline", en2: "The affitto e contributo spese are saved, but not the compensazione: offline" },
  { key: "rent.payment.partial", v1: { count: 1, leftCount: 1, saved: "affitto", left: "contributo spese", reason: "offline" }, v2: { count: 1, leftCount: 2, saved: "affitto", left: "contributo spese e compensazione", reason: "offline" }, it1: "Salvato: affitto. Non salvato: contributo spese. offline", it2: "Salvato: affitto. Non salvati: contributo spese e compensazione. offline", en1: "The affitto is saved, but not the contributo spese: offline", en2: "The affitto is saved, but not the contributo spese e compensazione: offline" },
  { key: "pipeline.open.description", v1: { n: 1 }, v2: { n: 2 }, it1: "1 trattativa · prima le più vicine alla firma", it2: "2 trattative · prima le più vicine alla firma", en1: "1 deal · closest to signing first", en2: "2 deals · closest to signing first" },
  { key: "pipeline.closed.description", v1: { won: 1, lost: 1 }, v2: { won: 2, lost: 2 }, it1: "1 vinta · 1 persa", it2: "2 vinte · 2 perse", en1: "1 won · 1 lost", en2: "2 won · 2 lost" },
  { key: "pipeline.when.in", v1: { n: 1 }, v2: { n: 2 }, it1: "tra 1 giorno", it2: "tra 2 giorni", en1: "in 1 day", en2: "in 2 days" },
  { key: "pipeline.when.overdue", v1: { n: 1 }, v2: { n: 2 }, it1: "in ritardo di 1 giorno", it2: "in ritardo di 2 giorni", en1: "1 day overdue", en2: "2 days overdue" },
  { key: "pipeline.card.months", v1: { n: 1 }, v2: { n: 2 }, it1: "1 mese", it2: "2 mesi", en1: "1 month", en2: "2 months" },
  { key: "pipeline.ifAllClose", v1: { n: 1, words: "one" }, v2: { n: 3, words: "three" }, it1: "se si chiude", it2: "se si chiudono tutte", en1: "if it closes", en2: "if all three close" },
  { key: "clients.summary.active", v1: { n: 1 }, v2: { n: 2 }, it1: "1 contratto attivo", it2: "2 contratti attivi", en1: "1 active contract", en2: "2 active contracts" },
  { key: "clients.summary.openTasks", v1: { n: 1 }, v2: { n: 2 }, it1: "1 attività aperta", it2: "2 attività aperte", en1: "1 open task", en2: "2 open tasks" },
  { key: "clients.summary.overdue", v1: { n: 1 }, v2: { n: 2 }, it1: "1 scaduta", it2: "2 scadute" },
  { key: "clients.summary.acrossClients", v1: { n: 1 }, v2: { n: 2 }, it1: "su 1 cliente", it2: "su 2 clienti", en1: "across 1 client", en2: "across 2 clients" },
  { key: "clients.card.dealsInPipeline", v1: { n: 1 }, v2: { n: 2 }, it1: "1 trattativa in pipeline", it2: "2 trattative in pipeline", en1: "1 deal in the pipeline", en2: "2 deals in the pipeline" },
  { key: "clients.card.solutions", v1: { n: 1 }, v2: { n: 2 }, it1: "1 soluzione", it2: "2 soluzioni", en1: "1 solution", en2: "2 solutions" },
  { key: "clients.card.unpaidOverdueName", v1: { amount: "€1", n: 1 }, v2: { amount: "€1", n: 2 }, it1: "Fatture: €1 non pagate · 1 scaduta", it2: "Fatture: €1 non pagate · 2 scadute" },
  { key: "clients.card.moreContracts", v1: { n: 1 }, v2: { n: 2 }, it1: "+1 altro", it2: "+2 altri", en1: "+1 more", en2: "+2 more" },
  { key: "clients.delete.invoices", v1: { n: 1 }, v2: { n: 2 }, it1: "1 fattura", it2: "2 fatture", en1: "1 invoice", en2: "2 invoices" },
  { key: "clients.delete.meetings", v1: { n: 1 }, v2: { n: 2 }, it1: "1 incontro", it2: "2 incontri", en1: "1 meeting", en2: "2 meetings" },
  { key: "consulting.schema.atMostChars", v1: { n: 1 }, v2: { n: 2 }, it1: "Al massimo 1 carattere", it2: "Al massimo 2 caratteri", en1: "At most 1 character", en2: "At most 2 characters" },
  { key: "amend.warning.cappedHours", v1: { list: "Set 2026", unit: "hour", n: 1, month: "set" }, v2: { list: "Set 2026, ott 2026", unit: "hour", n: 2, month: "set" }, it1: "Set 2026: se le ore aggiunte lo coprono, data l'addendum da set.", it2: "Set 2026, ott 2026: se le ore aggiunte li coprono, data l'addendum da set.", en1: "Set 2026: if the added hours cover it, date the amendment from set.", en2: "Set 2026, ott 2026: if the added hours cover them, date the amendment from set." },
  { key: "amend.warning.daysLeft", v1: { qty: "1 ora", n: 1, month: "dic", unit: "hour" }, v2: { qty: "8 ore", n: 8, month: "dic", unit: "hour" }, it1: "Dopo dic, l'ultimo mese, resta 1 ora di budget che il Piano non fattura mai. Prolunga la fine, oppure pianifica più ore nei mesi precedenti.", it2: "Dopo dic, l'ultimo mese, restano 8 ore di budget che il Piano non fattura mai. Prolunga la fine, oppure pianifica più ore nei mesi precedenti.", en1: "1 ora of the budget is left after dic, the last month: the Plan never bills them. Extend the end, or plan more hours in the months before it.", en2: "8 ore of the budget are left after dic, the last month: the Plan never bills them. Extend the end, or plan more hours in the months before it." },
  { key: "contracts.days", v1: { n: 1 }, v2: { n: 2.5 }, it1: "1 giorno", it2: "2,5 giorni", en1: "1 day", en2: "2.5 days" },
  { key: "contracts.group.count", v1: { n: 1 }, v2: { n: 2 }, it1: "1 contratto", it2: "2 contratti", en1: "1 contract", en2: "2 contracts" },
  { key: "contracts.line.capped", v1: { used: "0", total: 1 }, v2: { used: "0", total: 20 }, it1: "0 di 1 giorno", it2: "0 di 20 giorni", en1: "0 of 1 day", en2: "0 of 20 days" },
  { key: "contracts.line.noCeiling", v1: { n: 1 }, v2: { n: 2 }, it1: "Nessun tetto · 1 giorno registrato", it2: "Nessun tetto · 2 giorni registrati", en1: "No ceiling · 1 day logged", en2: "No ceiling · 2 days logged" },
  { key: "contracts.detail.logged", v1: { used: "1", total: 1 }, v2: { used: "1", total: 2 }, it1: "1 di 1 giorno registrato", it2: "1 di 2 giorni registrati", en1: "1 of 1 day logged", en2: "1 of 2 days logged" },
  { key: "contracts.detail.left", v1: { n: 1 }, v2: { n: 2 }, it1: " · 1 rimasto", it2: " · 2 rimasti", en1: " · 1 left", en2: " · 2 left" },
  { key: "contracts.detail.uncapped", v1: { used: "0", planned: 1 }, v2: { used: "0", planned: 6 }, it1: "Nessun tetto: 0 di 1 giorno pianificato registrato", it2: "Nessun tetto: 0 di 6 giorni pianificati registrati", en1: "No ceiling: 0 of 1 planned day logged", en2: "No ceiling: 0 of 6 planned days logged" },
  { key: "clientPage.fig.billedOne", v1: { n: 1, from: "lug" }, v2: { n: 2, from: "lug" }, it1: "netto · 1 fattura, lug", it2: "netto · 2 fatture, lug", en1: "net · 1 invoice, lug", en2: "net · 2 invoices, lug" },
  { key: "clientPage.fig.readyMany", v1: { n: 1 }, v2: { n: 2 }, it1: "1 fattura · pronta ora", it2: "2 fatture · pronte ora", en1: "1 invoice · ready now", en2: "2 invoices · ready now" },
  { key: "clientPage.fig.ofMany", v1: { total: "20", n: 1 }, v2: { total: "20", n: 2 }, it1: "di 20 su 1 contratto", it2: "di 20 su 2 contratti", en1: "of 20 across 1 contract", en2: "of 20 across 2 contracts" },
  { key: "clientPage.activeCount", v1: { n: 1 }, v2: { n: 2 }, it1: "1 attivo", it2: "2 attivi", en1: "1 active", en2: "2 active" },
  { key: "clientPage.tasksDesc", v1: { open: 1, done: 1 }, v2: { open: 2, done: 2 }, it1: "1 aperta · 1 completata", it2: "2 aperte · 2 completate", en1: "1 open · 1 done", en2: "2 open · 2 done" },
  { key: "clientPage.opp.won", v1: { n: 1 }, v2: { n: 2 }, it1: "1 vinta", it2: "2 vinte", en1: "1 won", en2: "2 won" },
  { key: "clientPage.opp.lost", v1: { n: 1 }, v2: { n: 2 }, it1: "1 persa", it2: "2 perse", en1: "1 lost", en2: "2 lost" },
  { key: "clientPage.showClosed", v1: { n: 1 }, v2: { n: 2 }, it1: "Mostra 1 contratto chiuso", it2: "Mostra 2 contratti chiusi", en1: "Show 1 Closed Contract", en2: "Show 2 Closed Contracts" },
  { key: "clientPage.olderMeetings", v1: { n: 1 }, v2: { n: 2 }, it1: "Mostra 1 incontro precedente", it2: "Mostra 2 incontri precedenti", en1: "Show 1 Older Meeting", en2: "Show 2 Older Meetings" },
  { key: "clientPage.month.older", v1: { n: 1 }, v2: { n: 2 }, it1: "Mostra 1 mese precedente", it2: "Mostra 2 mesi precedenti", en1: "Show 1 older month", en2: "Show 2 older months" },
  { key: "clientPage.ready.planHours", v1: { hours: 3, planned: 1 }, v2: { hours: 3, planned: 8 }, it1: " · 3 di 1 ora pianificata", it2: " · 3 di 8 ore pianificate", en1: " · 3 of 1 planned hour", en2: " · 3 of 8 planned hours" },
  { key: "contractForm.warn.start", v1: { months: "gen 2027", n: 1 }, v2: { months: "gen 2027, mar 2027", n: 2 }, it1: "L'inizio supera l'addendum di gen 2027: dall'inizio in poi si applica come se fosse datato allora.", it2: "L'inizio supera gli addendum di gen 2027, mar 2027: dall'inizio in poi si applicano come se fossero datati allora.", en1: "Start moves past the gen 2027 amendment: from the start on, it applies as if dated then.", en2: "Start moves past the gen 2027, mar 2027 amendments: from the start on, they apply as if dated then." },
  { key: "timecardWeek.contracts", v1: { n: 1 }, v2: { n: 2 }, it1: "1 contratto", it2: "2 contratti", en1: "1 contract", en2: "2 contracts" },
  { key: "timecards.refusal.tooFar", v1: { n: 1 }, v2: { n: 3 }, it1: "Le ore si registrano al massimo 1 mese in anticipo.", it2: "Le ore si registrano al massimo 3 mesi in anticipo.", en1: "Hours go at most 1 month ahead.", en2: "Hours go at most 3 months ahead." },
  { key: "timecards.noteMax", v1: { n: 1 }, v2: { n: 1000 }, it1: "Una nota contiene al massimo 1 carattere.", it2: "Una nota contiene al massimo 1000 caratteri.", en1: "A note holds at most 1 characters.", en2: "A note holds at most 1000 characters." },
  { key: "solutions.card.entities", v1: { n: 1 }, v2: { n: 2 }, it1: "1 entità", it2: "2 entità", en1: "1 entity", en2: "2 entities" },
  { key: "solutions.card.relations", v1: { n: 1 }, v2: { n: 2 }, it1: "1 relazione", it2: "2 relazioni", en1: "1 relation", en2: "2 relations" },
  { key: "solutions.card.sectionsWritten", v1: { filled: 1, total: 1 }, v2: { filled: 1, total: 2 }, it1: "1 di 1 sezione scritta", it2: "1 di 2 sezioni scritte", en1: "1 of 1 sections written", en2: "1 of 2 sections written" },
  { key: "solutions.row.someDone", v1: { done: 1, total: 1 }, v2: { done: 1, total: 2 }, it1: "1 di 1 passo fatto", it2: "1 di 2 passi fatti", en1: "1 of 1 step done", en2: "1 of 2 steps done" },
  { key: "solutions.row.allDone", v1: { n: 1 }, v2: { n: 2 }, it1: "Il passo è fatto, obiettivo raggiunto", it2: "Tutti i 2 passi fatti, obiettivo raggiunto", en1: "The step is done, target reached", en2: "All 2 steps done, target reached" },
  { key: "solutions.usage.pipeline", v1: { n: 1 }, v2: { n: 2 }, it1: "1 passo in pipeline", it2: "2 passi in pipeline", en1: "1 step in the pipeline", en2: "2 steps in the pipeline" },
  { key: "solutionPage.road.steps", v1: { n: 1 }, v2: { n: 2 }, it1: "1 passo", it2: "2 passi", en1: "1 step", en2: "2 steps" },
  { key: "plan.load.free", v1: { n: 1 }, v2: { n: 2.5 }, it1: "1 libero", it2: "2,5 liberi", en1: "1 free", en2: "2.5 free" },
  { key: "plan.grid.timeOffDays", v1: { month: "set", n: 1, hasReason: "no", reason: "" }, v2: { month: "set", n: 5, hasReason: "yes", reason: "ferie" }, it1: "Assenze, set: 1 giorno", it2: "Assenze, set: 5 giorni, ferie", en1: "Time off, set: 1 day", en2: "Time off, set: 5 days, ferie" },
  { key: "plan.runway.accounts", v1: { n: 1, date: "14 lug", held: "no", amount: "€1" }, v2: { n: 2, date: "14 lug", held: "no", amount: "€1" }, it1: "1 conto della società · 14 lug", it2: "2 conti della società · 14 lug", en1: "1 company account · 14 lug", en2: "2 company accounts · 14 lug" },
  { key: "plan.runway.staysBelow", v1: { below: "X.", n: 1 }, v2: { below: "X.", n: 4 }, it1: "X. Restano sotto per il mese.", it2: "X. Restano sotto per tutti i 4 mesi.", en1: "X. They stay below it for the whole month.", en2: "X. They stay below it for all 4 months." },
  { key: "plan.projection.monthsN", v1: { n: 1 }, v2: { n: 12 }, it1: "1 mese", it2: "12 mesi", en1: "1 month", en2: "12 months" },
  { key: "plan.projection.showMonths", v1: { n: 1 }, v2: { n: 24 }, it1: "Mostra 1 mese", it2: "Mostra 24 mesi", en1: "Show 1 Month", en2: "Show 24 Months" },
  { key: "timecards.line.title", v1: { from: "", hours: 8, scheduled: "", covered: 1, weekdays: 22, off: "" }, v2: { from: "", hours: 8, scheduled: "", covered: 2, weekdays: 22, off: "" }, it1: "8 h; ore in 1 giorno feriale su 22", it2: "8 h; ore in 2 giorni feriali su 22", en1: "8 h; hours on 1 of 22 weekdays", en2: "8 h; hours on 2 of 22 weekdays" },
  { key: "deadlines.noun.invoice", v1: { n: 1 }, v2: { n: 2 }, it1: "1 fattura", it2: "2 fatture", en1: "1 invoice", en2: "2 invoices" },
  { key: "deadlines.noun.manual", v1: { n: 1 }, v2: { n: 2 }, it1: "1 scadenza", it2: "2 scadenze", en1: "1 deadline", en2: "2 deadlines" },
  { key: "deadlines.page.showAllDone", v1: { n: 1 }, v2: { n: 4 }, it1: "Mostra 1 fatta", it2: "Mostra tutte le 4 fatte", en1: "Show All 1 Done", en2: "Show All 4 Done" },
  { key: "deadlines.calendar.day", v1: { date: "5 ott", n: 1, late: "no", count: 0 }, v2: { date: "5 ott", n: 2, late: "yes", count: 1 }, it1: "5 ott, 1 elemento", it2: "5 ott, 2 elementi, 1 in ritardo", en1: "5 ott, 1 item", en2: "5 ott, 2 items, 1 overdue" },
  { key: "collaborators.strip.active", v1: { n: 1 }, v2: { n: 2 }, it1: "1 attivo", it2: "2 attivi", en1: "1 active", en2: "2 active" },
  { key: "collaborators.card.daysPlanned", v1: { n: 1 }, v2: { n: 2.5 }, it1: "1 giorno pianificato", it2: "2,5 giorni pianificati", en1: "1 day planned", en2: "2.5 days planned" },
  { key: "collaborators.invoiced.missing", v1: { n: 1, months: "ott" }, v2: { n: 2, months: "ott, nov" }, it1: "ott non fatturato", it2: "ott, nov non fatturati", en1: "ott not invoiced", en2: "ott, nov not invoiced" },
  { key: "collaborators.assignments.daysLine", v1: { n: 1 }, v2: { n: 4 }, it1: "1 giorno al mese", it2: "4 giorni al mese", en1: "1 day a month", en2: "4 days a month" },
  { key: "invoices.chart.empty", v1: { count: 1 }, v2: { count: 2 }, it1: "Nessuna fattura nell'ultimo mese.", it2: "Nessuna fattura negli ultimi 2 mesi.", en1: "No invoices in the last month.", en2: "No invoices in the last 2 months." },
  { key: "finance.transactions.bulk.selected", v1: { count: 1 }, v2: { count: 2 }, it1: "1 selezionata", it2: "2 selezionate", en1: "1 selected", en2: "2 selected" },
  { key: "finance.recurring.subtitle", v1: { count: 1, description: "Gym", date: "5 gen" }, v2: { count: 2, description: "Gym", date: "5 gen" }, it1: "1 attiva · prossima: Gym il 5 gen", it2: "2 attive · prossima: Gym il 5 gen", en1: "1 running · next: Gym on 5 gen", en2: "2 running · next: Gym on 5 gen" },
  { key: "finance.reports.where.hint3", v1: { first: "A", second: "B", more: 1 }, v2: { first: "A", second: "B", more: 3 }, it1: "A, B e un'altra", it2: "A, B e altre 3", en1: "A, B and 1 more", en2: "A, B and 3 more" },
  { key: "finance.reports.budgets.near", v1: { count: 1 }, v2: { count: 2 }, it1: " · 1 vicino al limite", it2: " · 2 vicini al limite", en1: " · 1 near limit", en2: " · 2 near limit" },
  { key: "finance.dashboard.budgets.count", v1: { count: 1, near: 1 }, v2: { count: 2, near: 2 }, it1: "1 budget · 1 vicino al limite", it2: "2 budget · 2 vicini al limite", en1: "1 budget · 1 near limit", en2: "2 budgets · 2 near limit" },
  { key: "finance.transactions.mm.failed", v1: { count: 1 }, v2: { count: 2 }, it1: "1 non riuscita (saltata).", it2: "2 non riuscite (saltate).", en1: "1 failed (skipped).", en2: "2 failed (skipped)." },
  { key: "finance.transactions.mm.skipped", v1: { count: 1 }, v2: { count: 2 }, it1: " · 1 saltato", it2: " · 2 saltati", en1: " · 1 skipped", en2: " · 2 skipped" },
  { key: "finance.reports.filters.selected", v1: { count: 1 }, v2: { count: 2 }, it1: "1 selezionato", it2: "2 selezionati", en1: "1 selected", en2: "2 selected" },
  { key: "finance.transactions.csv.counts", v1: { rows: 1, columns: 1 }, v2: { rows: 2, columns: 3 }, it1: "1 riga · 1 colonna", it2: "2 righe · 3 colonne", en1: "1 row · 1 column", en2: "2 rows · 3 columns" },
  { key: "finance.transactions.mm.summary", v1: { rows: 1, accounts: 1, categories: 1 }, v2: { rows: 2, accounts: 2, categories: 2 }, it1: "1 transazione · 1 conto · 1 categoria", it2: "2 transazioni · 2 conti · 2 categorie", en1: "1 transaction · 1 account · 1 category", en2: "2 transactions · 2 accounts · 2 categories" },
  { key: "finance.categories.searchPlaceholder", v1: { count: 1 }, v2: { count: 2 }, it1: "Cerca tra 1 categoria…", it2: "Cerca tra 2 categorie…", en1: "Search 1 category…", en2: "Search 2 categories…" },
  { key: "finance.reports.period.rolling", v1: { months: 1 }, v2: { months: 3 }, it1: "l'ultimo mese", it2: "gli ultimi 3 mesi", en1: "the last month", en2: "the last 3 months" },
  { key: "finance.reports.top.topOfLargest", v1: { shown: 1, n: 2 }, v2: { shown: 5, n: 20 }, it1: "La prima tra le 2 spese più grandi", it2: "Le prime 5 tra le 20 spese più grandi", en1: "Top 1 of the 2 largest", en2: "Top 5 of the 20 largest" },
  { key: "finance.reports.top.topOfAll", v1: { shown: 1, n: 1 }, v2: { shown: 5, n: 5 }, it1: "La prima tra 1 spesa", it2: "Le prime 5 tra 5 spese", en1: "Top 1 of 1 expense", en2: "Top 5 of 5 expenses" },
  { key: "finance.reports.top.largest", v1: { n: 1 }, v2: { n: 5 }, it1: "La spesa più grande", it2: "Le 5 spese più grandi", en1: "The 1 largest", en2: "The 5 largest" },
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
  const INVARIABLE = new Set(["di", "su", "da", "in", "e", "h", "file", "oltre", "con", "tra"])
  // Messages where the placeholder is not a bare count: the kit's singular and plural keys, `n` as an invoice number, `rows` already worded.
  const NOT_A_COUNT = /^(kit\.older|finance\.accounts\.detail\.since$|cashBook\.import\.plan\.(line|why)\.|cashBook\.export\.workbookSummary$)/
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
    const bad = [...flat(it_), ...flat(packageCatalogs.finance.it)].filter(([k, v]) => !NOT_A_COUNT.test(k) && [...bare(v).matchAll(/\{(?:n|count|shown|rows|done|months)\}\s+([a-zà-ù]+)/g)].some((m) => !INVARIABLE.has(m[1])))
    expect(bad.map(([k]) => k)).toEqual([])
    expect(flatten(it_).length).toBeGreaterThan(0)
  })
})

it("names the rent kind the way the app names the income kind, in both languages", () => {
  // The Rent package owns its catalog and cannot read the app's key: this is the guard against the two drifting apart.
  for (const lang of ["en", "it"] as const) {
    const app = (catalogs[lang] as unknown as { accounting: { kind: { income: { in: string } } } }).accounting.kind.income.in
    expect(packageCatalogs.rent[lang].rent.payment.kind).toBe(app)
  }
})
