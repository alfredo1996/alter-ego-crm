/** CAMT.053 fixtures are synthetic: Main Bank, made-up lines and amounts. */
import { describe, expect, it } from "vitest"

import { parseCamt053 } from "@/lib/bank-statement"

const bal = (cd: string, amt: string, ind: string, dt: string, ccy = "EUR", tag = "Dt") =>
  `<Bal><Tp><CdOrPrtry><Cd>${cd}</Cd></CdOrPrtry></Tp><Amt Ccy="${ccy}">${amt}</Amt><CdtDbtInd>${ind}</CdtDbtInd><Dt><${tag}>${dt}</${tag}></Dt></Bal>`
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

  it("signs a debit balance and keeps a reversal's own direction", () => {
    const s = parseCamt053(
      doc(bal("OPBD", "20.00", "DBIT", "2026-11-01") + bal("CLBD", "5.00", "CRDT", "2026-11-02") + ntry("25.00", "CRDT", "<Dt>2026-11-02</Dt>", "", "EUR", "<RvslInd>true</RvslInd>")),
    )
    expect([s.opening, s.entries[0].amount, s.entries[0].description]).toEqual([-20, 25, "Bank line"])
  })

  it("reads a balance dated as a date-time", () => {
    const s = parseCamt053(doc(bal("OPBD", "1.00", "CRDT", "2026-11-01T00:00:00+01:00", "EUR", "DtTm") + bal("CLBD", "1.00", "CRDT", "2026-11-30T23:59:59+01:00", "EUR", "DtTm")))
    expect([s.from, s.to]).toEqual(["2026-11-01", "2026-11-30"])
  })

  it("reads a namespace-prefixed file", () => {
    const xml = doc(BODY)
      .replace(/<(\/?)([A-Za-z])/g, "<$1ns2:$2")
      .replace("<ns2:?xml", "<?xml")
      .replace('xmlns="', 'xmlns:ns2="')
    expect(parseCamt053(xml).entries.map((e) => e.amount)).toEqual([300, -49.5])
  })

  it.each([
    ["a PRCD opening balance, dated the day before", bal("PRCD", "1000.00", "CRDT", "2026-10-31"), "2026-11-01"],
    ["an OPBD opening balance, dated the first day", bal("OPBD", "1000.00", "CRDT", "2026-11-01"), "2026-11-01"],
    ["a stated period", `<FrToDt><FrDtTm>2026-11-02T00:00:00</FrDtTm></FrToDt>${bal("OPBD", "1000.00", "CRDT", "2026-11-01")}`, "2026-11-02"],
  ])("starts the statement from %s", (_, opening, from) => {
    expect(parseCamt053(doc(opening + bal("CLBD", "1000.00", "CRDT", "2026-11-30"))).from).toBe(from)
  })

  it("keeps a description to what Add Movement accepts", () => {
    const s = parseCamt053(doc(bal("OPBD", "0", "CRDT", "2026-11-01") + bal("CLBD", "1.00", "CRDT", "2026-11-02") + ntry("1.00", "CRDT", "<Dt>2026-11-02</Dt>", `<AddtlNtryInf>${"x".repeat(500)}</AddtlNtryInf>`)))
    expect(s.entries[0].description).toBe("x".repeat(300))
  })

  it.each([
    ["a non-EUR statement", doc(BODY.replaceAll('"EUR"', '"USD"')), "Only EUR statements are supported."],
    ["a file that is not CAMT.053", "<html><body>hello</body></html>", "This isn't a CAMT.053 bank statement. Export the statement as CAMT.053 (ISO 20022 XML) from your bank."],
    ["several statements", doc(BODY, 2), "This file holds several statements. Export one account at a time."],
    ["a line without an amount", doc(BODY.replace('<Amt Ccy="EUR">300.00</Amt>', '<Amt Ccy="EUR"></Amt>')), "A line in this statement has no amount."],
    ["lines that don't reach the closing balance", doc(BODY.replace("1250.50", "1300.00")), "The statement doesn't add up: 1000.00 plus its lines is 1250.50, but it closes at 1300.00."],
    ["no closing balance", doc(bal("OPBD", "1.00", "CRDT", "2026-11-01")), "This statement has no opening or closing balance."],
  ])("refuses %s", (_, xml, message) => {
    expect(() => parseCamt053(xml)).toThrow(message)
  })
})
