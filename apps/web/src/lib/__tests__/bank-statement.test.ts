/** CAMT.053 fixtures are synthetic: Main Bank, made-up lines and amounts. */
import { describe, expect, it } from "vitest"

import { parseCamt053 } from "@/lib/bank-statement"

const bal = (cd: string, amt: string, ind: string, dt: string, ccy = "EUR") =>
  `<Bal><Tp><CdOrPrtry><Cd>${cd}</Cd></CdOrPrtry></Tp><Amt Ccy="${ccy}">${amt}</Amt><CdtDbtInd>${ind}</CdtDbtInd><Dt><Dt>${dt}</Dt></Dt></Bal>`
const ntry = (amt: string, ind: string, book: string, info = "", ccy = "EUR", extra = "") =>
  `<Ntry><Amt Ccy="${ccy}">${amt}</Amt><CdtDbtInd>${ind}</CdtDbtInd>${extra}<BookgDt>${book}</BookgDt>${info}</Ntry>`
const doc = (body: string, stmts = 1) =>
  `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>${`<Stmt>${body}</Stmt>`.repeat(stmts)}</BkToCstmrStmt></Document>`

const BODY =
  bal("OPBD", "1000.00", "CRDT", "2026-11-01") +
  bal("CLBD", "1250.50", "CRDT", "2026-11-30") +
  ntry("300.00", "CRDT", "<Dt>2026-11-03</Dt>", "<NtryDtls><TxDtls><RmtInf><Ustrd>Invoice 12</Ustrd></RmtInf></TxDtls></NtryDtls>") +
  ntry("49.50", "DBIT", "<DtTm>2026-11-03T10:15:00</DtTm>", "<AddtlNtryInf>Card payment</AddtlNtryInf>")

describe("parseCamt053", () => {
  it("reads balances, period and signed entries; BookgDt as Dt and as DtTm; two entries on one day", () => {
    expect(parseCamt053(doc(BODY))).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
      opening: 1000,
      closing: 1250.5,
      entries: [
        { day: "2026-11-03", amount: 300, description: "Invoice 12" },
        { day: "2026-11-03", amount: -49.5, description: "Card payment" },
      ],
    })
  })

  it("signs a debit balance and flips a reversal", () => {
    const s = parseCamt053(
      doc(bal("OPBD", "20.00", "DBIT", "2026-11-01") + bal("CLBD", "5.00", "CRDT", "2026-11-02") + ntry("25.00", "CRDT", "<Dt>2026-11-02</Dt>", "", "EUR", "<RvslInd>true</RvslInd>")),
    )
    expect([s.opening, s.entries[0].amount, s.entries[0].description]).toEqual([-20, -25, "Bank line"])
  })

  it.each([
    ["a non-EUR statement", doc(BODY.replaceAll('"EUR"', '"USD"')), "Only EUR statements are supported."],
    ["a file that is not CAMT.053", "<html><body>hello</body></html>", "This isn't a CAMT.053 bank statement. Export the statement as CAMT.053 (ISO 20022 XML) from your bank."],
    ["several statements", doc(BODY, 2), "This file holds several statements. Export one account at a time."],
    ["no closing balance", doc(bal("OPBD", "1.00", "CRDT", "2026-11-01")), "This statement has no opening or closing balance."],
  ])("refuses %s", (_, xml, message) => {
    expect(() => parseCamt053(xml)).toThrow(message)
  })
})
