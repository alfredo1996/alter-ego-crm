// @vitest-environment node
/**
 * create_in_fatture_in_cloud, send_to_sdi and refresh_sdi_status on the mock backend. Fatture in Cloud is a
 * `fetch` stub, never called: what matters is what was posted to it.
 */
import { getAppLanguage, setAppLanguage } from "@alter-ego/kernel/locale"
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
/** A preview, then its own arguments back: how a confirm is made. A preview that stops is the answer. */
async function twice(preview: ReturnType<typeof call>) {
  const first = await preview
  const args = first.payload.arguments as Record<string, unknown> | undefined
  return args ? call("total" in args && "date" in args ? "create_in_fatture_in_cloud" : "send_to_sdi", args) : first
}
const createNow = (input: Record<string, unknown> = {}) => twice(create(input))
const sendNow = (input: Record<string, unknown> = {}) => twice(send(input))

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
  /** By document id, the error status a read of it answers. */
  broken: {} as Record<string, number>,
  reads: [] as string[],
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
      // The net of the lines it was posted, as the real one computes.
      const net = (body.data.items_list as { net_price: number }[]).reduce((sum, i) => sum + Math.round(i.net_price * 100), 0) / 100
      const made = { id: 901, number: 15, numeration: "", amount_net: net, amount_vat: 22, ei_status: null, date: body.data.date, ei_data: body.data.ei_data }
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
  const id = path.split("/")[1]
  if (path.startsWith("issued_documents/")) fic.reads.push(id)
  if (fic.broken[id]) return json({ error: { message: "Broken" } }, fic.broken[id])
  const own = fic.documents[id]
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
  fic.documents["901"] = { id: 901, number: 15, numeration: "", amount_net: 100, amount_vat: 22, ei_status: null, date: "2026-12-31", ...over }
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
    broken: {},
    reads: [],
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
    expect(preview.payload.arguments).toEqual({ invoice: invoiceId, date: "2026-12-31", language: "it", lines: ["Servizi di consulenza, dicembre 2026"], vatTypeId: 0, paymentMethod: 4, paymentAccount: 7, amounts: [100], total: 122, confirm: true })
    expect(fic.posts).toEqual([])

    const done = await call("create_in_fatture_in_cloud", preview.payload.arguments as Record<string, unknown>)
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

    expect(look.payload.arguments).toEqual({ invoice: invoiceId, total: 122, confirm: true })
    const sent = await call("send_to_sdi", look.payload.arguments as Record<string, unknown>)
    expect(sent.said).toContain("Sent 15 to SDI")
    expect(sends()).toHaveLength(1)
    expect((await invoice()).fic?.sentAt).toBeInstanceOf(Date)
  })

  it("posts the body the page's route posts for the same invoice", async () => {
    await createNow({ lines: ["Consulting"] })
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
    ["corrects on an invoice", () => undefined, { corrects: "14/2026" }, ["for a credit note"]],
    ["a wrong count of lines", () => undefined, { lines: ["One", "Two"] }, ["1 line", '"Servizi di consulenza, dicembre 2026" €100.00']],
    ["a VAT type that isn't there", () => undefined, { vatTypeId: 99 }, ["id 0, 22%", "id 9, 0%, Reverse charge"]],
    ["no default method among two", () => fic.methods.splice(0, 1, { id: 4, name: "Bank transfer" }, { id: 8, name: "Cash" }), {}, ["paymentMethod", "Bank transfer (id 4)", "Cash (id 8)"]],
    ["no default account among two", () => fic.accounts.splice(0, 1, { id: 2, name: "Savings" }, { id: 3, name: "Current" }), {}, ["paymentAccount", "Savings (id 2)", "Current (id 3)"]],
    ["a method that isn't there", () => undefined, { paymentMethod: "Cheque" }, ["Cheque", "Bank transfer (id 4)"]],
  ]

  it.each(cases)("%s", async (_, arrange, input, words) => {
    await arrange()
    const reply = await create(input)
    expect(reply.isError).toBe(true)
    for (const w of words) expect(reply.said).toContain(w)
    expect(fic.posts).toEqual([])
  })

  it("asks for the VAT type of a 0% invoice, listing the 0% ones", async () => {
    await db().updateInvoice("owner", invoiceId, { vat: 0 })
    const reply = await create()
    expect(reply.said).toContain("id 9, 0%, Reverse charge")
    expect(reply.said).not.toContain("id 0, 22%")
    expect(fic.posts).toEqual([])
    expect((await create({ vatTypeId: 9 })).said).toContain("VAT 0%, Reverse charge (vatTypeId 9)")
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
    const done = await createNow()
    expect(done.said).toContain("checks did not pass: Validation XML; CAP missing")
    expect(done.said).toContain("€22.00 here, €21.00 in Fatture in Cloud")
  })

  it("says both differences once created, net first, and that the send is held", async () => {
    created({ amount_net: 150, amount_vat: 33 })
    expect((await createNow()).said).toContain(`${NET_DIFFERS} VAT differs: €22.00 here, €33.00 in Fatture in Cloud. Correct it there before sending. The send is held until it is corrected there.`)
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
    await createNow({ language })
    expect(items().map((i) => [i.name, i.net_price])).toEqual([
      [`${words}Portal`, 33.33],
      [`${words}Graph`, 66.67],
    ])
  })

  it("keeps the owner's words, in order, with the app's amounts", async () => {
    await createNow({ lines: ["  Phase one ", "Phase two"] })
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
    const which = await credit()
    expect(which.isError).toBe(true)
    for (const w of ["14/2026", "Dec 2026", "€122.00", "13/2026", "€36.60", "corrects"]) expect(which.said).toContain(w)
    const date = await credit({ corrects: "13/2026" })
    expect(date.said).toContain("correctsDate")
    expect(fic.posts).toEqual([])
    await twice(credit({ corrects: "13/2026", correctsDate: "2026-12-05" }))
    expect(posted()).toMatchObject({ type: "credit_note", ei_data: { invoice_number: "13/2026", invoice_date: "2026-12-05" } })
  })

  it("refuses an invoice dated after it, and one never issued", async () => {
    const late = await credit({ correctsDate: "2027-01-05" })
    expect(late.said).toContain("can't be dated after the credit note")
    await link()
    created({ ei_status: "discarded" })
    const never = await credit()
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

const NET_DIFFERS = "Net differs: €100.00 here, €150.00 in Fatture in Cloud. Correct it there before sending."

describe("what send holds", () => {
  const cases: [string, () => unknown, string[]][] = [
    ["not created", () => undefined, ["create_in_fatture_in_cloud"]],
    ["already sent", () => link({ sentAt: new Date("2026-12-31T10:00:00Z") }), ["Sent to SDI on 31 Dec 2026", "Nothing was sent now"]],
    ["noticed as sent", async () => (await link(), created({ ei_status: "sent" })), ["had already sent it", "Nothing was sent now"]],
    ["another company", () => link({ companyId: 2 }), ["another Fatture in Cloud company"]],
    ["gone there", () => link(), ["deleted in Fatture in Cloud"]],
    ["another VAT", async () => (await link(), created({ amount_vat: 21 })), ["€22.00 here, €21.00"]],
    ["another net", async () => (await link(), created({ amount_net: 150 })), [NET_DIFFERS]],
  ]

  it.each(cases)("%s", async (_, arrange, words) => {
    await arrange()
    const reply = await send({ invoice: invoiceId, total: 122, confirm: true })
    for (const w of words) expect(reply.said).toContain(w)
    expect(fic.posts).toEqual([])
  })

  it("gives both nets on the preview too, and sends nothing", async () => {
    await link()
    created({ amount_net: 150 })
    expect((await send()).said).toContain(`${NET_DIFFERS} Nothing was sent.`)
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
    const reply = await send({ invoice: note.id, total: 122, confirm: true })
    expect(reply.isError).toBe(true)
    for (const w of words) expect(reply.said).toContain(w)
    expect(fic.posts).toEqual([])
  })

  it("gives every message when SDI's checks refuse it", async () => {
    await link()
    created()
    fic.sendAnswer = [422, { error: { message: "Validation XML", validation_result: ["CAP missing"] } }]
    const reply = await sendNow()
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("Validation XML; CAP missing")
    expect((await invoice()).fic?.sentAt).toBeNull()
  })

  it("says it went when the app couldn't record it", async () => {
    await link()
    created()
    vi.spyOn(db(), "setInvoiceFic").mockRejectedValue(new Error("down"))
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const reply = await sendNow()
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
    const reply = await createNow()
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("may have been created")
    expect(reply.said).toContain("Don't call this again")
    expect(reply.said).not.toMatch(/try again/i)
  })

  it("on send may have gone", async () => {
    await link()
    created()
    fic.sendAnswer = null
    const reply = await sendNow()
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("may have gone to SDI")
    expect(reply.said).toContain("refresh_sdi_status")
    expect(reply.said).not.toMatch(/try again/i)
  })
})

describe("two at once", () => {
  it("make one document, and a failure lets the next one through", async () => {
    const args = (await create()).payload.arguments as Record<string, unknown>
    const [first, second] = await Promise.all([call("create_in_fatture_in_cloud", args), call("create_in_fatture_in_cloud", args)])
    expect([first.isError, second.isError]).toEqual([false, true])
    expect(second.said).toContain("being created now")
    // F1: a refused retry is not sent to refresh, which can't know.
    expect(second.said).toContain("look in Fatture in Cloud before creating it again")
    expect(second.said).not.toContain("refresh_sdi_status")
    expect(fic.posts.filter((p) => p.path === "issued_documents")).toHaveLength(1)

    await db().updateInvoice("owner", invoiceId, { number: "14/2026" })
    await db().setInvoiceFic("owner", invoiceId, null)
    fic.createAnswer = [422, { error: { message: "Missing CAP" } }]
    expect((await createNow()).said).toBe("Missing CAP. Nothing was created.")
    fic.createAnswer = undefined
    expect((await createNow()).isError).toBe(false)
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
    ["not linked", () => undefined, "has no Fatture in Cloud document linked"],
    ["created and not sent", async () => (await link(), created()), "doesn't show it as sent: Not sent"],
    ["changed there", async () => (await link(), created({ amount_net: 150 })), "Net differs: €100.00 here, €150.00 in Fatture in Cloud."],
    ["read a moment ago", () => link({ sentAt: new Date("2026-12-31T10:00:00Z"), sdi: sdi("pending", new Date()) }), "Waiting for SDI"],
  ])("says where one %s stands", async (_, arrange, words) => {
    await arrange()
    expect((await refresh({ invoice: "14/2026" })).said).toContain(words)
    expect(fic.posts).toEqual([])
  })
})

describe("a confirm does what was previewed, or nothing", () => {
  const confirm = (args: Record<string, unknown>) => call("create_in_fatture_in_cloud", args)
  const preview = async () => (await create()).payload.arguments as Record<string, unknown>

  it.each([
    ["create", "create_in_fatture_in_cloud"],
    ["send", "send_to_sdi"],
  ])("takes the id on %s, never a number: a renumbered 14 is not matched to another", async (_, tool) => {
    await db().createInvoice("owner", { clientId, number: "14/2025", yearMonth: "2025-12", amount: 100, vat: 22 })
    await db().updateInvoice("owner", invoiceId, { number: "15" })
    const reply = await call(tool, { invoice: "14", confirm: true })
    expect(reply.isError).toBe(true)
    expect(reply.said).toContain("Preview first: call without confirm, then repeat the arguments it returns")
    expect(fic.requests).toBe(0)
  })

  it.each(["date", "language", "lines", "vatTypeId", "paymentMethod", "paymentAccount", "amounts", "total"])("is refused without %s", async (argument) => {
    const reply = await confirm({ ...(await preview()), [argument]: undefined })
    expect(reply.said).toContain("Preview first")
    expect(fic.posts).toEqual([])
  })

  it("is refused without the total on a send", async () => {
    await link()
    created()
    expect((await send({ invoice: invoiceId, confirm: true })).said).toContain("Preview first")
    expect(sends()).toEqual([])
  })

  it.each([
    ["the amount", () => db().updateInvoice("owner", invoiceId, { amount: 200, vat: 44 }), ["€200.00", "€244.00"]],
    ["the VAT", () => db().updateInvoice("owner", invoiceId, { vat: 21 }), ["€100.00", "€121.00"]],
  ])("is refused when %s changed since the preview", async (_, change, words) => {
    const args = await preview()
    await change()
    const reply = await confirm(args)
    expect(reply.said).toContain("Changed since the preview")
    for (const w of words) expect(reply.said).toContain(w)
    expect(fic.posts).toEqual([])
  })

  it("is refused when hours logged since changed the split", async () => {
    const contracts: string[] = []
    for (const name of ["Portal", "Graph"]) {
      const contract = await db().createEngagement("owner", { clientId, name, dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 10, startMonth: "2026-12" } as never)
      await db().setTimecard("owner", { engagementId: contract.id, date: "2026-12-03", hours: 8 } as never)
      contracts.push(contract.id)
    }
    const args = await preview()
    await db().setTimecard("owner", { engagementId: contracts[1], date: "2026-12-04", hours: 8 } as never)
    const reply = await confirm(args)
    expect(reply.said).toContain("Changed since the preview")
    expect(reply.said).toContain("€33.33")
    expect(reply.said).toContain("€66.67")
    expect(fic.posts).toEqual([])
  })

  it("is refused on a send whose total changed", async () => {
    await link()
    created()
    const args = (await send()).payload.arguments as Record<string, unknown>
    await db().updateInvoice("owner", invoiceId, { amount: 200, vat: 44 })
    const reply = await call("send_to_sdi", args)
    expect(reply.said).toContain("Changed since the preview")
    expect(reply.said).toContain("€244.00")
    expect(sends()).toEqual([])
  })

  it("gives the lines and the total once created", async () => {
    const done = await createNow()
    expect(done.said).toContain('1. "Servizi di consulenza, dicembre 2026" €100.00')
    expect(done.said).toContain("Total with VAT €122.00")
  })
})

describe("what the replies say and leave unsaid", () => {
  it.each([
    ["failed checks", () => (fic.dryRun = [422, { error: { message: "CAP missing" } }])],
    ["a VAT difference", () => created({ amount_vat: 21 })],
  ])("does not offer the send after %s", async (_, arrange) => {
    arrange()
    expect((await createNow()).said).not.toContain("send_to_sdi is the next step")
  })

  it("does not offer the send without a reference, and says it", async () => {
    const note = await db().createInvoice("owner", { clientId, number: "R1", yearMonth: "2026-12", amount: -100, vat: -22 })
    created({ amount_vat: 22, ei_data: {} })
    const done = await createNow({ invoice: note.id, correctsDate: "2026-12-05" })
    expect(done.said).toContain("doesn't say which invoice it corrects")
    expect(done.said).not.toContain("send_to_sdi is the next step")
  })

  it("shows the VAT type's description and nature, the number that will change, and no false warning", async () => {
    fic.vatTypes.push({ id: 11, value: 0, description: "Non imponibile", ei_type: "3.5" }, { id: 12, value: 0, description: "Non imponibile", ei_type: "3.1" })
    const { said } = await create({ vatTypeId: 11 })
    expect(said).toContain("VAT 0%, Non imponibile, N3.5 (vatTypeId 11)")
    expect(said).toContain("Fatture in Cloud gives it its own number, and the app's 14/2026 becomes that.")
    expect((await create({ vatTypeId: 99 })).said).toContain("id 12, 0%, Non imponibile, N3.1")
    const plain = (await create()).said
    for (const w of ["marked paid", "will be held", "larger than", "doesn't name invoice"]) expect(plain).not.toContain(w)
  })

  it("says the owner's words leave out the number they correct, and shows it on the send", async () => {
    const note = await db().createInvoice("owner", { clientId, number: "R1", yearMonth: "2026-12", amount: -40, vat: -8.8 })
    await link({ sentAt: new Date("2026-12-10T10:00:00Z") })
    created({ date: "2026-12-10", ei_status: "sent" })
    const preview = await create({ invoice: note.id, lines: ["Discount"], correctsDate: "2026-11-01" })
    expect(preview.said).toContain("This line doesn't name invoice 15.")
    // The document's own date wins over a typed one.
    expect(preview.said).toContain("Corrects invoice 15 of 2026-12-10")
    expect(preview.payload.arguments).toMatchObject({ correctsDate: "2026-12-10" })
    expect(preview.said).not.toContain("larger than")
    expect((await create({ invoice: note.id, lines: ["On 15"] })).said).not.toContain("doesn't name invoice")
    fic.documents["901"] = null
    await link({ documentId: 902, corrects: invoiceId }, note.id)
    await db().setInvoiceFic("owner", invoiceId, null)
    fic.documents["902"] = { id: 902, number: 16, amount_net: 40, amount_vat: 8.8, ei_status: null, ei_data: { invoice_number: "15", invoice_date: "2026-12-10" } }
    expect((await send({ invoice: note.id })).said).toContain("It corrects invoice 15 of 2026-12-10.")
  })

  it.each([{ corrects: "14/2026" }, { correctsDate: "2026-12-05" }])("refuses %o on an invoice", async (input) => {
    expect((await create(input)).said).toContain("for a credit note")
  })

  it("leaves the kernel's language as it was", async () => {
    await create({ language: "it" })
    expect(getAppLanguage()).toBe("en")
  })

  it("takes the default method and its default account among two", async () => {
    fic.methods.splice(0, 1, { id: 4, name: "Bank transfer" }, { id: 8, name: "Cash", is_default: true, default_payment_account: { id: 3 } })
    fic.accounts.push({ id: 3, name: "Petty Cash" })
    expect((await create()).said).toContain("Cash to Petty Cash")
  })

  it("marks previews in the audit, and only those", async () => {
    const audit = vi.spyOn(db(), "addAuditEntry")
    await createNow()
    await sendNow({ invoice: invoiceId })
    expect(audit.mock.calls.map(([, e]) => [e.tool, e.preview ?? false])).toEqual([
      ["create_in_fatture_in_cloud", true],
      ["create_in_fatture_in_cloud", false],
      ["send_to_sdi", true],
      ["send_to_sdi", false],
    ])
  })

  it("names the document and its number when the link could not be stored", async () => {
    const args = (await create()).payload.arguments as Record<string, unknown>
    vi.spyOn(db(), "setInvoiceFic").mockRejectedValue(new Error("down"))
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const reply = await call("create_in_fatture_in_cloud", args)
    expect(reply.said).toContain("as number 15")
    expect(reply.said).toContain("document 901")
  })

  it.each([
    ["create", () => undefined, () => create(), "Nothing was created."],
    ["send", () => link(), () => send(), "Nothing was sent."],
  ])("says nothing happened when a read before the %s fails", async (_, arrange, run, words) => {
    await arrange()
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: { message: "Bad" } }, 400)))
    expect((await run()).said).toBe(`Bad. ${words}`)
  })

  it.each([
    ["in flight", async () => (await Promise.all([sendNow(), sendNow()]))[1]],
    ["no answer", async () => ((fic.sendAnswer = null), sendNow())],
  ])("does not promise that refresh settles a send: %s", async (_, run) => {
    await link()
    created()
    const { said } = await run()
    expect(said).toContain("check")
    expect(said).not.toMatch(/says whether it (did|went)/)
  })
})

describe("refresh, the rest", () => {
  const sdi = (status: string, reason: string | null = null, code: string | null = null, checkedAt = new Date(Date.now() - 3_600_000)) => ({ status, reason, code, date: null, checkedAt })
  const sent = async (number: string, documentId: number, daysAgo: number, status = "pending", reason: string | null = null) => {
    const row = await db().createInvoice("owner", { clientId, number, yearMonth: "2026-12", amount: 10, vat: 0 })
    await link({ documentId, sentAt: new Date(Date.now() - daysAgo * 86_400_000), sdi: sdi(status, reason, reason && "00305") }, row.id)
    fic.documents[documentId] = { id: documentId, number: documentId, ei_status: status }
    return row.id
  }

  it.each([
    ["unchanged", () => sent("A", 1, 1, "discarded", "Invalid VAT number")],
    ["noticed", async () => (await link({ documentId: 1 }), await db().updateInvoice("owner", invoiceId, { number: "A" }), (fic.documents["1"] = { id: 1, number: 1, ei_status: "discarded" }))],
  ])("gives SDI's reason and code for one %s", async (_, arrange) => {
    await arrange()
    expect((await refresh({ invoice: "A" })).said).toContain("(code 00305: Invalid VAT number)")
  })

  it.each([
    ["error", "Error"],
    ["missing", "Invoice missing"],
  ])("says what Fatture in Cloud shows of one not sent: %s", async (status, words) => {
    await link()
    created({ ei_status: status })
    const { said } = await refresh({ invoice: "14/2026" })
    expect(said).toContain(`Fatture in Cloud doesn't show it as sent: ${words}`)
    expect(said).toContain("If a send just got no answer, check there before sending again.")
  })

  it("tells what it wrote before a failure stopped it, and audits it", async () => {
    const audit = vi.spyOn(db(), "addAuditEntry")
    const a = await sent("A", 1, 1)
    await sent("B", 2, 2)
    fic.documents["1"] = { id: 1, number: 1, ei_status: "accepted" }
    fic.broken["2"] = 429
    const { said, isError } = await refresh()
    expect(isError).toBe(false)
    expect(said).toContain("A: Waiting for SDI → Accepted by the customer")
    expect(said).toContain("limiting requests")
    expect(audit.mock.calls[0][1].documentIds).toEqual([a])
  })

  it.each([
    ["first, stopping there", 429, "limiting requests"],
    ["alone among others", 400, "Broken"],
  ])("says the asked one couldn't be read, %s", async (_, status, words) => {
    await sent("A", 1, 1)
    await sent("Old", 2, 9)
    fic.broken["2"] = status
    const reply = await refresh({ invoice: "Old" })
    expect(fic.reads[0]).toBe("2")
    expect(reply.said).toContain("Old: couldn't be read")
    expect(reply.said).toContain(words)
  })

  it("counts the ones it couldn't read", async () => {
    await sent("A", 1, 1)
    await sent("B", 2, 2)
    fic.broken["2"] = 400
    expect((await refresh()).said).toContain("1 couldn't be read.")
  })
})
