/**
 * Guards over the registered company tools: the HTTP scope gate knows every write
 * tool, the README count is true, the descriptions keep the owner's rules, and
 * the module registry serves the right tools per module set.
 */
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { REGISTERS, WRITE_TOOL_NAMES, registerAllTools } from "@/lib/mcp/plugins"
import { registerCrmReadTools } from "@/lib/mcp/tools/crm-read"
import { bankFeeOn, isDefaultLoanOf, isDefaultMovement, registerCrmWriteTools, WRITE_TOOLS } from "@/lib/mcp/tools/crm-write"
import { FINANCE_WRITE_TOOLS, registerFinanceRead, registerFinanceWrite } from "@/lib/mcp/tools/finance"
import { RENT_WRITE_TOOLS, registerRentTools } from "@/lib/mcp/tools/rent"
import { enabledToolNames, resolveModules } from "@/modules"

import type { CompanyAccount, CompanyExpense, CompanyLoan, CompanyMovement, Invoice } from "@/types"
import type { McpServer } from "@modelcontextprotocol/server"

/** Records tool names instead of serving them. */
function collect(register: (server: McpServer) => void): string[] {
  const names: string[] = []
  register({ registerTool: (name: string) => void names.push(name) } as unknown as McpServer)
  return names.sort()
}

/** Each tool's description, by name. */
function descriptions(...registers: ((server: McpServer) => void)[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const register of registers) {
    register({ registerTool: (name: string, config: { description: string }) => void (out[name] = config.description) } as unknown as McpServer)
  }
  return out
}

const crmWrite = collect(registerCrmWriteTools)
const rentTools = collect(registerRentTools)
const financeRead = collect(registerFinanceRead)
const financeWrite = collect(registerFinanceWrite)
const financeTools = [...financeRead, ...financeWrite].sort()
// Every tool, from the one list: a register function added to plugins.ts is counted here without an edit.
const all = REGISTERS.flatMap(collect).sort()

describe("tool module registrations", () => {
  it("registers every tool exactly once", () => {
    expect(new Set(all).size).toBe(all.length)
  })

  // The HTTP scope gate reads these sets rather than the registry, so a write
  // tool missing from them would answer a read-only token.
  it("declares every registered write tool to the scope gate", () => {
    expect(crmWrite.filter((t) => !WRITE_TOOLS.has(t))).toEqual([])
    expect(rentTools.filter((t) => ["create_tenant", "update_tenant", "create_lease", "update_lease"].includes(t) !== RENT_WRITE_TOOLS.has(t))).toEqual([])
    expect([...RENT_WRITE_TOOLS].sort()).toEqual(["create_lease", "create_tenant", "update_lease", "update_tenant"])
    // Finance's writes, read from what its register function registers, are all held by the same gate.
    expect(financeWrite).toEqual([...FINANCE_WRITE_TOOLS].sort())
    expect(financeRead.filter((t) => FINANCE_WRITE_TOOLS.has(t))).toEqual([])
    expect(financeWrite.filter((t) => !WRITE_TOOL_NAMES.has(t))).toEqual([])
  })

  it("claims no write tool it does not register", () => {
    expect([...WRITE_TOOLS].filter((t) => !crmWrite.includes(t))).toEqual([])
  })

  // The README's count went stale once: it is checked here now. ping is not counted.
  it("the README counts every tool served, ping excluded", () => {
    expect(all.length).toBe(98)
    expect(all.length - financeTools.length).toBe(87)
    expect(financeTools).toHaveLength(11)
    expect(readFileSync("../../README.md", "utf8")).toContain("- 98 tools: 87 over the company data and 11 over Personal Finance")
  })
})

describe("tool descriptions keep the owner's rules", () => {
  const crm = descriptions(registerCrmReadTools, registerCrmWriteTools)
  const EDITS = ["update_invoice", "delete_invoice", "update_movement", "delete_movement", "update_expense", "delete_expense", "update_loan", "delete_loan"]

  it.each(["get_cash_book", "add_movement", "add_expense", "record_loan", "check_balance", "mark_invoice_paid", ...EDITS])(
    "%s says company (SRL) account, with at most three owner phrasings",
    (tool) => {
      expect(crm[tool]).toMatch(/company \(SRL\)/)
      // The cash book's one gloss, «prima nota», besides the phrasings.
      expect((crm[tool].match(/«/g) ?? []).length - (crm[tool].includes("«prima nota»") ? 1 : 0)).toBeLessThanOrEqual(3)
    },
  )

  // The owner's rule (2026-10-10): every delete and edit by chat is previewed, then confirmed.
  it.each(EDITS)("%s says preview, then confirm", (tool) => {
    expect(crm[tool]).toContain("Preview, then confirm")
    expect(crm[tool]).toContain("confirm: true")
  })

  // A month's close is get_month_end, never get_plan.
  it("list_deadlines sends a month's close to get_month_end, never to get_plan", () => {
    expect(crm.list_deadlines).not.toContain("get_plan")
    expect(crm.list_deadlines).toContain("get_month_end")
  })

  it("get_month_end is about a month, never a contract, with three owner phrasings", () => {
    expect(crm.get_month_end).toContain("never a contract: closing a contract is update_engagement")
    expect(crm.get_month_end.match(/«/g)).toHaveLength(3)
  })

  it("get_month_end no longer says that no tool attaches a file", () => {
    expect(crm.get_month_end).not.toContain("no tool attaches")
    expect(crm.get_month_end).toContain("create_upload_url")
  })

  // "Closed" is the Month End verdict only: a month that has ended is "ended".
  it("no description calls a month that has ended closed", () => {
    expect(Object.keys(crm).filter((tool) => /closed months?\b/.test(crm[tool]))).toEqual([])
  })
})

// tools/list per module set: the registry's gate over the real registrations.
describe("tools served per module set", () => {
  const served = (plugins?: string): string[] => {
    const names: string[] = []
    registerAllTools({ registerTool: (name: string) => void names.push(name) } as unknown as McpServer, enabledToolNames(resolveModules(plugins).enabled))
    return names.sort()
  }

  it("serves every tool when all four plugins are listed", () => {
    expect(served("finance,consulting,accounting,rent")).toEqual(all)
  })

  // Personal Finance is opt-in: an unset list, or the three that existed before it, serves none of its tools.
  it("serves every tool but Finance's when none is listed, or the other three are", () => {
    expect(served()).toEqual(all.filter((t) => !financeTools.includes(t)))
    expect(served("consulting,accounting,rent")).toEqual(served())
  })

  it("serves only Finance's tools when it is the only plugin", () => {
    expect(served("finance")).toEqual(financeTools)
  })

  it("serves only Consulting's tools when it is the only plugin: no invoice, cash, Quarters or rent tool", () => {
    const names = new Set(served("consulting"))
    const accounting = [
      "list_invoices", "get_unbilled", "create_invoice", "mark_invoice_paid", "update_invoice", "delete_invoice", "attach_file", "create_upload_url", "complete_upload", "remove_file", "get_file",
      "get_cash_book", "get_month_end", "add_movement", "add_expense", "record_loan", "check_balance", "get_quarters",
    ]
    expect(accounting.filter((t) => names.has(t))).toEqual([])
    expect(rentTools.filter((t) => names.has(t))).toEqual([])
    expect(["create_client", "list_solutions", "log_work"].filter((t) => names.has(t))).toEqual(["create_client", "list_solutions", "log_work"])
    expect(names.size).toBe(enabledToolNames(resolveModules("consulting").enabled).size)
  })

  it("serves the Fatture in Cloud and recurring cost tools only with Accounting, all but the list behind the write scope", () => {
    const writes = ["create_in_fatture_in_cloud", "send_to_sdi", "refresh_sdi_status", "add_recurring_cost", "update_recurring_cost"]
    const six = [...writes, "list_recurring_costs"]
    expect(six.filter((t) => served("consulting,accounting").includes(t))).toEqual(six)
    expect(six.filter((t) => served("finance,consulting").includes(t))).toEqual([])
    expect(six.filter((t) => WRITE_TOOL_NAMES.has(t))).toEqual(writes)
  })

  it("leaves out the rent tools when Rent is not listed, and keeps Accounting's", () => {
    const names = new Set(served("consulting,accounting"))
    expect(rentTools.filter((t) => names.has(t))).toEqual([])
    expect(["add_movement", "list_invoices", "get_quarters"].filter((t) => names.has(t))).toEqual(["add_movement", "list_invoices", "get_quarters"])
  })

  it("keeps the rent descriptions to names and at most three owner phrasings; only get_tenant speaks of a tax ID", () => {
    const rent = descriptions(registerRentTools)
    for (const [tool, text] of Object.entries(rent)) expect((text.match(/«/g) ?? []).length, tool).toBeLessThanOrEqual(3)
    expect(rent.get_rent).toContain("no tax ID and no address")
    expect(rent.get_tenant).toContain("The only tool that returns a tax ID or an address")
    for (const t of ["update_tenant", "update_lease"]) expect(rent[t]).toContain("confirm: true")
  })
})

describe("the bank fee Mark Paid booked, found by its description", () => {
  const fee = (id: string, description: string, category = "bank_fees") => ({ id, description, category }) as CompanyExpense
  const invoice = { id: "i1", number: "14/2026", amount: 100 } as Invoice
  it.each([
    ["English, saved by the MCP or the English app", "Bank fee on invoice 14/2026"],
    ["Italian, saved by the Italian app", "Commissione su incasso fattura 14/2026"],
    ["English, one of several invoices", "Bank fee on invoice 13/2026, 14/2026"],
    ["Italian, one of several invoices", "Commissione su incasso fattura 13/2026, 14/2026"],
  ])("finds it: %s", (_, description) => {
    expect(bankFeeOn([fee("a", "Other"), fee("b", description)], invoice)?.id).toBe("b")
  })

  it.each([
    ["another invoice, English", fee("a", "Bank fee on invoice 140/2026")],
    ["another invoice, Italian", fee("a", "Commissione su incasso fattura 140/2026")],
    ["another category", fee("a", "Commissione su incasso fattura 14/2026", "other")],
  ])("leaves out %s", (_, e) => {
    expect(bankFeeOn([e], invoice)).toBeUndefined()
  })

  it("finds the fee by its fixed id whatever it says", () => {
    expect(bankFeeOn([fee("bank-fee-i1", "Anything")], invoice)?.id).toBe("bank-fee-i1")
  })
})

describe("a description still reading as its type's default follows the type, whatever language saved it", () => {
  const accounts = [{ id: "a", name: "Main Bank" }, { id: "b", name: "Second Bank" }] as CompanyAccount[]
  const movement = (description: string, extra: Partial<CompanyMovement> = {}) =>
    ({ kind: "transfer", direction: "out", accountId: "a", toAccountId: "b", description, ...extra }) as CompanyMovement
  it.each([
    ["English transfer", movement("Transfer to Second Bank"), true],
    ["Italian transfer", movement("Giroconto da Main Bank a Second Bank"), true],
    ["typed transfer", movement("Rent top-up"), false],
    ["Italian transfer naming other accounts", movement("Giroconto da Main Bank a Third Bank"), false],
    ["English VAT", movement("VAT (F24)", { kind: "vat" }), true],
    ["Italian VAT", movement("IVA (F24)", { kind: "vat" }), true],
    ["Italian VAT of the other direction", movement("Rimborso IVA", { kind: "vat" }), false],
  ])("a movement: %s", (_, m, follows) => {
    expect(isDefaultMovement(m, accounts)).toBe(follows)
  })

  it.each([
    ["Shareholder Loan", "to_company", true],
    ["Shareholder loan", "to_company", true],
    ["Finanziamento soci", "to_company", true],
    ["Rimborso finanziamento soci", "from_company", true],
    ["Finanziamento soci", "from_company", false],
    ["Bridge for the audit", "to_company", false],
  ])("a loan: %s (%s)", (description, direction, follows) => {
    expect(isDefaultLoanOf({ description, direction } as CompanyLoan)).toBe(follows)
  })
})
