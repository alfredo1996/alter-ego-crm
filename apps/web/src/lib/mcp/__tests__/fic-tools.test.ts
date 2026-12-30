// @vitest-environment node
/**
 * create_in_fatture_in_cloud, send_to_sdi and refresh_sdi_status on the mock backend. Fatture in Cloud is a
 * `fetch` stub, never called: what matters is what was posted to it.
 */
import { setAppLanguage } from "@alter-ego/kernel/locale"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { POST as createRoute } from "@/app/api/fic/invoices/[id]/create/route"
import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"
import { ficSend } from "@/lib/fic/actions"
import { registerFicTools } from "@/lib/mcp/tools/fic"
import { type z } from "@/lib/zod"

import type { McpServer } from "@modelcontextprotocol/server"


vi.mock("@/lib/firebase-admin-client", () => ({ getAdminAuth: () => ({ verifyIdToken: async () => ({ uid: "owner" }) }) }))
vi.mock("@/lib/owner-uid", () => ({ isOwner: (uid: string) => uid === "owner" }))

type Run = (input: unknown, ctx: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>
const registered = new Map<string, { schema: z.ZodType; run: Run }>()
registerFicTools({
  registerTool: (name: string, config: { inputSchema: z.ZodType }, run: Run) => void registered.set(name, { schema: config.inputSchema, run }),
} as unknown as McpServer)

async function call(name: string, input: Record<string, unknown>, userId = "owner") {
  const tool = registered.get(name)!
  const result = await tool.run(tool.schema.parse(input), { http: { authInfo: { clientId: "test-client", extra: { userId } } } })
  const payload = JSON.parse(result.content[0].text)
  return { isError: result.isError === true, payload, said: String(result.isError ? payload.error : payload.summary) }
}
const create = (input: Record<string, unknown> = {}) => call("create_in_fatture_in_cloud", { invoice: "14/2026", date: "2026-12-31", ...input })
const send = (input: Record<string, unknown> = {}) => call("send_to_sdi", { invoice: "14/2026", ...input })
const refresh = (input: Record<string, unknown> = {}) => call("refresh_sdi_status", input)

type Post = { path: string; body: { data: Record<string, unknown>; options?: { dry_run?: boolean } } }
type Doc = Record<string, unknown>
const fic = {
  clients: [] as Doc[],
  methods: [] as Doc[],
  accounts: [] as Doc[],
  vatTypes: [] as Doc[],
  /** By document id (null: deleted there). 901 is what a create makes. */
  documents: {} as Record<string, Doc | null>,
  dryRun: null as null | [number, unknown],
  /** What the create answers instead: a status and body, or null for no answer. */
  createAnswer: undefined as undefined | [number, unknown] | null,
  sendAnswer: undefined as undefined | [number, unknown] | null,
  posts: [] as Post[],
  requests: 0,
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const answered = (answer: [number, unknown] | null) => {
  if (!answer) throw new TypeError("timed out")
  return json(answer[1], answer[0])
}

async function ficApi(input: string, init: RequestInit = {}): Promise<Response> {
  fic.requests += 1
  const path = new URL(input).pathname.replace("/c/1/", "")
  if (init.method === "POST") {
    const body = JSON.parse(init.body as string)
    fic.posts.push({ path, body })
    if (path === "issued_documents") {
      if (fic.createAnswer !== undefined) return answered(fic.createAnswer)
      const made = { id: 901, number: 15, numeration: "", amount_vat: 22, ei_status: null, date: body.data.date, ei_data: body.data.ei_data }
      fic.documents["901"] = { ...made, ...fic.documents["901"] }
      return json({ data: fic.documents["901"] })
    }
    if (body.options.dry_run) return fic.dryRun ? answered(fic.dryRun) : json({ data: {} })
    return fic.sendAnswer !== undefined ? answered(fic.sendAnswer) : json({ data: {} })
  }
  if (path === "/user/companies") return json({ data: { companies: [{ id: 1, name: "Lumen Data" }] } })
  if (path === "entities/clients") return json({ data: fic.clients })
  if (path === "info/vat_types") return json({ data: fic.vatTypes })
  if (path === "info/payment_methods") return json({ data: fic.methods })
  if (path === "info/payment_accounts") return json({ data: fic.accounts })
  if (path.endsWith("/e_invoice/error_reason")) return json({ data: { reason: "Invalid VAT number", code: "00305", date: "2026-12-16" } })
  const own = fic.documents[path.split("/")[1]]
  if (path.startsWith("issued_documents/")) return own ? json({ data: own }) : json({ error: { message: "Not found" } }, 404)
  throw new Error(`unexpected ${input}`)
}

const db = () => getServerDb()
const sends = () => fic.posts.filter((p) => p.path.endsWith("e_invoice/send") && !p.body.options?.dry_run)
const posted = () => fic.posts.find((p) => p.path === "issued_documents")!.body.data
const items = () => (posted().items_list as { name: string; net_price: number; vat: { id: number } }[])
let clientId: string
let invoiceId: string
const invoice = async (id = invoiceId) => (await db().getInvoices("owner")).find((i) => i.id === id)!
const link = (over: Record<string, unknown> = {}, id = invoiceId) =>
  db().setInvoiceFic("owner", id, { documentId: 901, companyId: 1, createdAt: new Date("2026-12-31T10:00:00Z"), sentAt: null, ...over })
const created = (over: Doc = {}) => {
  fic.documents["901"] = { id: 901, number: 15, numeration: "", amount_vat: 22, ei_status: null, date: "2026-12-31", ...over }
}

beforeEach(async () => {
  __resetMockState()
  Object.assign(fic, {
    clients: [{ id: 54, name: "Nordwind GmbH", vat_number: "01234567890" }],
    methods: [{ id: 4, name: "Bank transfer", is_default: true, default_payment_account: { id: 7 } }],
    accounts: [{ id: 7, name: "Main Account" }],
    vatTypes: [{ id: 0, value: 22, description: "" }, { id: 9, value: 0, description: "Reverse charge" }, { id: 3, value: 10, description: "Reduced" }],
    documents: {},
    dryRun: null,
    createAnswer: undefined,
    sendAnswer: undefined,
    posts: [],
    requests: 0,
  })
  vi.stubGlobal("fetch", vi.fn(ficApi))
  vi.stubEnv("FIC_ACCESS_TOKEN", "a/synthetic-token")
  vi.stubEnv("FIC_COMPANY_ID", "")
  clientId = (await db().createClient("owner", { name: "Nordwind", vatNumber: "IT01234567890" })).id
  invoiceId = (await db().createInvoice("owner", { clientId, number: "14/2026", yearMonth: "2026-12", amount: 100, vat: 22, dueDate: new Date("2027-01-29T23:00:00Z") })).id
})
afterEach(() => {
  setAppLanguage("en")
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("preview, then confirm", () => {
  it("creates and sends only when confirmed, naming the customer, the lines and the total first", async () => {
    const preview = await create()
    expect(preview.isError).toBe(false)
    expect(preview.said).toContain("Preview, nothing created yet")
    expect(preview.said).toContain("Nordwind GmbH (IT01234567890)")
    expect(preview.said).toContain('1. "Servizi di consulenza, dicembre 2026" €100.00')
    expect(preview.said).toContain("VAT 22% (vatTypeId 0)")
    expect(preview.said).toContain("Bank transfer to Main Account")
    expect(preview.said).toContain("Total with VAT €122.00, due 2027-01-30")
    expect(preview.payload.arguments).toEqual({ invoice: invoiceId, date: "2026-12-31", language: "it", lines: ["Servizi di consulenza, dicembre 2026"], vatTypeId: 0, paymentMethod: 4, paymentAccount: 7 })
    expect(fic.posts).toEqual([])

    const done = await create({ confirm: true })
    expect(done.isError).toBe(false)
    expect(done.said).toContain("Created in Fatture in Cloud as number 15")
    expect(done.said).toContain("was 14/2026")
    expect(done.said).toContain("checks passed")
    expect(done.said).toContain("Nothing is at SDI yet")
    expect(done.said).toContain("send_to_sdi")
    expect(fic.posts.map((p) => [p.path, p.body.options?.dry_run])).toEqual([["issued_documents", undefined], ["issued_documents/901/e_invoice/send", true]])

    fic.posts = []
    const look = await send({ invoice: "15" })
    expect(look.said).toContain("Preview, nothing sent yet")
    expect(look.said).toContain("Nordwind")
    expect(look.said).toContain("number 15 of 2026-12-31")
    expect(look.said).toContain("€122.00")
    expect(look.said).toContain("can't be withdrawn")
    expect(fic.posts).toEqual([])

    const sent = await send({ invoice: "15", confirm: true })
    expect(sent.said).toContain("Sent 15 to SDI")
    expect(sends()).toHaveLength(1)
    expect((await invoice()).fic?.sentAt).toBeInstanceOf(Date)
  })

  it("posts the body the page's route posts for the same invoice", async () => {
    await create({ lines: ["Consulting"], confirm: true })
    const fromTool = posted()
    fic.posts = []
    await link()
    await db().setInvoiceFic("owner", invoiceId, null)
    const res = await createRoute(
      new Request("http://localhost/api/fic", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ date: "2026-12-31", lines: [{ name: "Consulting", net: 100 }], vatTypeId: 0, paymentMethodId: 4, paymentAccountId: 7 }) }),
      { params: Promise.resolve({ id: invoiceId }) },
    )
    expect(res.status).toBe(200)
    expect(posted()).toEqual(fromTool)
  })
})

describe("owner only", () => {
  const calls = [
    ["create_in_fatture_in_cloud", { invoice: "14/2026", confirm: true }],
    ["send_to_sdi", { invoice: "14/2026", confirm: true }],
    ["refresh_sdi_status", {}],
  ] as const

  it.each(calls)("%s refuses anyone else before any call", async (tool, input) => {
    const reply = await call(tool, input, "someone-else")
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("Only the owner")
    expect(fic.requests).toBe(0)
  })

  it.each(calls)("%s says there is no token, and asks nothing", async (tool, input) => {
    vi.stubEnv("FIC_ACCESS_TOKEN", "")
    const reply = await call(tool, input)
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("no token")
    expect(fic.requests).toBe(0)
  })

  it("refuses an unknown argument", () => {
    for (const [tool] of calls) expect(registered.get(tool)!.schema.safeParse({ invoice: "14", number: "1" }).success).toBe(false)
  })
})

describe("what create refuses or asks, posting nothing", () => {
  const cases: [string, () => unknown, Record<string, unknown>, string[]][] = [
    ["no client there", () => (fic.clients = []), {}, ["isn't a client in Fatture in Cloud"]],
    ["two clients there", () => fic.clients.push({ id: 55, name: "Nordwind Srl", vat_number: "01234567890" }), {}, ["more than once"]],
    ["already created", () => link(), {}, ["already in Fatture in Cloud"]],
    ["corrects on an invoice", () => undefined, { corrects: "14/2026" }, ["corrects is for a credit note"]],
    ["a wrong count of lines", () => undefined, { lines: ["One", "Two"] }, ["1 line", '"Servizi di consulenza, dicembre 2026" €100.00']],
    ["a VAT type that isn't there", () => undefined, { vatTypeId: 99 }, ["id 0, 22%", "id 9, 0%, Reverse charge"]],
    ["no default method among two", () => fic.methods.splice(0, 1, { id: 4, name: "Bank transfer" }, { id: 8, name: "Cash" }), {}, ["paymentMethod", "Bank transfer (id 4)", "Cash (id 8)"]],
    ["no default account among two", () => fic.accounts.splice(0, 1, { id: 2, name: "Savings" }, { id: 3, name: "Current" }), {}, ["paymentAccount", "Savings (id 2)", "Current (id 3)"]],
    ["a method that isn't there", () => undefined, { paymentMethod: "Cheque" }, ["Cheque", "Bank transfer (id 4)"]],
  ]

  it.each(cases)("%s", async (_, arrange, input, words) => {
    await arrange()
    const reply = await create({ ...input, confirm: true })
    expect(reply.isError).toBe(true)
    for (const w of words) expect(reply.said).toContain(w)
    expect(fic.posts).toEqual([])
  })

  it("asks for the VAT type of a 0% invoice, listing the 0% ones", async () => {
    await db().updateInvoice("owner", invoiceId, { vat: 0 })
    const reply = await create({ confirm: true })
    expect(reply.said).toContain("id 9, 0%, Reverse charge")
    expect(reply.said).not.toContain("id 0, 22%")
    expect(fic.posts).toEqual([])
    expect((await create({ vatTypeId: 9 })).said).toContain("VAT 0% (vatTypeId 9)")
  })

  it("takes a chosen rate, method and account, noting a send that will be held", async () => {
    fic.methods.push({ id: 8, name: "Cash" })
    fic.accounts.push({ id: 3, name: "Petty Cash" })
    const reply = await create({ vatTypeId: 3, paymentMethod: "cash", paymentAccount: "3" })
    expect(reply.said).toContain("Cash to Petty Cash")
    expect(reply.said).toContain("the send will be held")
    expect(reply.payload.arguments).toMatchObject({ vatTypeId: 3, paymentMethod: 8, paymentAccount: 3 })
  })

  it("says first that a paid one was probably issued by hand", async () => {
    await db().updateInvoice("owner", invoiceId, { paidDate: new Date("2026-12-20T00:00:00") })
    expect((await create()).said).toMatch(/^Preview, nothing created yet\. It is marked paid.*second e-invoice/)
  })

  it("says a VAT difference and failed checks once created", async () => {
    created({ amount_vat: 21 })
    fic.dryRun = [422, { error: { message: "Validation XML", validation_result: ["CAP missing"] } }]
    const done = await create({ confirm: true })
    expect(done.said).toContain("checks did not pass: Validation XML; CAP missing")
    expect(done.said).toContain("€22.00 here, €21.00 in Fatture in Cloud")
  })
})

describe("the lines", () => {
  beforeEach(async () => {
    for (const [name, hours] of [["Portal", 8], ["Graph", 16]] as const) {
      const contract = await db().createEngagement("owner", { clientId, name, dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 10, startMonth: "2026-11" } as never)
      await db().setTimecard("owner", { engagementId: contract.id, date: "2026-11-03", hours } as never)
    }
    await db().updateInvoice("owner", invoiceId, { fromMonth: "2026-11" })
  })

  it.each([
    ["it", "en", "Servizi di consulenza, novembre–dicembre 2026: "],
    ["en", "it", "Consulting services, November–December 2026: "],
  ] as const)("split per contract, in %s whatever the kernel speaks (%s)", async (language, kernel, words) => {
    setAppLanguage(kernel)
    await create({ language, confirm: true })
    expect(items().map((i) => [i.name, i.net_price])).toEqual([
      [`${words}Portal`, 33.33],
      [`${words}Graph`, 66.67],
    ])
  })

  it("keeps the owner's words, in order, with the app's amounts", async () => {
    await create({ lines: ["  Phase one ", "Phase two"], confirm: true })
    expect(items().map((i) => [i.name, i.net_price])).toEqual([["Phase one", 33.33], ["Phase two", 66.67]])
  })
})

describe("a credit note", () => {
  let noteId: string
  const credit = (input: Record<string, unknown> = {}) => create({ invoice: "R1", ...input })
  beforeEach(async () => {
    noteId = (await db().createInvoice("owner", { clientId, number: "R1", yearMonth: "2026-12", amount: -40, vat: -8.8 })).id
  })
  const another = () => db().createInvoice("owner", { clientId, number: "13/2026", yearMonth: "2026-12", amount: 30, vat: 6.6 })

  it("takes the only invoice on its months, dated from the document", async () => {
    await link({ sentAt: new Date("2026-12-10T10:00:00Z") })
    created({ date: "2026-12-10", ei_status: "sent" })
    const preview = await credit()
    expect(preview.said).toContain("Corrects invoice 15 of 2026-12-10")
    expect(preview.said).toContain('"Storno sulla fattura 15 del 10 dic 2026: servizi di consulenza, dicembre 2026" €40.00')
    expect(preview.payload.arguments).toMatchObject({ corrects: invoiceId, correctsDate: "2026-12-10" })
    expect(fic.posts).toEqual([])
  })

  it("asks which of several, then for the date the app lacks", async () => {
    await another()
    const which = await credit({ confirm: true })
    expect(which.isError).toBe(true)
    for (const w of ["14/2026", "Dec 2026", "€122.00", "13/2026", "€36.60", "corrects"]) expect(which.said).toContain(w)
    const date = await credit({ corrects: "13/2026", confirm: true })
    expect(date.said).toContain("correctsDate")
    expect(fic.posts).toEqual([])
    await credit({ corrects: "13/2026", correctsDate: "2026-12-05", confirm: true })
    expect(posted()).toMatchObject({ type: "credit_note", ei_data: { invoice_number: "13/2026", invoice_date: "2026-12-05" } })
  })

  it("refuses an invoice dated after it, and one never issued", async () => {
    const late = await credit({ correctsDate: "2027-01-05", confirm: true })
    expect(late.said).toContain("can't be dated after the credit note")
    await link()
    created({ ei_status: "discarded" })
    const never = await credit({ confirm: true })
    expect(never.said).toContain("SDI rejected invoice 15, so there is nothing to credit")
    expect(fic.posts).toEqual([])
  })

  it("warns when it is larger than the invoice, and goes on", async () => {
    await db().updateInvoice("owner", noteId, { amount: -200, vat: -44 })
    const preview = await credit({ correctsDate: "2026-12-05" })
    expect(preview.isError).toBe(false)
    expect(preview.said).toContain("This credit note (€244.00) is larger than invoice 14/2026 (€122.00)")
  })
})

describe("what send holds", () => {
  const cases: [string, () => unknown, string[]][] = [
    ["not created", () => undefined, ["create_in_fatture_in_cloud"]],
    ["already sent", () => link({ sentAt: new Date("2026-12-31T10:00:00Z") }), ["Sent to SDI on 31 Dec 2026", "Nothing was sent now"]],
    ["noticed as sent", async () => (await link(), created({ ei_status: "sent" })), ["had already sent it", "Nothing was sent now"]],
    ["another company", () => link({ companyId: 2 }), ["another Fatture in Cloud company"]],
    ["gone there", () => link(), ["deleted in Fatture in Cloud"]],
    ["another VAT", async () => (await link(), created({ amount_vat: 21 })), ["€22.00 here, €21.00"]],
  ]

  it.each(cases)("%s", async (_, arrange, words) => {
    await arrange()
    const reply = await send({ confirm: true })
    for (const w of words) expect(reply.said).toContain(w)
    expect(fic.posts).toEqual([])
  })

  it.each([
    ["no reference", {}, {}, ["doesn't say which invoice it corrects"]],
    ["nothing to credit", { ei_data: { invoice_number: "15", invoice_date: "2026-12-01" } }, { ei_status: "discarded" }, ["SDI rejected invoice 16, so there is nothing to credit"]],
  ])("a credit note with %s", async (_, document, original, words) => {
    const note = await db().createInvoice("owner", { clientId, number: "R1", yearMonth: "2026-12", amount: -100, vat: -22 })
    await link({ documentId: 902 })
    await link({ corrects: invoiceId }, note.id)
    created(document)
    fic.documents["902"] = { id: 902, number: 16, ...original }
    const reply = await send({ invoice: "R1", confirm: true })
    expect(reply.isError).toBe(true)
    for (const w of words) expect(reply.said).toContain(w)
    expect(fic.posts).toEqual([])
  })

  it("gives every message when SDI's checks refuse it", async () => {
    await link()
    created()
    fic.sendAnswer = [422, { error: { message: "Validation XML", validation_result: ["CAP missing"] } }]
    const reply = await send({ confirm: true })
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("Validation XML; CAP missing")
    expect((await invoice()).fic?.sentAt).toBeNull()
  })

  it("says it went when the app couldn't record it", async () => {
    await link()
    created()
    vi.spyOn(db(), "setInvoiceFic").mockRejectedValue(new Error("down"))
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const reply = await send({ confirm: true })
    expect(reply.said).toContain("Sent to SDI, but the app couldn't record it")
    expect(reply.said).toContain("refresh_sdi_status")
  })
})

describe("no answer", () => {
  it.each([
    ["no answer at all", null],
    ["a server error", [500, {}] as [number, unknown]],
  ])("on create may have created it: %s", async (_, answer) => {
    fic.createAnswer = answer
    const reply = await create({ confirm: true })
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("may have been created")
    expect(reply.said).toContain("Don't call this again")
    expect(reply.said).not.toMatch(/try again/i)
  })

  it("on send may have gone", async () => {
    await link()
    created()
    fic.sendAnswer = null
    const reply = await send({ confirm: true })
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("may have gone to SDI")
    expect(reply.said).toContain("refresh_sdi_status")
    expect(reply.said).not.toMatch(/try again/i)
  })
})

describe("two at once", () => {
  it("make one document, and a failure lets the next one through", async () => {
    const [first, second] = await Promise.all([create({ confirm: true }), create({ confirm: true })])
    expect([first.isError, second.isError]).toEqual([false, true])
    expect(second.said).toContain("being created now")
    expect(fic.posts.filter((p) => p.path === "issued_documents")).toHaveLength(1)

    await db().updateInvoice("owner", invoiceId, { number: "14/2026" })
    await db().setInvoiceFic("owner", invoiceId, null)
    fic.createAnswer = [422, { error: { message: "Missing CAP" } }]
    expect((await create({ confirm: true })).said).toContain("Missing CAP")
    fic.createAnswer = undefined
    expect((await create({ confirm: true })).isError).toBe(false)
  })

  it("send it once", async () => {
    await link()
    created()
    const [first, second] = await Promise.all([ficSend("owner", invoiceId), ficSend("owner", invoiceId)])
    expect([first.state, second.state]).toEqual(["sent", "in_flight"])
    expect(sends()).toHaveLength(1)
  })
})

describe("refresh", () => {
  const sdi = (status: string, checkedAt: Date) => ({ status, reason: null, code: null, date: null, checkedAt })
  const sent = async (number: string, documentId: number, status: string, checkedAt = new Date(Date.now() - 3_600_000)) => {
    const row = await db().createInvoice("owner", { clientId, number, yearMonth: "2026-12", amount: 10, vat: 0 })
    await link({ documentId, sentAt: new Date(Date.now() - 86_400_000), sdi: sdi(status, checkedAt) }, row.id)
    return row.id
  }

  it("says what changed, and counts the rest", async () => {
    await sent("A", 1, "attempt")
    await sent("B", 2, "processing")
    await sent("C", 3, "pending", new Date())
    const gone = await sent("D", 4, "pending")
    Object.assign(fic.documents, { 1: { id: 1, number: 1, ei_status: "discarded" }, 2: { id: 2, number: 2, ei_status: "processing" } })
    const { said, payload } = await refresh()
    expect(said).toContain("2 changed")
    expect(said).toContain("1 read and unchanged")
    expect(said).toContain("1 not asked")
    expect(payload.changed).toContainEqual({ number: "A", from: "Waiting for SDI", to: "Rejected by SDI · fix it in Fatture in Cloud", reason: "Invalid VAT number", code: "00305" })
    expect(payload.changed).toContainEqual({ number: "D", from: "Waiting for SDI", to: "deleted in Fatture in Cloud: back to not sent", reason: null, code: null })
    expect((await invoice(gone)).fic ?? null).toBeNull()
  })

  it("notices an invoice that went without the app", async () => {
    await link()
    created({ ei_status: "sent" })
    const { said } = await refresh({ invoice: "14/2026" })
    expect(said).toContain("had already sent it")
    expect((await invoice()).fic?.sentAt).toBeInstanceOf(Date)
  })

  it.each([
    ["never created", () => undefined, "never created"],
    ["created and not sent", async () => (await link(), created()), "not sent"],
    ["read a moment ago", () => link({ sentAt: new Date("2026-12-31T10:00:00Z"), sdi: sdi("pending", new Date()) }), "Waiting for SDI"],
  ])("says where one %s stands", async (_, arrange, words) => {
    await arrange()
    expect((await refresh({ invoice: "14/2026" })).said).toContain(words)
    expect(fic.posts).toEqual([])
  })
})
