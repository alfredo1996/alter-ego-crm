import writeXlsxFile from "write-excel-file/browser"

import type { Cell, CellObject, SheetModel } from "@/lib/prima-nota-workbook-model"

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

type Out = Record<string, unknown>

const FORMAT = { date: "dd/mm/yyyy", money: "#,##0.00", int: "0" } as const
const FILL = { head: "#E4E4E7", added: "#DBEAFE" }
const quote = (s: string) => `"${s.replaceAll('"', '""')}"`

/** One model cell as the library's cell object. */
function toCell(c: Cell): Out | null {
  if (c === null || c === undefined) return null
  if (typeof c !== "object" || c instanceof Date) return toCell({ v: c })
  const o: CellObject = c
  const style: Out =
    o.style === "head" || o.style === "added"
      ? { fontWeight: "bold", backgroundColor: FILL[o.style], wrap: true, alignVertical: "top" }
      : o.style === "title"
        ? { fontWeight: "bold", fontSize: 14 }
        : o.style === "bold"
          ? { fontWeight: "bold" }
          : o.style === "note"
            ? { fontStyle: "italic", textColor: "#71717A" }
            : {}
  const format = o.fmt ? FORMAT[o.fmt] : undefined
  if (o.link) {
    // ponytail: write-excel-file has no hyperlink cell; HYPERLINK() is one in Excel, Numbers and LibreOffice.
    return { type: "Formula", value: `HYPERLINK(${quote(o.link)},${quote(String(o.v).slice(0, 255))})`, ...style, textColor: "#2563EB", textDecoration: { underline: true } }
  }
  if (o.f !== undefined) return { type: "Formula", value: o.f, format, ...style }
  const v = o.v
  if (v === null || v === undefined || v === "") return null
  if (v instanceof Date) return { type: Date, value: v, format: format ?? FORMAT.date, ...style }
  if (typeof v === "number") return { type: Number, value: v, format, ...style }
  return { type: String, value: v, ...style }
}

/** The model as .xlsx bytes. ponytail: no autofilter, the library cannot write one; add it with a sheet.xml feature if the accountant asks. */
export async function workbookBytes(sheets: SheetModel[]): Promise<Uint8Array> {
  const blob = await writeXlsxFile(
    sheets.map((s) => ({
      sheet: s.name,
      data: s.rows.map((r) => r.map(toCell)),
      columns: s.widths.map((width) => ({ width })),
      stickyRowsCount: s.freeze?.rows,
      stickyColumnsCount: s.freeze?.columns,
      // An empty list makes the library fail: omit the option when a sheet has none.
      conditionalFormatting: s.esito && (s.esito).flatMap(([first, last, column]) =>
        (
          [
            ["OK", "#DCFCE7", "#166534"],
            ["DA VERIFICARE", "#FEE2E2", "#991B1B"],
          ] as const
        ).map(([value, backgroundColor, textColor]) => ({
          cellRange: { from: { row: first, column }, to: { row: last, column } },
          condition: { operator: "=" as const, value },
          style: { backgroundColor, textColor, fontWeight: "bold" as const },
        })),
      ),
    })),
  ).toBlob()
  return new Uint8Array(await blob.arrayBuffer())
}
