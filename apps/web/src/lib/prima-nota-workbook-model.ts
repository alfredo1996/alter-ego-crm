/**
 * The sheet model the prima nota workbook is built as: plain data, no library.
 * prima-nota-workbook-write.ts turns it into bytes. Neutral: it imports nothing.
 */

export type Scalar = string | number | Date | null

/**
 * A cell. `f` is a formula (no leading "="); `link` makes the cell a HYPERLINK to a
 * relative path, its text the cell's `v`. `fmt` picks a number format, `style` a look.
 */
export type CellObject = {
  v?: Scalar
  f?: string
  link?: string
  fmt?: "date" | "money" | "int"
  style?: "head" | "added" | "title" | "note" | "bold"
}
export type Cell = Scalar | CellObject

export type SheetModel = {
  name: string
  rows: Cell[][]
  /** Column widths in characters. */
  widths: number[]
  /** Row 1 and the first `columns` columns stay put. */
  freeze?: { rows: number; columns: number }
  /** Cells reading OK or DA VERIFICARE get a green or red fill: [first row, last row, column], 1-based. */
  esito?: [number, number, number][]
}

/** 1 → "A", 27 → "AA". */
export function colLetter(n: number): string {
  let s = ""
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(65 + ((k - 1) % 26)) + s
  return s
}
