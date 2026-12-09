import { MONTH_SHEETS } from "@/lib/cash-book"

import type { CompanyExpenseCategory, CompanyMovementKind } from "@/types"

/**
 * Every word of the prima nota workbook, in one place. The workbook is a fixed
 * Italian document, like the import parser's words, whatever the app's language.
 */

export const MONTHS = MONTH_SHEETS

/** "marzo": the month in a sentence. */
export const monthWord = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1].toLowerCase()

/** "luglio–settembre" for an invoice covering several months, "settembre" for one; the year shows when the months span two. */
export function periodWord(from: string | null | undefined, to: string): string {
  if (!from || from === to) return monthWord(to)
  const year = from.slice(0, 4) === to.slice(0, 4)
  return `${monthWord(from)}${year ? "" : ` ${from.slice(0, 4)}`}–${monthWord(to)}${year ? "" : ` ${to.slice(0, 4)}`}`
}

export const HEAD = {
  number: "Numero Transazione",
  date: "Data",
  description: "Descrizione",
  invoice: "Numero Fattura",
  cashIn: "Entrata di Cassa",
  cashOut: "Uscita di Cassa",
  credit: "Credito",
  debit: "Debito",
  notes: "Note",
  type: "Tipo",
  vat: "IVA",
  document: "Documento",
  accountIn: (account: string) => `Entrata ${account}`,
  accountOut: (account: string) => `Uscita ${account}`,
  centre: (centre: string) => `Spesa per ${centre}`,
}
/** The columns the owner's own file did not have: they get another fill. */
export const ADDED_HEADS = new Set<string>([HEAD.date, HEAD.type, HEAD.vat, HEAD.document])

export const SALDO = { sheet: "Saldo", account: "Conto", date: "Data", balance: "Saldo" }

export const VERIFICA = {
  sheet: "Verifica",
  title: (year: string) => `Verifica — Prime Note ${year}`,
  monthEnds: "Saldi a fine mese",
  month: "Mese",
  balance: (account: string) => `Saldo ${account}`,
  total: "Saldo totale",
  cashIn: "Entrate di Cassa",
  cashOut: "Uscite di Cassa",
  gap: "Differenza righe",
  outcome: "Esito",
  bank: "Controllo con la banca (foglio Saldo)",
  account: "Conto",
  date: "Data",
  bankBalance: "Saldo banca",
  bookBalance: "Saldo prima nota alla data",
  difference: "Differenza",
  beforePeriod: "controllo anteriore al periodo",
  ok: "OK",
  check: "DA VERIFICARE",
  notice: "Registro gestionale tenuto dalla società: non è un libro contabile obbligatorio né un registro IVA.",
  generated: (day: string) => `Generato da Alter Ego il ${day}`,
}

export const NOTE = {
  estimated: "data stimata",
  noFile: "file mancante",
  unpaid: "da incassare",
  toPay: "da pagare",
  paidOn: (day: string) => `incassata il ${day}`,
  billPaidOn: (day: string) => `pagata il ${day}`,
  accrual: (month: string) => `competenza ${month}: data di emissione non registrata`,
  ownerCard: "pagato con la carta personale del socio: la società gli deve l'importo",
  beforeOpening: "prima dell'apertura del conto",
  unknownAccount: "conto sconosciuto",
  amountIn: (amount: string) => `entrata ${amount}`,
  amountOut: (amount: string) => `uscita ${amount}`,
  paysBill: (ref: string) => `pagamento fattura ${ref}`,
}

export const TYPE = {
  receipt: "Incasso fattura",
  refund: "Rimborso nota di credito",
  issued: "Fattura emessa",
  credit: "Nota di credito",
  bill: "Fattura fornitore",
  ownerCard: "Spesa con carta personale",
  opening: "Saldo iniziale",
  cost: "Spesa",
  costRefund: "Rimborso spesa",
  loanIn: "Finanziamento soci",
  loanOut: "Rimborso finanziamento soci",
}

/** Generated descriptions, where the owner typed none. */
export const DESCRIPTION = {
  unknownClient: "Cliente sconosciuto",
  receipt: (number: string, client: string) => `Incasso fattura ${number}${client ? ` – ${client}` : ""}`,
  refund: (number: string, client: string) => `Rimborso nota di credito ${number}${client ? ` – ${client}` : ""}`,
  issued: (number: string, client: string) => `Emessa fattura ${number}${client ? ` – ${client}` : ""}`,
  credit: (number: string, client: string) => `Nota di credito a storno ${number}${client ? ` – ${client}` : ""}`,
  ownerCard: (text: string) => `${text} – carta personale`,
  opening: (account: string) => `Saldo iniziale ${account}`,
  bankFee: "Commissione bancaria",
  refundOf: (category: string) => `Rimborso: ${category}`,
  transferBetween: (from: string, to: string) => `Giroconto da ${from} a ${to}`,
  rentPayment: (part: "rent" | "contribution", month: string, who: string | null) => `${part === "rent" ? "Affitto" : "Contributo"} ${month}${who ? ` – ${who}` : ""}`,
  bankFeeOnInvoice: (number: string) => `Commissione su incasso fattura ${number}`,
  loanIn: "Finanziamento soci",
  loanOut: "Rimborso finanziamento soci",
}

export const CATEGORY: Record<CompanyExpenseCategory, string> = {
  rent: "Affitto / Ufficio",
  software: "Software",
  accountant: "Commercialista",
  insurance: "Assicurazione",
  office_supplies: "Cancelleria",
  travel: "Viaggi e trasporti",
  marketing: "Marketing",
  legal: "Legale",
  bank_fees: "Commissioni bancarie",
  collaborators: "Collaboratori",
  other: "Altro",
}

export const MOVEMENT: Record<CompanyMovementKind, { in: string; out: string }> = {
  transfer: { in: "Giroconto", out: "Giroconto" },
  income: { in: "Altre entrate", out: "Storno entrata" },
  client_income: { in: "Incasso cliente senza fattura", out: "Restituzione incasso cliente" },
  deposit_held: { in: "Deposito cauzionale ricevuto", out: "Deposito cauzionale restituito" },
  deposit_paid: { in: "Deposito cauzionale rimborsato", out: "Caparra versata" },
  capital: { in: "Capitale sociale", out: "Capitale sociale restituito" },
  vat: { in: "Rimborso IVA", out: "IVA (F24)" },
  tax: { in: "Rimborso imposte", out: "F24" },
  compensation: { in: "Compenso amministratore restituito", out: "Compenso amministratore" },
  supplier_payment: { in: "Rimborso fornitore", out: "Pagamento fattura fornitore" },
}
