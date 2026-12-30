// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getBackend } from "@/lib/backend"
import { __resetMockState } from "@/lib/backend/mock"
import { getServerDb } from "@/lib/backend/server-db"

import { GET as options } from "../../options/route"
import { POST as refresh } from "../../refresh/route"
import { POST as create } from "../[id]/create/route"
import { GET as read } from "../[id]/route"
import { POST as send } from "../[id]/send/route"

const verifyIdToken = vi.fn()
vi.mock("@/lib/firebase-admin-client", () => ({ getAdminAuth: () => ({ verifyIdToken }) }))
vi.mock("@/lib/owner-uid", () => ({ isOwner: (uid: string) => uid === "owner" }))

/** A stubbed Fatture in Cloud: what it holds, and the writes it received. */
const fic = {
  clients: [] as Record<string, unknown>[],
  vat: 22 as number | null,
  /** The net the document computed; null: its answer has none. */
  net: 100 as number | null,
  /** What else document 901 says of itself. */
  extra: {},
  dryRun: null as null | [number, unknown],
  createStatus: null as null | [number, unknown],
  gone: false,
  companyId: 1,
  eiStatus: "sent",
  reads: [] as string[],
  limited: false,
  /** By document id, what a status read answers instead of `eiStatus`. */
  statusAnswers: {} as Record<string, [number, unknown]>,
  rejection: null as null | [number, unknown],
  /** By document id, the other documents there (null: deleted): a credit note's own is 901, the invoice it corrects another. */
  documents: {} as Record<string, Record<string, unknown> | null>,
  /** The created document keeps no invoice reference. */
  noReference: false,
  /** The `ei_status` on document 901 read whole. */
  live: null as string | null,
  /** What the real send answers instead of a success: a status and its raw body, or null for no answer at all. */
  sendAnswer: undefined as undefined | [number, string] | null,
  posts: [] as { path: string; body: { data: Record<string, unknown>; options?: { dry_run?: boolean; fix_payments?: boolean } } }[],
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
// As the real one, the document keeps the `ei_data` it was posted.
const posted = () => fic.posts.find((p) => p.path === "issued_documents")?.body.data.ei_data
const document = () => ({ data: { id: 901, number: 14, numeration: "", amount_vat: fic.vat, ...(fic.net !== null && { amount_net: fic.net }), ...fic.extra, url: "https://fic.test/doc.pdf", ei_status: fic.live, ...(!fic.noReference && { ei_data: posted() }) } })

async function ficApi(input: string, init: RequestInit = {}): Promise<Response> {
  const { pathname, searchParams } = new URL(input)
  const path = pathname.replace(`/c/${fic.companyId}/`, "")
  if (init.method === "POST") {
    const body = JSON.parse(init.body as string)
    fic.posts.push({ path, body })
    if (path === "issued_documents") {
      if (fic.createStatus) return json(fic.createStatus[1], fic.createStatus[0])
      // As the real API: the instalments add up to the document's own total, unless it may fix the last one.
      const { items_list, payments_list } = body.data as { items_list: { net_price: number }[]; payments_list: { amount: number }[] }
      const total = items_list.reduce((sum, i) => sum + i.net_price, fic.vat ?? 0)
      const paid = payments_list.reduce((sum, p) => sum + p.amount, 0)
      if (Math.abs(total - paid) > 0.001 && !body.options?.fix_payments) return json({ error: { message: "Payments don't match the total" } }, 422)
      return json(document())
    }
    if (!body.options?.dry_run && fic.sendAnswer !== undefined) {
      if (!fic.sendAnswer) throw new TypeError("timed out")
      return new Response(fic.sendAnswer[1], { status: fic.sendAnswer[0] })
    }
    if (body.options?.dry_run && fic.dryRun) return json(fic.dryRun[1], fic.dryRun[0])
    return json({ data: { name: "IT_1.xml", date: "2026-12-31" } })
  }
  if (path === "/user/companies") return json({ data: { companies: [{ id: fic.companyId, name: "Lumen Data" }] } })
  if (path === "entities/clients") return json({ data: searchParams.get("q")?.includes("'01234567890'") ? fic.clients : [] })
  if (path === "info/vat_types") return json({ data: [{ id: 0, value: 22, description: "", ei_type: null }, { id: 5, value: 4, is_disabled: true }, { id: 6, value: 10, e_invoice: false }] })
  if (path === "info/payment_methods") return json({ data: [{ id: 4, name: "Bank transfer", is_default: true, ei_payment_method: "MP05", default_payment_account: { id: 7 } }] })
  if (path === "info/payment_accounts") return json({ data: [{ id: 7, name: "Main Account" }] })
  if (path.endsWith("/e_invoice/error_reason")) {
    fic.reads.push(path)
    if (fic.rejection) return json(fic.rejection[1], fic.rejection[0])
    return json({ data: { reason: "Invalid VAT number", code: "00305", date: "2026-12-16T10:30:00+01:00" } })
  }
  if (path.startsWith("issued_documents/") && searchParams.get("fields") === "ei_status") {
    fic.reads.push(path)
    const own = fic.statusAnswers[path.split("/")[1]]
    if (own) return new Response(JSON.stringify(own[1]), { status: own[0], headers: own[0] === 429 ? { "retry-after": "120" } : {} })
    if (fic.limited) return new Response("{}", { status: 429, headers: { "retry-after": "120" } })
    return fic.gone ? json({ error: { message: "Not found" } }, 404) : json({ data: { id: 901, ei_status: fic.eiStatus } })
  }
  const own = fic.documents[path.split("/")[1]]
  if (path.startsWith("issued_documents/") && own !== undefined) return own ? json({ data: own }) : json({ error: { message: "Not found" } }, 404)
  if (path === "issued_documents/901") return fic.gone ? json({ error: { message: "Not found" } }, 404) : json(document())
  throw new Error(`unexpected ${input}`)
}

const userId = "owner"
let invoiceId: string
const db = () => getBackend().db

beforeEach(async () => {
  __resetMockState()
  Object.assign(fic, { clients: [{ id: 54, name: "Nordwind", vat_number: "01234567890", ei_code: "ABC1234" }], vat: 22, net: 100, extra: {}, dryRun: null, createStatus: null, gone: false, companyId: 1, posts: [], eiStatus: "sent", reads: [], limited: false, statusAnswers: {}, rejection: null, documents: {}, noReference: false, live: null, sendAnswer: undefined })
  verifyIdToken.mockReset().mockResolvedValue({ uid: userId })
  vi.stubGlobal("fetch", vi.fn(ficApi))
  vi.stubEnv("FIC_ACCESS_TOKEN", "a/synthetic-token")
  vi.stubEnv("FIC_COMPANY_ID", "")
  const client = await db().createClient(userId, { name: "Nordwind", vatNumber: "IT01234567890" })
  invoiceId = (await db().createInvoice(userId, { clientId: client.id, number: "14/2026", yearMonth: "2026-12", amount: 100, vat: 22, dueDate: new Date("2027-01-29T23:00:00.000Z") })).id
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const review = { date: "2026-12-31", lines: [{ name: "Consulting", net: 100 }], vatTypeId: 0, paymentMethodId: 4, paymentAccountId: 7 }
const params = (id: string) => ({ params: Promise.resolve({ id }) })
const request = (body?: unknown) =>
  new Request("http://localhost/api/fic", { method: body ? "POST" : "GET", headers: { authorization: "Bearer t" }, ...(body ? { body: JSON.stringify(body) } : {}) })
const answer = async (res: Response) => ({ status: res.status, ...(await res.json()) })
const doCreate = async (body: unknown = review, id = invoiceId) => answer(await create(request(body), params(id)))
const doSend = async () => answer(await send(request({}), params(invoiceId)))
const doRead = async () => answer(await read(request(), params(invoiceId)))
const stored = async () => (await getServerDb().getInvoices(userId)).find((i) => i.id === invoiceId)!
const sends = () => fic.posts.filter((p) => p.path.endsWith("e_invoice/send"))

describe("the Fatture in Cloud invoice routes", () => {
  it("answer 403 to anyone but the owner, calling nothing", async () => {
    verifyIdToken.mockResolvedValue({ uid: "someone-else" })
    const answers = [
      await options(new Request(`http://localhost/api/fic/options?invoice=${invoiceId}`, { headers: { authorization: "Bearer t" } })),
      await create(request(review), params(invoiceId)),
      await send(request({}), params(invoiceId)),
      await read(request(), params(invoiceId)),
      await refresh(request({})),
    ]
    expect(answers.map((r) => r.status)).toEqual([403, 403, 403, 403, 403])
    expect(fetch).not.toHaveBeenCalled()
  })

  it("list the client found by VAT number and what the review picks from", async () => {
    const res = await answer(await options(new Request(`http://localhost/api/fic/options?invoice=${invoiceId}`, { headers: { authorization: "Bearer t" } })))
    expect(res).toEqual({
      status: 200,
      state: "ready",
      client: { name: "Nordwind", vatNumber: "IT01234567890" },
      vatTypes: [{ id: 0, value: 22, description: "", eiType: null }],
      methods: [{ id: 4, name: "Bank transfer", isDefault: true, defaultAccountId: 7 }],
      accounts: [{ id: 7, name: "Main Account" }],
    })
  })

  it("say the client is missing and write nothing", async () => {
    fic.clients = []
    expect(await doCreate()).toEqual({ status: 200, state: "client_missing", name: "Nordwind", vatNumber: "IT01234567890" })
    expect(fic.posts).toEqual([])
    expect((await stored()).fic ?? null).toBeNull()
  })

  it("create without a number, write back the one given, and run the checks only", async () => {
    const res = await doCreate()
    expect(res).toMatchObject({ status: 200, state: "created", number: "14", url: "https://fic.test/doc.pdf", checks: { passed: true, messages: [] }, amountMismatch: [] })
    expect(fic.posts[0].body.data).not.toHaveProperty("number")
    expect(fic.posts[0].body.data).toMatchObject({
      entity: { id: 54, name: "Nordwind", ei_code: "ABC1234" },
      // The invoice's due date, as the day it is in Rome.
      payments_list: [{ amount: 122, due_date: "2027-01-30" }],
    })
    expect(sends().map((p) => p.body.options)).toEqual([{ dry_run: true }])
    expect(await stored()).toMatchObject({ number: "14", fic: { documentId: 901, companyId: 1, sentAt: null } })
    // A second create would make a second document.
    expect((await doCreate()).status).toBe(409)
    expect(fic.posts).toHaveLength(2)
  })

  it("keep the link and give Fatture in Cloud's messages when the checks fail", async () => {
    fic.dryRun = [422, { error: { message: "Validation XML", validation_result: ["CAP missing"] } }]
    expect((await doCreate()).checks).toEqual({ passed: false, messages: ["Validation XML", "CAP missing"] })
    expect((await stored()).fic).toMatchObject({ documentId: 901, sentAt: null })
    expect(sends()).toHaveLength(1)
  })

  const net = (fic: number | null) => ({ what: "net", recorded: 100, fic })
  const vat = (fic: number | null) => ({ what: "vat", recorded: 22, fic })
  it.each([
    ["a VAT two cents off", { vat: 22.02 }, [vat(22.02)]],
    ["a VAT one cent off", { vat: 22.01 }, []],
    ["a net one cent over", { net: 100.01 }, []],
    ["a net one cent under", { net: 99.99 }, []],
    ["a net two cents over", { net: 100.02 }, [net(100.02)]],
    ["a net two cents under", { net: 99.98 }, [net(99.98)]],
    ["no net", { net: null }, [net(null)]],
    ["both off", { net: 150, vat: 33 }, [net(150), vat(33)]],
    ["no VAT", { vat: null }, [vat(null)]],
    ["a negative net on an invoice", { net: -100 }, [net(-100)]],
    ["a stamp duty and other totals", { extra: { stamp_duty: 2, amount_gross: 124, amount_due: 104 } }, []],
  ])("show %s and send accordingly", async (_name, there, mismatch) => {
    Object.assign(fic, there)
    expect((await doCreate()).amountMismatch).toEqual(mismatch)
    expect((await doRead()).amountMismatch).toEqual(mismatch)
    expect(await doSend()).toMatchObject(mismatch.length ? { state: "amount_mismatch", amountMismatch: mismatch } : { state: "sent" })
    expect(sends().filter((p) => !p.body.options?.dry_run)).toHaveLength(mismatch.length ? 0 : 1)
  })

  it("hold an invoice with no VAT whose net was changed there", async () => {
    const row = await db().createInvoice(userId, { clientId: (await stored()).clientId!, number: "Z1", yearMonth: "2026-12", amount: 1000, vat: 0 })
    Object.assign(fic, { vat: 0, net: 1500 })
    const mismatch = [{ what: "net", recorded: 1000, fic: 1500 }]
    const made = await doCreate({ ...review, lines: [{ name: "Consulting", net: 1000 }] }, row.id)
    const sent = await answer(await send(request({}), params(row.id)))
    expect(sends().filter((p) => !p.body.options?.dry_run)).toEqual([])
    expect(sent).toEqual({ status: 200, state: "amount_mismatch", amountMismatch: mismatch })
    expect(made.amountMismatch).toEqual(mismatch)
    expect((await answer(await read(request(), params(row.id)))).amountMismatch).toEqual(mismatch)
  })

  it("send only what was created, once", async () => {
    expect((await doSend()).status).toBe(409)
    expect(fic.posts).toEqual([])
    await doCreate()
    const res = await doSend()
    expect(res.state).toBe("sent")
    expect(res.fic.sentAt).not.toBeNull()
    expect((await stored()).fic?.sentAt).toBeInstanceOf(Date)
    // Pressed again from a page that didn't know: the same answer as for a noticed one, with the day it was sent.
    expect(await doSend()).toEqual({ status: 200, state: "already_sent", fic: res.fic })
    expect(sends().filter((p) => !p.body.options?.dry_run)).toHaveLength(1)
  })

  const REJECTION = { reason: "Invalid VAT number", code: "00305", date: "2026-12-16" }
  const NONE = { reason: null, code: null, date: null }
  const WENT = ["attempt", "pending", "processing", "sent", "not_delivered", "discarded", "accepted", "manual_accepted", "rejected", "manual_rejected", "no_response"]
  const STAYED = ["not_sent", "error", "missing", "brand_new", null]

  it.each(WENT)("record a %s one as sent when its sheet is read", async (status) => {
    await doCreate()
    fic.live = status
    const res = await doRead()
    const sdi = { status, ...(status === "discarded" ? REJECTION : NONE) }
    expect(res).toMatchObject({ state: "linked", fic: { documentId: 901, noticed: true, sdi } })
    expect(res.fic.sentAt).not.toBeNull()
    expect((await stored()).fic).toMatchObject({ noticed: true, sdi })
    expect((await stored()).fic?.sentAt).toBeInstanceOf(Date)
    expect((await stored()).fic?.sdi?.checkedAt).toBeInstanceOf(Date)
  })

  it.each(STAYED)("store nothing on reading a %s one", async (status) => {
    await doCreate()
    const before = (await stored()).fic
    fic.live = status
    expect(await doRead()).not.toHaveProperty("fic")
    expect((await stored()).fic).toEqual(before)
  })

  it("leave the app's own send untouched on reading it", async () => {
    await doCreate()
    await doSend()
    const before = (await stored()).fic
    fic.live = "discarded"
    // A page that didn't know catches up with what is stored.
    expect((await doRead()).fic).toEqual(JSON.parse(JSON.stringify(before)))
    expect((await stored()).fic).toEqual(before)
    expect(before).not.toHaveProperty("noticed")
  })

  it.each(WENT)("send nothing for one already %s, and record it", async (status) => {
    await doCreate()
    fic.live = status
    fic.vat = 99 // held by no other check first
    const res = await doSend()
    expect(res).toMatchObject({ status: 200, state: "already_sent", fic: { noticed: true, sdi: { status } } })
    expect((await stored()).fic).toMatchObject({ noticed: true, sdi: { status, ...(status === "discarded" ? REJECTION : NONE) } })
    expect((await stored()).fic?.sentAt).toBeInstanceOf(Date)
    expect(sends().map((p) => p.body.options)).toEqual([{ dry_run: true }])
  })

  it.each(STAYED)("send a %s one once", async (status) => {
    await doCreate()
    fic.live = status
    expect((await doSend()).state).toBe("sent")
    expect(sends().filter((p) => !p.body.options?.dry_run)).toHaveLength(1)
    expect((await stored()).fic).not.toHaveProperty("noticed")
  })

  it("send nothing on the second press of a send that got no answer", async () => {
    await doCreate()
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const res = await ficApi(input as string, init)
      const real = (input as string).endsWith("e_invoice/send") && !JSON.parse(init!.body as string).options?.dry_run
      if (!real) return res
      fic.live = "attempt"
      throw new TypeError("timed out")
    })
    expect(await doSend()).toEqual({ status: 502, error: "maybe_sent" })
    expect((await doSend()).state).toBe("already_sent")
    expect(sends().filter((p) => !p.body.options?.dry_run)).toHaveLength(1)
  })

  it.each([
    ["no answer", null],
    ["a 500", [500, "{}"]],
    ["a gateway's page", [504, "<html>"]],
    ["an unreadable success", [200, "<html>"]],
  ] as const)("say it may have gone when the send gets %s", async (_name, sendAnswer) => {
    await doCreate()
    fic.sendAnswer = sendAnswer && [...sendAnswer]
    expect(await doSend()).toEqual({ status: 502, error: "maybe_sent" })
    expect((await stored()).fic?.sentAt).toBeNull()
  })

  it.each([
    [422, { status: 200, state: "failed", messages: ["Refused"] }],
    [429, { status: 429, error: "rate_limited" }],
    [403, { status: 422, error: "refused" }],
  ])("say what a send answered %s said, not that it may have gone", async (status, said) => {
    await doCreate()
    fic.sendAnswer = [status, JSON.stringify({ error: { message: "Refused" } })]
    expect(await doSend()).toMatchObject(said)
  })

  it("say Fatture in Cloud can't be reached when nothing left: the read before the send failed", async () => {
    await doCreate()
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (new URL(input as string).pathname.endsWith("issued_documents/901")) throw new TypeError("timed out")
      return ficApi(input as string, init)
    })
    expect(await doSend()).toEqual({ status: 502, error: "unreachable" })
  })

  it("date a noticed send on the day it was noticed, not the day it was created", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime("2026-12-20T10:00:00.000Z")
    await doCreate()
    vi.setSystemTime("2026-12-31T11:00:00.000Z")
    fic.live = "sent"
    await doRead()
    vi.useRealTimers()
    const noticedAt = new Date("2026-12-31T11:00:00.000Z")
    expect((await stored()).fic).toMatchObject({ createdAt: new Date("2026-12-20T10:00:00.000Z"), sentAt: noticedAt, noticed: true, sdi: { checkedAt: noticedAt } })
  })

  it("keep the day of the app's own send recorded while the sheet was still reading", async () => {
    await doCreate()
    const own = new Date("2026-12-31T09:00:00.000Z")
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (new URL(input as string).pathname.endsWith("issued_documents/901")) {
        await getServerDb().setInvoiceFic(userId, invoiceId, { ...(await stored()).fic!, sentAt: own })
        fic.live = "attempt"
      }
      return ficApi(input as string, init)
    })
    expect((await doRead()).fic.sentAt).toBe(own.toISOString())
    expect((await stored()).fic).toMatchObject({ sentAt: own })
    expect((await stored()).fic).not.toHaveProperty("noticed")
  })

  it.each([
    ["gone", null],
    ["another document", { documentId: 950, createdAt: new Date(), sentAt: null }],
  ])("write nothing when the link is %s by then, and still send nothing", async (_name, link) => {
    await doCreate()
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (new URL(input as string).pathname.endsWith("issued_documents/901")) await getServerDb().setInvoiceFic(userId, invoiceId, link)
      return ficApi(input as string, init)
    })
    fic.live = "sent"
    expect(await doSend()).toMatchObject({ state: "already_sent", fic: { documentId: 901 } })
    expect((await stored()).fic ?? null).toEqual(link)
    expect(sends().filter((p) => !p.body.options?.dry_run)).toHaveLength(0)
  })

  it.each([500, 429])("record a discarded one without SDI's reason when reading it answers %s, and the refresh fills it in", async (status) => {
    for (const ask of [doRead, doSend]) {
      await getServerDb().setInvoiceFic(userId, invoiceId, { documentId: 901, companyId: 1, createdAt: new Date(), sentAt: null })
      fic.live = "discarded"
      fic.rejection = [status, {}]
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime("2026-12-31T11:00:00.000Z")
      expect(await ask()).toMatchObject({ status: 200, fic: { noticed: true, sdi: { status: "discarded", ...NONE } } })
      fic.rejection = null
      fic.eiStatus = "discarded"
      vi.setSystemTime("2026-12-31T11:05:00.000Z")
      await refresh(request({}))
      vi.useRealTimers()
      expect((await stored()).fic).toMatchObject({ noticed: true, sentAt: new Date("2026-12-31T11:00:00.000Z"), sdi: { status: "discarded", ...REJECTION } })
    }
    expect(sends()).toHaveLength(0)
  })

  it.each([
    ["read", doRead, "linked"],
    ["send", doSend, "already_sent"],
  ])("still say it went when the %s can't store that", async (_name, ask, state) => {
    await doCreate()
    fic.live = "sent"
    vi.spyOn(getServerDb(), "setInvoiceFic").mockRejectedValueOnce(new Error("write failed"))
    vi.spyOn(console, "error").mockImplementationOnce(() => {})
    expect(await ask()).toMatchObject({ status: 200, state, fic: { noticed: true, sdi: { status: "sent" } } })
    expect(sends().filter((p) => !p.body.options?.dry_run)).toHaveLength(0)
  })

  it("answer the link of a sent one made in another company", async () => {
    await doCreate()
    await doSend()
    fic.companyId = 2
    expect(await doRead()).toMatchObject({ state: "other_company", fic: { documentId: 901 } })
  })

  it("clear the link when the document is gone from Fatture in Cloud", async () => {
    await doCreate()
    expect((await doRead()).state).toBe("linked")
    fic.gone = true
    expect(await doRead()).toEqual({ status: 200, state: "gone", notIssued: "not_sent" })
    expect((await stored()).fic).toBeNull()
  })

  it.each([
    ["read", doRead, { notIssued: "not_sent" }],
    ["send", doSend, {}],
  ])("keep a link made in another company, and %s nothing there", async (_name, ask, also) => {
    await doCreate()
    fic.companyId = 2
    fic.gone = true
    vi.mocked(fetch).mockClear()
    expect(await ask()).toEqual({ status: 200, state: "other_company", ...also })
    expect((await stored()).fic).toMatchObject({ documentId: 901, companyId: 1 })
    expect(vi.mocked(fetch).mock.calls.map(([url]) => new URL(url as string).pathname)).toEqual(["/user/companies"])
  })

  it("clear a link that names no company as one of the connected company", async () => {
    await getServerDb().setInvoiceFic(userId, invoiceId, { documentId: 901, createdAt: new Date(), sentAt: null })
    fic.gone = true
    expect((await doRead()).state).toBe("gone")
  })

  it("stop when two clients there have the VAT number", async () => {
    fic.clients = [...fic.clients, { id: 55, name: "Nordwind Retail", vat_number: "IT01234567890" }]
    const stop = { status: 200, state: "client_missing", name: "Nordwind", vatNumber: "IT01234567890", duplicates: ["Nordwind", "Nordwind Retail"] }
    expect(await doCreate()).toEqual(stop)
    expect(await answer(await options(new Request(`http://localhost/api/fic/options?invoice=${invoiceId}`, { headers: { authorization: "Bearer t" } })))).toEqual(stop)
    expect(fic.posts).toEqual([])
  })

  it("make the instalment due on the invoice date when none is recorded", async () => {
    await db().updateInvoice(userId, invoiceId, { dueDate: null })
    await doCreate()
    expect(fic.posts[0].body.data).toMatchObject({ payments_list: [{ due_date: "2026-12-31" }] })
  })

  it("say it may exist, with its number, when the link can't be stored", async () => {
    vi.spyOn(getServerDb(), "setInvoiceFic").mockRejectedValueOnce(new Error("write failed"))
    expect(await doCreate()).toEqual({ status: 502, error: "maybe_created", documentId: 901, number: "14" })
    expect(sends()).toHaveLength(0)
  })

  it("say it was sent when the send can't be recorded", async () => {
    await doCreate()
    vi.spyOn(getServerDb(), "setInvoiceFic").mockRejectedValueOnce(new Error("write failed"))
    expect(await doSend()).toMatchObject({ status: 200, state: "sent", saved: false, fic: { documentId: 901 } })
  })

  it("name the write scope when the first create is refused", async () => {
    fic.createStatus = [403, { error: { message: "Forbidden" } }]
    expect(await doCreate()).toMatchObject({ status: 422, error: "refused", reason: "scope", scope: "issued_documents.invoices:a" })
    expect((await stored()).fic ?? null).toBeNull()
  })

  it.each([
    ["lines that don't add up to the net", { ...review, lines: [{ name: "Consulting", net: 99.99 }] }],
    ["a body that isn't the review's", { ...review, date: "31/12/2026" }],
  ])("refuse %s before calling anything", async (_name, body) => {
    expect((await doCreate(body)).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("refuse an invoice of 0", async () => {
    const empty = await db().createInvoice(userId, { clientId: "c", number: "0", yearMonth: "2026-12", amount: 0, vat: 0 })
    expect((await doCreate({ ...review, lines: [{ name: "x", net: 0 }] }, empty.id)).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe("a credit note", () => {
  let creditId: string
  beforeEach(async () => {
    const [{ clientId }] = await db().getInvoices(userId)
    creditId = (await db().createInvoice(userId, { clientId: clientId!, number: "NC1", yearMonth: "2026-12", amount: -100, vat: -22 })).id
  })
  const body = (date: string | null = "2026-11-30", id = invoiceId) => ({ ...review, date: "2027-01-08", corrects: { invoiceId: id, date } })
  const issue = (b: unknown = body()) => doCreate(b, creditId)
  const creditRead = async () => answer(await read(request(), params(creditId)))
  const creditStored = async () => (await getServerDb().getInvoices(userId)).find((i) => i.id === creditId)!
  /** The corrected invoice, linked: document 800 there. */
  const linked = async (over: Record<string, unknown> = {}, sentAt: Date | null = new Date()) => {
    await getServerDb().setInvoiceFic(userId, invoiceId, { documentId: 800, companyId: 1, createdAt: new Date(), sentAt })
    fic.documents["800"] = { id: 800, number: 14, amount_net: 100, amount_vat: 22, date: "2026-12-15", ei_status: "sent", ...over }
  }
  const nothingMade = async () => {
    expect(fic.posts).toEqual([])
    expect((await creditStored()).fic ?? null).toBeNull()
  }

  it("goes as positive amounts with the invoice it corrects, is linked, checked and sent", async () => {
    const res = await issue()
    expect(res).toMatchObject({ state: "created", number: "14", corrects: { number: "14/2026", date: "2026-11-30" }, amountMismatch: [] })
    expect(fic.posts[0].body.data).toMatchObject({
      type: "credit_note",
      ei_data: { invoice_number: "14/2026", invoice_date: "2026-11-30" },
      items_list: [{ net_price: 100 }],
      payments_list: [{ amount: 122, due_date: "2027-01-08" }],
    })
    expect(sends().map((p) => p.body.options)).toEqual([{ dry_run: true }])
    expect(await creditStored()).toMatchObject({ number: "14", amount: -100, fic: { documentId: 901 } })
    // Read again after a reload: the reference comes from the document, whatever the sign of its VAT there.
    fic.documents["901"] = { id: 901, number: 14, amount_net: -100, amount_vat: -22, date: "2027-01-08", ei_status: "not_sent", ei_data: { invoice_number: "14/2026", invoice_date: "2026-11-30" } }
    expect(await creditRead()).toMatchObject({ state: "linked", amountMismatch: [], corrects: { number: "14/2026", date: "2026-11-30" } })
    expect((await answer(await send(request({}), params(creditId)))).state).toBe("sent")
    expect((await creditStored()).fic?.sentAt).toBeInstanceOf(Date)
    await refresh(request({ invoiceId: creditId }))
    expect((await creditStored()).fic?.sdi?.status).toBe("sent")
  })

  it.each([500, 429])("reads a discarded invoice it corrects, SDI's reason answering %s, and records it", async (status) => {
    await linked({ ei_status: "discarded" }, null)
    fic.rejection = [status, {}]
    expect(await doRead()).toMatchObject({ state: "linked", notIssued: "rejected", fic: { noticed: true, sdi: { status: "discarded", reason: null } } })
    expect((await stored()).fic).toMatchObject({ documentId: 800, noticed: true })
  })

  it("takes Fatture in Cloud's date and number of a linked invoice over what is sent", async () => {
    await linked()
    expect(await doRead()).toMatchObject({ date: "2026-12-15", number: "14", notIssued: null, corrects: null })
    expect((await issue(body("2026-11-30"))).corrects).toEqual({ number: "14", date: "2026-12-15" })
  })

  /** The corrected invoice linked in another company, where nothing is read. */
  const elsewhere = (sentAt: Date | null, status?: string) =>
    getServerDb().setInvoiceFic(userId, invoiceId, {
      documentId: 800, companyId: 2, createdAt: new Date(), sentAt,
      ...(status && { sdi: { status, reason: null, code: null, date: null, checkedAt: new Date() } }),
    })
  const creditSend = async () => answer(await send(request({}), params(creditId)))
  const realSends = () => sends().filter((p) => !p.body.options?.dry_run)

  it("uses the date sent when the linked invoice is another company's", async () => {
    await elsewhere(new Date())
    expect((await doRead())).toMatchObject({ status: 200, state: "other_company", notIssued: null })
    expect((await issue()).corrects).toEqual({ number: "14/2026", date: "2026-11-30" })
  })

  it.each([
    ["never sent", null, undefined, "not_sent"],
    ["stored as discarded", new Date(), "discarded", "rejected"],
  ])("refuses another company's one, %s, by what is stored", async (_name, sentAt, status, reason) => {
    await elsewhere(sentAt, status)
    const stale = sentAt ? { fic: expect.objectContaining({ sentAt: sentAt.toISOString() }) } : {}
    expect(await doRead()).toEqual({ status: 200, state: "other_company", notIssued: reason, ...stale })
    expect(await issue()).toEqual({ status: 409, error: "nothing_to_credit", reason })
    await nothingMade()
  })

  it("holds one never sent and then deleted there, in create and as the link is cleared", async () => {
    await linked({}, null)
    fic.documents["800"] = null
    expect(await issue()).toEqual({ status: 409, error: "nothing_to_credit", reason: "not_sent" })
    await nothingMade()
    expect(await doRead()).toEqual({ status: 200, state: "gone", notIssued: "not_sent" })
    expect((await stored()).fic).toBeNull()
  })

  it("is held at send when SDI rejected the invoice after the credit note was created", async () => {
    await linked({ ei_status: "pending" })
    expect((await issue()).state).toBe("created")
    fic.documents["800"]!.ei_status = "discarded"
    expect(await creditSend()).toEqual({ status: 200, state: "nothing_to_credit", reason: "rejected", number: "14" })
    expect(realSends()).toEqual([])
    expect((await creditStored()).fic).toMatchObject({ corrects: invoiceId, sentAt: null })
  })

  it("remembers which invoice it corrects, after the send too", async () => {
    const res = await issue()
    expect(res.fic.corrects).toBe(invoiceId)
    expect((await creditSend()).fic.corrects).toBe(invoiceId)
    expect((await creditStored()).fic).toMatchObject({ corrects: invoiceId })
  })

  it("is sent when the invoice it corrects is no longer in the app", async () => {
    await issue()
    await db().deleteInvoice(userId, invoiceId)
    expect((await creditSend()).state).toBe("sent")
  })

  it("is not sent again once it went, without reading the invoice it corrects", async () => {
    await linked({ ei_status: "sent" })
    await issue()
    fic.live = "sent"
    vi.mocked(fetch).mockClear()
    expect(await creditSend()).toMatchObject({ state: "already_sent", fic: { noticed: true, corrects: invoiceId } })
    expect(vi.mocked(fetch).mock.calls.map(([url]) => new URL(url as string).pathname)).toEqual(["/user/companies", "/c/1/issued_documents/901"])
  })

  it("is held at send when the document doesn't say which invoice it corrects", async () => {
    fic.noReference = true
    expect((await issue()).corrects).toBeNull()
    expect(await creditSend()).toEqual({ status: 200, state: "no_reference" })
    expect(realSends()).toEqual([])
  })

  it("sends an invoice with the calls it always made", async () => {
    await doCreate()
    vi.mocked(fetch).mockClear()
    await doSend()
    expect(vi.mocked(fetch).mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/user/companies", "/c/1/issued_documents/901", "/c/1/issued_documents/901/e_invoice/send",
    ])
  })

  it("names Fatture in Cloud's number of a linked invoice renumbered there", async () => {
    await linked({ number: 15 })
    expect((await doRead()).number).toBe("15")
    expect((await issue()).corrects).toEqual({ number: "15", date: "2026-12-15" })
    expect(fic.posts[0].body.data.ei_data).toMatchObject({ invoice_number: "15", invoice_date: "2026-12-15" })
  })

  it.each([
    ["2026-12-15T10:00:00+01:00", "2026-12-15"],
    ["2026-11-31", null],
    ["soon", null],
  ])("reads Fatture in Cloud's date %s as %s", async (theirs, day) => {
    await linked({ date: theirs, ei_data: { invoice_number: "7", invoice_date: theirs } })
    expect((await doRead()).date).toBe(day)
    await issue(body("2026-11-30"))
    fic.documents["901"] = { id: 901, number: 14, amount_net: 100, amount_vat: 22, ei_data: { invoice_number: "7", invoice_date: theirs } }
    expect((await creditRead()).corrects).toEqual(day && { number: "7", date: day })
  })

  it("holds one whose net comes back negative and different, both said as positive amounts", async () => {
    await linked()
    await issue()
    fic.documents["901"] = { id: 901, number: 14, amount_net: -150, amount_vat: -22, ei_data: { invoice_number: "14/2026", invoice_date: "2026-11-30" } }
    const amountMismatch = [{ what: "net", recorded: 100, fic: 150 }]
    expect((await creditRead()).amountMismatch).toEqual(amountMismatch)
    expect(await answer(await send(request({}), params(creditId)))).toEqual({ status: 200, state: "amount_mismatch", amountMismatch })
    expect(realSends()).toEqual([])
  })

  it("answers 400 to an invoice's create that says it corrects one: the row was turned round", async () => {
    expect(await doCreate({ ...review, corrects: { invoiceId: creditId, date: "2026-11-30" } })).toEqual({ status: 400, error: "invalid" })
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    ["an invoice with a negative VAT", 100, -22],
    ["a credit note with a positive VAT", -100, 22],
  ])("holds %s", async (_name, amount, vat) => {
    const row = await db().createInvoice(userId, { clientId: (await stored()).clientId!, number: "M1", yearMonth: "2026-12", amount, vat })
    const res = await doCreate(amount < 0 ? body() : review, row.id)
    expect(res.amountMismatch).toEqual([{ what: "vat", recorded: -22, fic: 22 }])
    expect((await answer(await send(request({}), params(row.id)))).state).toBe("amount_mismatch")
    expect(realSends()).toEqual([])
  })

  it.each([
    ["its own date", () => ({ ...body(), date: "1999-12-31" })],
    ["the other's date", () => body("0202-11-30")],
  ])("refuses a year before 2000 for %s", async (_name, make) => {
    expect((await issue(make())).status).toBe(400)
    await nothingMade()
  })

  it.each([
    ["no reference", () => ({ ...review, date: "2027-01-08" })],
    ["no date for one with none there", () => body(null)],
    ["a date after the credit note's", () => body("2027-01-09")],
    ["a date that doesn't exist", () => body("2026-11-31")],
    ["a credit note as the reference", () => body("2026-11-30", creditId)],
  ])("refuses %s, and creates nothing", async (_name, make) => {
    expect((await issue(make())).status).toBe(400)
    await nothingMade()
  })

  it("refuses another customer's invoice", async () => {
    const other = await db().createInvoice(userId, { clientId: "someone", number: "9", yearMonth: "2026-12", amount: 100, vat: 22 })
    expect(await issue(body("2026-11-30", other.id))).toEqual({ status: 400, error: "invalid" })
    await nothingMade()
  })

  it.each([
    ["created and not sent", { ei_status: "not_sent" }, null, "not_sent"],
    ["rejected by SDI", { ei_status: "discarded" }, new Date(), "rejected"],
  ])("refuses one %s: nothing to credit", async (_name, document, sentAt, reason) => {
    await linked(document, sentAt)
    expect((await doRead()).notIssued).toBe(reason)
    expect(await issue()).toEqual({ status: 409, error: "nothing_to_credit", reason })
    await nothingMade()
  })

  it("takes what SDI says now over what is stored", async () => {
    // Stored as never sent, sent from Fatture in Cloud's own site since.
    await linked({ ei_status: "sent" }, null)
    expect((await issue()).state).toBe("created")
  })

  it("names the credit note permission when the create is refused", async () => {
    fic.createStatus = [403, { error: { message: "Forbidden" } }]
    expect(await issue()).toMatchObject({ status: 422, error: "refused", reason: "scope", scope: "issued_documents.credit_notes:a" })
  })
})

describe("POST /api/fic/refresh", () => {
  const link = { documentId: 901, companyId: 1, createdAt: new Date("2026-12-20T10:00:00.000Z"), sentAt: new Date("2026-12-20T11:00:00.000Z") }
  const doRefresh = () => refresh(request({}))
  const sent = (over = {}) => getServerDb().setInvoiceFic(userId, invoiceId, { ...link, ...over })
  const before = { status: "pending", reason: null, code: null, date: null, checkedAt: new Date("2026-12-20T12:00:00.000Z") }

  it("stores what SDI said of a discarded one, with the status, code, reason and date", async () => {
    await sent()
    fic.eiStatus = "discarded"
    const res = await answer(await doRefresh())
    const sdi = { status: "discarded", reason: "Invalid VAT number", code: "00305", date: "2026-12-16" }
    expect(res).toMatchObject({ status: 200, invoices: [{ id: invoiceId, fic: { documentId: 901, sdi } }] })
    expect((await stored()).fic).toMatchObject({ ...link, sdi })
    expect((await stored()).fic?.sdi?.checkedAt).toBeInstanceOf(Date)
  })
  it("keeps that a send was only noticed", async () => {
    await sent({ noticed: true })
    await doRefresh()
    expect((await stored()).fic).toMatchObject({ ...link, noticed: true, sdi: { status: "sent" } })
  })
  it("answers 429 with Retry-After and overwrites nothing", async () => {
    await sent({ sdi: before })
    fic.limited = true
    const res = await doRefresh()
    expect([res.status, res.headers.get("retry-after")]).toEqual([429, "120"])
    expect((await stored()).fic?.sdi).toEqual(before)
  })
  it("clears the link of a document that is gone", async () => {
    await sent()
    fic.gone = true
    expect(await answer(await doRefresh())).toEqual({ status: 200, invoices: [{ id: invoiceId, fic: null }] })
    expect((await stored()).fic).toBeNull()
  })
  it("leaves another company's document alone", async () => {
    await sent({ companyId: 2 })
    fic.gone = true
    expect(await answer(await doRefresh())).toEqual({ status: 200, invoices: [] })
    expect(fic.reads).toEqual([])
    expect((await stored()).fic).toMatchObject({ companyId: 2 })
  })
  /** A second sent invoice, sent before the first one, so it is read after it. */
  async function older(documentId = 902) {
    const [first] = await db().getInvoices(userId)
    const { id } = await db().createInvoice(userId, { clientId: first.clientId!, number: "13/2026", yearMonth: "2026-11", amount: 100, vat: 22 })
    await getServerDb().setInvoiceFic(userId, id, { ...link, documentId, sentAt: new Date("2026-12-19T11:00:00.000Z"), sdi: before })
    return id
  }
  const statusOf = async (id: string) => (await db().getInvoices(userId)).find((i) => i.id === id)?.fic?.sdi?.status

  it("stores no reason for one not discarded, and asks for none", async () => {
    await sent()
    fic.eiStatus = "error"
    await doRefresh()
    expect((await stored()).fic?.sdi).toMatchObject({ status: "error", reason: null, code: null, date: null })
    expect(fic.reads).toEqual(["issued_documents/901"])
  })
  it("stores a discarded one with no reason when Fatture in Cloud has none to give", async () => {
    await sent()
    fic.eiStatus = "discarded"
    fic.rejection = [404, { error: { message: "Not found" } }]
    expect((await doRefresh()).status).toBe(200)
    expect((await stored()).fic?.sdi).toMatchObject({ status: "discarded", reason: null, code: null, date: null })
  })
  it("stores a missing ei_status as unknown", async () => {
    await sent()
    fic.statusAnswers = { 901: [200, { data: { ei_status: null } }] }
    await doRefresh()
    expect((await stored()).fic?.sdi?.status).toBe("unknown")
  })
  it.each([
    ["refused as invalid", [422, { error: { message: "Invalid" } }]],
    ["in an unexpected shape", [200, { data: "?" }]],
  ] as const)("reads on past one document %s, which keeps its status", async (_name, own) => {
    await sent({ sdi: before })
    const second = await older()
    fic.statusAnswers = { 901: [...own] }
    expect(await answer(await doRefresh())).toMatchObject({ status: 200, invoices: [{ id: second }] })
    expect([await statusOf(invoiceId), await statusOf(second)]).toEqual(["pending", "sent"])
  })
  it.each([
    ["a 429", [429, {}], 429],
    ["a refusal", [403, { error: { message: "No" } }], 422],
    ["a server error", [500, {}], 502],
  ] as const)("stops at %s, keeping what was read before it", async (_name, own, status) => {
    await sent({ sdi: before })
    const second = await older()
    const third = await older(903)
    fic.statusAnswers = { 902: [...own] }
    expect((await doRefresh()).status).toBe(status)
    expect([await statusOf(invoiceId), await statusOf(second), await statusOf(third)]).toEqual(["sent", "pending", "pending"])
  })
  it("says so when the only one it asked about can't be read", async () => {
    await sent()
    fic.statusAnswers = { 901: [422, { error: { message: "Invalid" } }] }
    expect((await doRefresh()).status).toBe(422)
  })
  it("reads the invoice the sheet names first", async () => {
    await sent()
    const second = await older()
    await refresh(request({ invoiceId: second }))
    expect(fic.reads).toEqual(["issued_documents/902", "issued_documents/901"])
  })
  it("answers 400 to a body it can't read", async () => {
    expect((await refresh(request({ invoiceId: 7 }))).status).toBe(400)
  })
  it("calls nothing when every sent one has had its answer", async () => {
    await sent({ sdi: { ...before, status: "accepted" } })
    expect(await answer(await doRefresh())).toEqual({ status: 200, invoices: [] })
    expect(fetch).not.toHaveBeenCalled()
  })
  it("calls nothing when no invoice is sent", async () => {
    await sent({ sentAt: null })
    expect(await answer(await doRefresh())).toEqual({ status: 200, invoices: [] })
    expect(fetch).not.toHaveBeenCalled()
  })
})
