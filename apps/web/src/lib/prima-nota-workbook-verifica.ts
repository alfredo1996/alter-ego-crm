import { monthEnd } from "@/lib/cash-book"
import { SALDO, VERIFICA } from "@/lib/prima-nota-workbook-labels"
import { colLetter } from "@/lib/prima-nota-workbook-model"

import type { Cell, SheetModel } from "@/lib/prima-nota-workbook-model"

/** What Verifica needs to know of the month sheets it checks. */
export type VerificaInput = {
  year: string
  /** "yyyy-MM", in order, one per month sheet. */
  months: string[]
  /** The month sheets' names, in the same order. */
  monthNames: string[]
  /** The accounts in scope: their names and the letters of their Entrata and Uscita columns. */
  accounts: { name: string; inCol: string; outCol: string; statementDay: string | null }[]
  cashInCol: string
  cashOutCol: string
  dateCol: string
  today: string
}

const money = (f: string): Cell => ({ f, fmt: "money" })

/**
 * The Verifica sheet, built from formulas so it follows the accountant's edits.
 * 1. Balances at each month's end: the previous month's plus the month sheet's Entrata less Uscita,
 *    and the Cassa columns against the accounts (transfers net out, so the gap is 0).
 * 2. Each account's bank balance (Saldo sheet) against the book on the same day.
 * 3. What the file is, and when it was made.
 */
export function verificaSheet(v: VerificaInput): SheetModel {
  const n = v.accounts.length
  const first = 5
  const rows: Cell[][] = [
    [{ v: VERIFICA.title(v.year), style: "title" }],
    [],
    [{ v: VERIFICA.monthEnds, style: "bold" }],
    [VERIFICA.month, ...v.accounts.map((a) => VERIFICA.balance(a.name)), VERIFICA.total, VERIFICA.cashIn, VERIFICA.cashOut, VERIFICA.gap, VERIFICA.outcome].map(
      (h): Cell => ({ v: h, style: "head" }),
    ),
  ]
  const totalCol = colLetter(2 + n)
  const [inCol, outCol, gapCol] = [colLetter(3 + n), colLetter(4 + n), colLetter(5 + n)]
  v.months.forEach((_, k) => {
    const r = first + k
    const s = v.monthNames[k]
    const balances = v.accounts.map((a, j) => {
      const move = `SUM(${s}!${a.inCol}:${a.inCol})-SUM(${s}!${a.outCol}:${a.outCol})`
      return money(k === 0 ? move : `${colLetter(2 + j)}${r - 1}+${move}`)
    })
    rows.push([
      v.monthNames[k],
      ...balances,
      money(v.accounts.map((_, j) => `${colLetter(2 + j)}${r}`).join("+") || "0"),
      money(`SUM(${s}!${v.cashInCol}:${v.cashInCol})`),
      money(`SUM(${s}!${v.cashOutCol}:${v.cashOutCol})`),
      money(`ROUND((${inCol}${r}-${outCol}${r})-(${totalCol}${r}${k === 0 ? "" : `-${totalCol}${r - 1}`}),2)`),
      { f: `IF(ABS(${gapCol}${r})<0.005,"${VERIFICA.ok}","${VERIFICA.check}")` },
    ])
  })
  const last = first + v.months.length - 1
  rows.push([], [{ v: VERIFICA.bank, style: "bold" }])
  rows.push([VERIFICA.account, VERIFICA.date, VERIFICA.bankBalance, VERIFICA.bookBalance, VERIFICA.difference, VERIFICA.outcome].map((h): Cell => ({ v: h, style: "head" })))
  const bankFirst = rows.length + 1
  v.accounts.forEach((a, j) => {
    const r = rows.length + 1
    if (!a.statementDay) return rows.push([a.name])
    // The book cannot say what it held before its first month: the check is not a mismatch.
    if (a.statementDay < `${v.months[0]}-01`) return rows.push([a.name, { f: `${SALDO.sheet}!B${2 + j}`, fmt: "date" }, money(`${SALDO.sheet}!C${2 + j}`), null, null, VERIFICA.beforePeriod])
    const parts = v.months.flatMap((ym, k) => {
      const [s, inC, outC] = [v.monthNames[k], a.inCol, a.outCol]
      if (monthEnd(ym) <= a.statementDay!) return [`SUM(${s}!${inC}:${inC})-SUM(${s}!${outC}:${outC})`]
      if (`${ym}-01` <= a.statementDay!) {
        const day = `${s}!${v.dateCol}:${v.dateCol}`
        return [`SUMIFS(${s}!${inC}:${inC},${day},"<="&B${r})-SUMIFS(${s}!${outC}:${outC},${day},"<="&B${r})`]
      }
      return []
    })
    rows.push([
      a.name,
      { f: `${SALDO.sheet}!B${2 + j}`, fmt: "date" },
      money(`${SALDO.sheet}!C${2 + j}`),
      money(`ROUND(${parts.join("+") || "0"},2)`),
      money(`ROUND(C${r}-D${r},2)`),
      { f: `IF(ABS(E${r})<0.005,"${VERIFICA.ok}","${VERIFICA.check}")` },
    ])
  })
  const bankLast = rows.length
  rows.push([], [{ v: VERIFICA.notice, style: "note" }], [{ v: VERIFICA.generated(v.today.split("-").reverse().join("/")), style: "note" }])
  return {
    name: VERIFICA.sheet,
    rows,
    widths: [16, ...v.accounts.map(() => 16), 16, 16, 16, 16, 16],
    esito: [
      [first, last, 6 + n],
      ...(bankLast >= bankFirst ? [[bankFirst, bankLast, 6] as [number, number, number]] : []),
    ],
  }
}
