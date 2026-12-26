/**
 * The connector keeps the journal (#162): log_work on any contract and day, list_work, update_work, delete_work,
 * and the open threads of get_solution and get_engagement. Its own user, synthetic data only.
 *
 * Runs under the Firebase emulator (vitest.emulator.ts).
 */
import { isoDate } from "@alter-ego/kernel/dates"
import { previousTuesday, subDays } from "date-fns"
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
    expect(await stored(first)).toMatchObject({ date: ago(20), time: "09:15", solutionId: catalog, engagementId: platform, stepTitle: "Load" })
    expect((await stored(second))?.date).toBe(ago(20))
  })

  it("says so when the identical entry is already there, and writes nothing", async () => {
    const id = await filed({ engagementId: "Audit", date: ago(19), did: "Kickoff." })
    const before = (await journal()).length
    const { payload } = await callTool("log_work", { engagementId: "Audit", date: ago(19), did: "Kickoff." })
    expect(payload.summary).toContain("Already filed")
    expect(payload.summary).toContain(id)
    expect(payload.summary).toContain("If it happened twice, give it a time")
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

  it.each<[Record<string, unknown>, string]>([
    [{ did: "x".repeat(20_001) }, "did is 20001 characters: At most 20000 characters"],
    [{ did: "x", next: "n".repeat(501) }, "next is 501 characters: At most 500 characters"],
    [{ did: "x", decisions: ["short", "d".repeat(501)] }, "decisions 2 is 501 characters: At most 500 characters"],
    [{ did: "x", links: ["l".repeat(2001)] }, "links 1 is 2001 characters: At most 300 characters"],
    [{ did: "x", time: "25:00" }, "time: Invalid time: use HH:MM"],
  ])("names the field refused, and the length of a too long text (%#)", async (args, said) => {
    expect(await refusal("log_work", { engagementId: "Support", ...args })).toBe(said)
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
    expect(await refusal("log_work", { engagementId: "Audit", kind: "decision", did: "Daily reports.", replaces: old })).toContain("is already replaced by")
    // The same call again, after a timeout: already filed, not an error.
    const again = await callTool("log_work", { engagementId: "Audit", date: ago(8), kind: "decision", did: "Monthly reports.", replaces: old })
    expect(again.isError).toBe(false)
    expect(again.payload.summary).toContain("Already filed")
    expect(again.payload.entries[0].id).toBe(next)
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
    expect(borea.payload.entries.map((e: Payload) => e.id)).toEqual([longId])
  })

  it("filters by solution and puts the longest waiting first among the open ones", async () => {
    const own = (await journal()).filter((e) => e.solutionId === catalog).map((e) => e.id)
    const { payload } = await callTool("list_work", { solution: "Catalog" })
    expect(new Set(payload.entries.map((e: Payload) => e.id))).toEqual(new Set(own))
    expect(own.length).toBeGreaterThan(0)
    const younger = await filed({ engagementId: "Audit", date: ago(11), did: "Waits less.", next: "n" })
    const older = await filed({ engagementId: "Audit", date: ago(12), did: "Waits more.", next: "n" })
    const open = await callTool("list_work", { open: true, engagementId: "Audit" })
    expect(open.payload.entries.map((e: Payload) => e.id)).toEqual([older, younger])
    for (const id of [older, younger]) await admin.deleteJournalEntry(userId, id)
  })

  it("reads the thread state on the whole journal: picked up from another contract is not open", async () => {
    const from = await filed({ engagementId: "Platform", date: ago(13), did: "Asked on the platform.", next: "n" })
    const picked = await filed({ solution: "Catalog", engagementId: "Support", date: ago(12), did: "Answered from support.", follows: from })
    const { payload } = await callTool("list_work", { open: true, engagementId: "Platform" })
    expect(payload.entries.map((e: Payload) => e.id)).not.toContain(from)
    for (const id of [picked, from]) await admin.deleteJournalEntry(userId, id)
  })

  it("leaves scheduled hours out, and counts the days shown when undated", async () => {
    await admin.setTimecard(userId, { engagementId: support, date: ago(-3), hours: 5 })
    await admin.setTimecard(userId, { engagementId: support, date: ago(40), hours: 6 })
    const dated = await callTool("list_work", { engagementId: "Support", from: ago(5) })
    expect(dated.payload.hours.total).toBe(0)
    // No entry of Support is on the day of the 6 h.
    const undated = await callTool("list_work", { engagementId: "Support" })
    expect(undated.payload.hours.total).toBe(0)
    const audits = await callTool("list_work", { engagementId: "Audit", order: "oldest" })
    expect(audits.payload.hours.total).toBe(0)
    const week = await callTool("list_work", { client: "Borea" })
    expect(week.payload.hours.total).toBe(0)
  })

  it("folds a typographic apostrophe", async () => {
    const id = await filed({ engagementId: "Audit", date: ago(14), did: "Sistemato l\u2019albero." })
    const { payload } = await callTool("list_work", { search: "l'albero" })
    expect(payload.entries.map((e: Payload) => e.id)).toEqual([id])
  })

  it("searches the source too, as the contract page does", async () => {
    const id = await filed({ engagementId: "Audit", date: ago(15), did: "Mapped.", source: "guest-graph" })
    const { payload } = await callTool("list_work", { search: "guest-graph" })
    expect(payload.entries.map((e: Payload) => e.id)).toEqual([id])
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

  it("returns the replaced text, decisions and links whole, and refuses a shortened one back", async () => {
    const text = `Long one. ${"w".repeat(600)}`
    const decisions = [`Decided. ${"d".repeat(300)}`]
    const id = await filed({ engagementId: "Audit", date: ago(31), did: text, decisions, links: ["PR #9"] })
    const { payload } = await callTool("update_work", { entry: id, text: "Short.", decisions: [], links: [] })
    expect(payload).toMatchObject({ textBefore: text, decisionsBefore: decisions, linksBefore: ["PR #9"] })
    const listed = `${text.slice(0, 500)}... [shortened: 610 characters in all]`
    expect(await refusal("update_work", { entry: id, text: listed })).toContain("list_work with entry")
    expect(await refusal("update_work", { entry: id, decisions: [listed.slice(-60)] })).toContain("list_work with entry")
    expect((await stored(id))?.text).toBe("Short.")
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

  it("names the field a too long text is in, and its length", async () => {
    const entry = (await journal()).find((e) => e.text === "Fixed it.")!
    expect(await refusal("update_work", { entry: entry.id, text: "x".repeat(20_001) })).toBe("text is 20001 characters: At most 20000 characters")
  })

  it("refuses a loop in a thread", async () => {
    const first = (await journal()).find((e) => e.text === "Backup fails at night.")!
    const second = (await journal()).find((e) => e.text === "Fixed it.")!
    expect(await refusal("update_work", { entry: first.id, follows: second.id })).toContain("already continues this one")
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

  it("names the entry in the audit row of each write", async () => {
    const id = await filed({ engagementId: "Audit", date: ago(40), did: "Audited one." })
    await callTool("update_work", { entry: id, text: "Audited two." })
    await callTool("delete_work", { entry: id })
    await callTool("delete_work", { entry: id, confirm: true })
    const named = async (tool: string, atLeast: number) =>
      vi.waitFor(async () => {
        const rows = (await audit(tool, 1)).filter((r) => r.documentIds?.includes(id) || r.params?.entry === id)
        expect(rows.length).toBe(atLeast)
        return rows.map((r) => [r.result, r.documentIds])
      })
    expect(await named("log_work", 1)).toEqual([["ok", [id]]])
    expect(await named("update_work", 1)).toEqual([["ok", [id]]])
    expect(await named("delete_work", 2)).toEqual([["ok", []], ["ok", [id]]])
  })
})

describe("references, repeats and homes", () => {
  const tuesday = isoDate(previousTuesday(subDays(new Date(), 30)))
  const monday = isoDate(subDays(previousTuesday(subDays(new Date(), 30)), 8))
  let ops = ""
  let dev = ""
  let kit = ""

  beforeAll(async () => {
    const cirrus = (await admin.createClient(userId, { name: "Cirrus" })).id
    const terms = { clientId: cirrus, dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5 }
    ops = (await admin.createEngagement(userId, { ...terms, name: "Ops" })).id
    dev = (await admin.createEngagement(userId, { ...terms, name: "Dev" })).id
    const step = { goal: null, outcome: null, doneOn: null, toMonth: null, fromMonth: "2026-10" } as const
    kit = (
      await admin.createSolution(userId, {
        clientId: cirrus, name: "Kit",
        steps: [
          { ...step, title: "Pilot", state: "now", paidBy: { type: "contract", id: ops } },
          { ...step, title: "Scale", state: "later", paidBy: { type: "contract", id: dev } },
        ],
      })
    ).id
  })

  it("reads a weekday as the day of the entry, not as a word", async () => {
    const said = await filed({ engagementId: "Ops", date: monday, did: "Moved the steering call to Tuesday zorbit." })
    const meant = await filed({ engagementId: "Ops", date: tuesday, did: "Reviewed pricing zorbit." })
    const { payload } = await callTool("update_work", { entry: "Tuesday's zorbit", next: "Send it" })
    expect(payload.summary).toContain(`Updated the entry of ${tuesday}`)
    expect((await stored(meant))?.next).toBe("Send it")
    expect((await stored(said))?.next).toBeNull()
  })

  it("matches the start of a word, never its middle", async () => {
    await filed({ engagementId: "Ops", date: monday, did: "Built a rapid prototype zorbit." })
    const before = await journal()
    expect(await refusal("update_work", { entry: "the api zorbit", next: "Publish it" })).toContain("No journal entry matches")
    expect(await journal()).toEqual(before)
  })

  it("finds a decision by its kind, and says why an id cannot be linked", async () => {
    const old = await filed({ engagementId: "Ops", date: monday, kind: "decision", did: "Use our own zids." })
    const next = await filed({ engagementId: "Ops", date: tuesday, kind: "decision", did: "Use vendor zids.", replaces: "the decision about zids" })
    expect((await stored(next))?.replaces).toBe(old)
    const call = { engagementId: "Ops", kind: "decision", did: "Use none." }
    expect(await refusal("log_work", { ...call, replaces: old })).toContain("is already replaced by")
    expect(await refusal("log_work", { ...call, engagementId: "Audit", replaces: next })).toContain("shares no contract or solution with this one")
    expect(await refusal("update_work", { entry: old, replaces: next })).toContain("already replaces this one")
  })

  it.each<[string, (old: string) => string]>([
    ["an id", (old) => old],
    ["words", () => "quux"],
    ["words that name the kind", () => "the decision about quux"],
  ])("files a replacing decision once when the call is repeated, replaces given as %s", async (how, ref) => {
    const did = `Use vendor quux, ${how}.`
    // Its own contract, so the words fit one standing decision.
    const clientId = (await admin.getClients(userId)).find((c) => c.name === "Cirrus")!.id
    const engagementId = (await admin.createEngagement(userId, { clientId, name: `Retry ${how}`, dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5 })).id
    const call = { engagementId, date: monday, kind: "decision", did }
    const old = await filed({ ...call, did: "Use our own quux." })
    const next = await filed({ ...call, replaces: ref(old) })
    const before = (await journal()).length
    const again = await callTool("log_work", { ...call, replaces: ref(old) })
    expect(again.payload.summary).toContain("Nothing written. Already filed")
    expect(again.payload.entries[0].id).toBe(next)
    expect((await journal()).length).toBe(before)
    // A true second decision, by its text or its hour, still goes in.
    const other = await filed({ ...call, did: "Use no quux.", replaces: "quux" })
    expect((await stored(other))?.replaces).toBe(next)
    const timed = await filed({ ...call, time: "10:00", replaces: "no quux" })
    expect((await stored(timed))?.replaces).toBe(other)
  })

  it("files a pick-up once when the call is repeated, follows given in words", async () => {
    const open = await filed({ engagementId: "Ops", date: monday, did: "Import stalls vortal.", next: "Fix the import." })
    const call = { engagementId: "Ops", date: tuesday, did: "Import fixed vortal.", follows: "vortal" }
    const done = await filed(call)
    const before = (await journal()).length
    const again = await callTool("log_work", call)
    expect(again.payload.summary).toContain("Nothing written. Already filed")
    expect(again.payload.entries[0].id).toBe(done)
    expect((await stored(done))?.follows).toBe(open)
    expect((await journal()).length).toBe(before)
  })

  it.each([
    ["invoice", "Built the e-invoice wobble.", "Reviewed invoice wobble layout."],
    ["model", "Sketched the data-model frob.", "Reviewed the model frob."],
  ])("lists both entries when %s also sits after a hyphen", async (word, hyphenated, plain) => {
    await filed({ engagementId: "Ops", date: monday, did: hyphenated })
    await filed({ engagementId: "Ops", date: monday, did: plain })
    const before = await journal()
    const tag = plain.includes("wobble") ? "wobble" : "frob"
    expect(await refusal("update_work", { entry: `the ${word} ${tag} one`, next: "Ship" })).toContain("2 entries match")
    expect(await journal()).toEqual(before)
  })

  it("files a solution alone on its own contract when no contract pays the step", async () => {
    const clientId = (await admin.createClient(userId, { name: "Dorado" })).id
    const own = (await admin.createEngagement(userId, { clientId, name: "Retainer", dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5 })).id
    const step = { goal: null, outcome: null, doneOn: null, toMonth: null, fromMonth: "2026-10" } as const
    const solutionId = (
      await admin.createSolution(userId, { clientId, name: "Own home", engagementId: own, steps: [{ ...step, title: "Trial", state: "now", paidBy: null }] })
    ).id
    const { payload } = await callTool("log_work", { solution: "Own home", did: "Tried it." })
    expect(payload.summary).toContain("It is on contract Dorado · Retainer too.")
    expect(await stored(payload.entries[0].id)).toMatchObject({ solutionId, engagementId: own, stepTitle: "Trial" })
  })

  it("writes what differs, and only once what repeats", async () => {
    const call = { engagementId: "Ops", date: monday, did: "Standup.", next: "n1" }
    const first = await filed(call)
    const second = await filed({ ...call, decisions: ["Use ids"], links: ["PR #9"], next: "Write ADR", follows: first })
    expect(await stored(second)).toMatchObject({ decisions: ["Use ids"], links: ["PR #9"], next: "Write ADR", follows: first })
    const third = await filed({ ...call, decisions: ["Use ids"], links: ["PR #9"], next: "Write ADR", follows: second })
    expect(third).not.toBe(second)
    const before = (await journal()).length
    const again = await callTool("log_work", { ...call, decisions: ["Use ids"], links: ["PR #9"], next: "Write ADR", follows: second })
    expect(again.payload.summary).toContain("Already filed")
    await callTool("log_work", { engagementId: "Ops", date: monday, decisions: ["Same line", " Same line "] })
    expect((await journal()).length).toBe(before + 1)
  })

  it("files a solution alone on the contract that pays the step, a contract alone on its step", async () => {
    const byStep = await callTool("log_work", { solution: "Kit", step: 2, did: "Sized it." })
    expect(byStep.payload.summary).toContain("It is on contract Cirrus · Dev too.")
    expect(await stored(byStep.payload.entries[0].id)).toMatchObject({ solutionId: kit, engagementId: dev, stepTitle: "Scale" })
    const onDev = await filed({ engagementId: "Dev", did: "Same words.", next: "Kept on a decision", kind: "decision" })
    const onOps = await filed({ engagementId: "Ops", did: "Same words.", next: "Kept on a decision", kind: "decision" })
    expect(onOps).not.toBe(onDev)
    expect(await stored(onDev)).toMatchObject({ stepTitle: "Scale", next: "Kept on a decision" })
    expect(await stored(onOps)).toMatchObject({ stepTitle: "Pilot" })
  })

  it("changes step and links, and says a moved entry stays on its solution", async () => {
    const id = await filed({ engagementId: "Dev", did: "Wrong home." })
    await callTool("update_work", { entry: id, step: "Pilot", links: ["PR #4"] })
    expect(await stored(id)).toMatchObject({ stepTitle: "Pilot", links: ["PR #4"] })
    const { payload } = await callTool("update_work", { entry: id, engagementId: "Ops" })
    expect(payload.summary).toContain("It is still on the solution Kit, step Pilot.")
  })

  it("names what a delete reopens or puts back", async () => {
    const open = await filed({ engagementId: "Ops", date: monday, did: "Backup fails zorbit.", next: "Fix it" })
    const fix = await filed({ engagementId: "Ops", date: tuesday, did: "Backup fixed zorbit.", follows: open })
    const preview = await callTool("delete_work", { entry: fix })
    expect(preview.payload.summary).toContain("Backup fails zorbit.\" (id " + open + ") becomes open again")
    const old = await filed({ engagementId: "Ops", date: monday, kind: "decision", did: "Old rule." })
    const rule = await filed({ engagementId: "Ops", date: tuesday, kind: "decision", did: "New rule.", replaces: old })
    const done = await callTool("delete_work", { entry: rule, confirm: true })
    expect(done.payload.summary).toContain("Old rule.\" (id " + old + ") stands again")
  })

  it("says, by contract, what waits on its solution with no contract", async () => {
    await admin.createJournalEntry(userId, { clientId: (await admin.getClients(userId)).find((c) => c.name === "Cirrus")!.id, solutionId: kit, date: monday, text: "Unfiled.", next: "Chase" })
    const open = (await callTool("list_work", { engagementId: "Dev", open: true })).payload.summary
    expect(open).toContain("1 more open on the solution Kit, filed with no contract")
    const contract = await callTool("get_engagement", { engagementId: "Dev" })
    expect(contract.payload.summary).toContain("1 more open on the solution Kit, filed with no contract")
  })

  it("names the contracts whose hours a solution counts", async () => {
    const { payload } = await callTool("list_work", { solution: "Kit", from: monday })
    expect(payload.summary).toContain("0 hours logged in the period on Dev, Ops.")
  })
})
