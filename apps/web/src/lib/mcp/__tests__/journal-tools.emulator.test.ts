/**
 * The connector keeps the journal (#162): log_work on any contract and day, list_work, update_work, delete_work,
 * and the open threads of get_solution and get_engagement. Its own user, synthetic data only.
 *
 * Runs under the Firebase emulator (vitest.emulator.ts).
 */
import { isoDate } from "@alter-ego/kernel/dates"
import { subDays } from "date-fns"
import { createUserWithEmailAndPassword } from "firebase/auth"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { POST as mcp } from "@/app/api/mcp/route"
import { POST as approve } from "@/app/api/oauth/authorize/route"
import { POST as register } from "@/app/api/oauth/register/route"
import { POST as token } from "@/app/api/oauth/token/route"
import * as admin from "@/lib/backend/firebase-admin"
import { getAdminFirestore } from "@/lib/firebase-admin-client"
import { getFirebaseAuth } from "@/lib/firebase-client"
import { s256 } from "@/lib/oauth/pkce"

const ORIGIN = "https://mcp.test"
const REDIRECT = "https://claude.ai/api/mcp/auth_callback"
const VERIFIER = "a".repeat(43)

const ago = (days: number) => isoDate(subDays(new Date(), days))
const today = ago(0)

let userId = ""
let writeBearer = ""
let readOnlyBearer = ""
let aster = ""
let platform = ""
let support = ""
let audit_ = ""
let catalog = ""

async function mintToken(idToken: string, scope: string): Promise<string> {
  const reg = await register(
    new Request(`${ORIGIN}/api/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "test", redirect_uris: [REDIRECT] }),
    })
  )
  const { client_id: oauthClient } = (await reg.json()) as { client_id: string }
  const auth = await approve(
    new Request(`${ORIGIN}/api/oauth/authorize`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        idToken, clientId: oauthClient, redirectUri: REDIRECT, scope, codeChallenge: await s256(VERIFIER), codeChallengeMethod: "S256",
      }),
    })
  )
  const { code } = (await auth.json()) as { code: string }
  const tok = await token(
    new Request(`${ORIGIN}/api/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: oauthClient, redirect_uri: REDIRECT }),
    })
  )
  return ((await tok.json()) as { access_token: string }).access_token
}

function rpcRequest(bearer: string, name: string, args: Record<string, unknown>): Request {
  return new Request(`${ORIGIN}/api/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payload = Record<string, any>

async function callTool(name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; payload: Payload }> {
  const res = await mcp(rpcRequest(writeBearer, name, args))
  expect(res.status).toBe(200)
  const dataLine = (await res.text()).split("\n").find((l) => l.startsWith("data: "))!
  const rpc = JSON.parse(dataLine.slice(6)) as { result: { isError?: boolean; content: [{ text: string }] } }
  return { isError: rpc.result.isError ?? false, payload: JSON.parse(rpc.result.content[0].text) as Payload }
}

async function refusal(name: string, args: Record<string, unknown>): Promise<string> {
  const { isError, payload } = await callTool(name, args)
  expect(isError).toBe(true)
  return payload.error as string
}

/** The tool's audit rows, oldest first. Audit writes are not awaited by the tool, so wait for `atLeast` of them. */
const audit = (tool: string, atLeast: number) =>
  vi.waitFor(async () => {
    const snap = await getAdminFirestore().collection("users").doc(userId).collection("mcp_audit").where("tool", "==", tool).get()
    expect(snap.size).toBeGreaterThanOrEqual(atLeast)
    return snap.docs.map((d) => d.data()).sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis())
  })
const journal = () => admin.getJournal(userId)
const stored = async (id: string) => (await journal()).find((e) => e.id === id)
/** Files one entry and returns its id. */
async function filed(args: Record<string, unknown>): Promise<string> {
  const { isError, payload } = await callTool("log_work", args)
  expect(payload.error).toBeUndefined()
  expect(isError).toBe(false)
  return payload.entries[0].id as string
}
const texts = (p: Payload) => p.entries.map((e: Payload) => e.text)

beforeAll(async () => {
  const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), `mcp-journal-${Date.now()}@example.com`, "Test1234!")
  userId = user.uid
  const idToken = await user.getIdToken()
  writeBearer = await mintToken(idToken, "data:read data:write")
  readOnlyBearer = await mintToken(idToken, "data:read")
  aster = (await admin.createClient(userId, { name: "Aster" })).id
  const borea = (await admin.createClient(userId, { name: "Borea" })).id
  const terms = { dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5 }
  platform = (await admin.createEngagement(userId, { ...terms, clientId: aster, name: "Platform" })).id
  support = (await admin.createEngagement(userId, { ...terms, clientId: aster, name: "Support" })).id
  audit_ = (await admin.createEngagement(userId, { ...terms, clientId: borea, name: "Audit" })).id
  const step = { goal: null, outcome: null, doneOn: null, toMonth: null, fromMonth: "2026-10" } as const
  catalog = (
    await admin.createSolution(userId, {
      clientId: aster, name: "Catalog",
      steps: [{ ...step, title: "Load", state: "now", paidBy: { type: "contract", id: platform } }],
    })
  ).id
  const gina = (await admin.createCollaborator(userId, { name: "Gina Grey", type: "freelancer" })).id
  await admin.createAssignment(userId, { collaboratorId: gina, engagementId: audit_, dailyRate: 300, from: "2026-01", until: null, defaultDays: 2, monthDays: {} })
  await admin.setTimecard(userId, { engagementId: platform, date: ago(2), hours: 8 })
  await admin.setTimecard(userId, { engagementId: audit_, date: ago(1), hours: 3, collaboratorId: gina })
})

describe("log_work", () => {
  it("files on a past day with its hour, and two entries of one day are two", async () => {
    const first = await filed({ solution: "Catalog", date: ago(20), time: "09:15", did: "Drafted the model." })
    const second = await filed({ solution: "Catalog", date: ago(20), did: "Reviewed the model." })
    expect(await stored(first)).toMatchObject({ date: ago(20), time: "09:15", solutionId: catalog, engagementId: null, stepTitle: "Load" })
    expect((await stored(second))?.date).toBe(ago(20))
  })

  it("says so when the identical entry is already there, and writes nothing", async () => {
    const id = await filed({ engagementId: "Audit", date: ago(19), did: "Kickoff." })
    const before = (await journal()).length
    const { payload } = await callTool("log_work", { engagementId: "Audit", date: ago(19), did: "Kickoff." })
    expect(payload.summary).toContain("Already filed")
    expect(payload.summary).toContain(id)
    expect((await journal()).length).toBe(before)
  })

  it("files on a contract with no solution, and on the contract's solution when its page shows one", async () => {
    const plain = await callTool("log_work", { engagementId: "Support", did: "Answered a ticket." })
    expect(plain.payload.summary).toBe("Filed on contract Aster · Support.")
    expect(await stored(plain.payload.entries[0].id)).toMatchObject({ engagementId: support, solutionId: null, clientId: aster, stepTitle: null })
    const linked = await callTool("log_work", { engagementId: "Platform", did: "Loaded the feed." })
    expect(linked.payload.summary).toContain("The contract Aster · Platform shows that solution, so the entry is on both.")
    expect(await stored(linked.payload.entries[0].id)).toMatchObject({ engagementId: platform, solutionId: catalog, stepTitle: "Load" })
  })

  it.each<[string, Record<string, unknown>, string[]]>([
    ["a future date", { solution: "Catalog", date: isoDate(subDays(new Date(), -2)), did: "x" }, ["has not come yet", today]],
    ["neither contract nor solution", { did: "x" }, ["Aster · Platform", "Borea · Audit", "Catalog"]],
    ["neither, for one client", { client: "Borea", did: "x" }, ["Borea · Audit"]],
    ["replaces on a work entry", { solution: "Catalog", did: "x", replaces: "model" }, ["Only a decision replaces"]],
    ["a step with no solution", { engagementId: "Support", step: 1, did: "x" }, ["no solution"]],
    ["an event with no words", { solution: "Catalog", kind: "event", decisions: ["x"] }, ["did"]],
    ["a contract of another client than the solution", { solution: "Catalog", engagementId: "Audit", did: "x" }, ["No contract matches"]],
  ])("refuses %s, and writes nothing", async (_, args, said) => {
    const before = (await journal()).length
    const error = await refusal("log_work", args)
    for (const s of said) expect(error).toContain(s)
    expect((await journal()).length).toBe(before)
  })

  it("continues an entry found by a word, which closes its thread", async () => {
    const open = await filed({ engagementId: "Support", date: ago(10), did: "Backup fails at night.", next: "Fix the backup." })
    const before = await callTool("list_work", { open: true })
    expect(before.payload.entries.find((e: Payload) => e.id === open)).toMatchObject({ state: "open", daysWaiting: 10 })
    const done = await filed({ engagementId: "Support", did: "Fixed it.", follows: "backup" })
    expect((await stored(done))?.follows).toBe(open)
    const after = await callTool("list_work", { open: true })
    expect(after.payload.entries.map((e: Payload) => e.id)).not.toContain(open)
  })

  it("replaces a decision, once", async () => {
    const old = await filed({ engagementId: "Audit", date: ago(9), kind: "decision", did: "Weekly reports." })
    const next = await filed({ engagementId: "Audit", date: ago(8), kind: "decision", did: "Monthly reports.", replaces: old })
    expect(await stored(next)).toMatchObject({ kind: "decision", replaces: old })
    expect(await refusal("log_work", { engagementId: "Audit", kind: "decision", did: "Daily reports.", replaces: old })).toContain("No standing decision")
  })
})

describe("list_work", () => {
  const long = `Migrazione completata: qualit\u00e0 verificata. ${"x".repeat(19_000)}`
  let longId = ""

  beforeAll(async () => {
    longId = await filed({ engagementId: "Audit", date: ago(2), kind: "event", did: long })
  })

  it("reads one contract's entries, newest first or oldest first", async () => {
    const newest = await callTool("list_work", { engagementId: "Support" })
    expect(texts(newest.payload)).toEqual(["Fixed it.", "Answered a ticket.", "Backup fails at night."])
    expect(newest.payload.entries.every((e: Payload) => e.contract === "Support" && e.client === "Aster")).toBe(true)
    const oldest = await callTool("list_work", { engagementId: "Support", order: "oldest" })
    expect(texts(oldest.payload)[0]).toBe("Backup fails at night.")
  })

  it("answers a week across every project, with the hours of those days and who worked them", async () => {
    const { payload } = await callTool("list_work", { from: ago(2), to: today })
    expect(new Set(payload.entries.map((e: Payload) => e.client))).toEqual(new Set(["Aster", "Borea"]))
    expect(payload.entries.every((e: Payload) => e.date >= ago(2))).toBe(true)
    expect(payload.hours.total).toBe(11)
    expect(payload.hours.rows.map((r: Payload) => [r.date, r.contract, r.who, r.hours])).toEqual([
      [ago(1), "Audit", "Gina Grey", 3],
      [ago(2), "Platform", "you", 8],
    ])
    const borea = await callTool("list_work", { client: "Borea", from: ago(2) , to: today})
    expect(borea.payload.hours.total).toBe(3)
  })

  it("searches a word ignoring case and accents, and combines with the kind", async () => {
    const { payload } = await callTool("list_work", { search: "QUALITA", kind: "event" })
    expect(payload.entries.map((e: Payload) => e.id)).toEqual([longId])
    expect((await callTool("list_work", { search: "qualita", kind: "work" })).payload.entries).toEqual([])
  })

  it("shortens a long text with its length, and returns one entry whole", async () => {
    const listed = await callTool("list_work", { search: "migrazione" })
    expect(listed.payload.entries[0].text).toContain(`[shortened: ${long.length} characters in all`)
    expect(listed.payload.entries[0].text.length).toBeLessThan(700)
    const whole = await callTool("list_work", { entry: longId })
    expect(whole.payload.entry.text).toBe(long)
  })

  it("says how many there are and gives the page after the first, in a bounded reply", async () => {
    const all = (await journal()).length
    const first = await callTool("list_work", { limit: 3 })
    expect(first.payload).toMatchObject({ total: all, shown: 3, nextOffset: 3 })
    expect(first.payload.summary).toContain(`3 of ${all}`)
    const second = await callTool("list_work", { limit: 3, offset: 3 })
    const ids = [...first.payload.entries, ...second.payload.entries].map((e: Payload) => e.id)
    expect(new Set(ids).size).toBe(6)
    const lines = Array.from({ length: 10 }, (_, i) => `${i} ${"y".repeat(480)}`)
    for (let i = 0; i < 12; i++) await admin.createJournalEntry(userId, { clientId: aster, engagementId: platform, date: ago(300), text: "z".repeat(20_000), decisions: lines })
    const wide = await callTool("list_work", { to: ago(299), limit: 50 })
    expect(JSON.stringify(wide.payload).length).toBeLessThan(45_000)
    expect(wide.payload.total).toBe(12)
    expect(wide.payload.nextOffset).toBe(wide.payload.shown)
  })
})

describe("update_work", () => {
  it("changes only what is given, clears with null, and says before and after", async () => {
    const id = await filed({ engagementId: "Audit", date: ago(30), time: "10:00", did: "Interviewed the team.", next: "Write it up.", links: ["PR #3"] })
    const { payload } = await callTool("update_work", { entry: id, date: ago(29), time: null })
    expect(payload.summary).toContain(`date "${ago(30)}" → "${ago(29)}"`)
    expect(payload.summary).toContain(`time "10:00" → none`)
    expect(await stored(id)).toMatchObject({ date: ago(29), time: null, text: "Interviewed the team.", next: "Write it up.", links: ["PR #3"], engagementId: audit_ })
    await callTool("update_work", { entry: "interviewed", engagementId: null }).then((r) => expect(r.payload.error).toContain("contract or a solution"))
  })

  it.each<[string, Record<string, unknown>, string]>([
    ["another kind", { kind: "event" }, "kind of an entry never changes"],
    ["a future date", { date: isoDate(subDays(new Date(), -2)) }, "has not come yet"],
    ["replaces on a work entry", { replaces: "model" }, "Only a decision replaces"],
    ["a move that would break the thread", { engagementId: "Platform" }, "follows null"],
  ])("refuses %s", async (_, fields, said) => {
    const entry = (await journal()).find((e) => e.text === "Fixed it.")!
    expect(await refusal("update_work", { entry: entry.id, ...fields })).toContain(said)
    expect(await stored(entry.id)).toEqual(entry)
  })

  it("refuses a loop in a thread", async () => {
    const first = (await journal()).find((e) => e.text === "Backup fails at night.")!
    const second = (await journal()).find((e) => e.text === "Fixed it.")!
    expect(await refusal("update_work", { entry: first.id, follows: second.id })).toContain("No entry that can be continued")
  })

  it("lists the entries a reference fits, and writes nothing", async () => {
    const before = await journal()
    const error = await refusal("update_work", { entry: "the model one", text: "x" })
    expect(error).toContain("Drafted the model.")
    expect(error).toContain("Reviewed the model.")
    expect(await refusal("delete_work", { entry: "nothing like this" })).toContain("No journal entry matches")
    expect(await journal()).toEqual(before)
  })
})

describe("delete_work", () => {
  it("shows the whole entry first, then deletes it and keeps the thread whole", async () => {
    const a = await filed({ engagementId: "Audit", date: ago(7), did: "Started the export.", next: "Finish" })
    const b = await filed({ engagementId: "Audit", date: ago(6), did: "Halfway through the export.", next: "Finish", follows: a })
    const c = await filed({ engagementId: "Audit", date: ago(5), did: "Export finished.", follows: b })
    const preview = await callTool("delete_work", { entry: "halfway" })
    expect(preview.payload).toMatchObject({ preview: true, entry: { id: b, text: "Halfway through the export." } })
    expect(preview.payload.relinked).toEqual([expect.stringContaining("Export finished.")])
    expect(await stored(b)).toBeDefined()
    expect(await refusal("delete_work", { entry: "halfway", confirm: true })).toContain(b)
    const done = await callTool("delete_work", { entry: b, confirm: true })
    expect(done.payload.entry.text).toBe("Halfway through the export.")
    expect(done.payload.summary).toContain("Started the export.")
    expect(await stored(b)).toBeUndefined()
    expect((await stored(c))?.follows).toBe(a)
  })
})

describe("open threads on the overviews", () => {
  it("get_solution and get_engagement name them with the days waited", async () => {
    const id = await filed({ engagementId: "Platform", date: ago(4), did: "Feed is late.", next: "Ask for it." })
    const solution = await callTool("get_solution", { solution: "Catalog" })
    const contract = await callTool("get_engagement", { engagementId: "Platform" })
    for (const { payload } of [solution, contract]) {
      expect(payload.openThreads).toMatchObject({ count: 1, threads: [{ id, daysWaiting: 4, next: "Ask for it." }] })
      expect(payload.summary).toContain("1 open thread, waiting 4 days")
    }
  })
})

describe("keys and audit", () => {
  it.each(["log_work", "update_work", "delete_work"])("a read-only key cannot %s", async (name) => {
    const res = await mcp(rpcRequest(readOnlyBearer, name, { entry: "x" }))
    expect(res.status).toBe(403)
  })

  it("audits each write: done, refused and previewed", async () => {
    for (const tool of ["update_work", "delete_work"]) {
      const rows = await audit(tool, 3)
      expect(new Set(rows.map((r) => r.result))).toEqual(new Set(["ok", "error"]))
    }
    expect((await audit("delete_work", 3)).some((r) => r.preview === true)).toBe(true)
  })
})
