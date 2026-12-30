/**
 * find_context over MCP (#195): one word, every kind of record — end-to-end through the route handler, real
 * Firestore. Users of its own. Synthetic data only: Northgate Partners, Umbrella and Harbor Foods are invented.
 *
 * Runs under the Firebase emulator (vitest.emulator.ts).
 */
import { createUserWithEmailAndPassword } from "firebase/auth"
import { beforeAll, describe, expect, it } from "vitest"

import { POST as mcp } from "@/app/api/mcp/route"
import { POST as approve } from "@/app/api/oauth/authorize/route"
import { POST as register } from "@/app/api/oauth/register/route"
import { POST as token } from "@/app/api/oauth/token/route"
import * as admin from "@/lib/backend/firebase-admin"
import { getFirebaseAuth } from "@/lib/firebase-client"
import { s256 } from "@/lib/oauth/pkce"

const ORIGIN = "https://mcp.test"
const REDIRECT = "https://claude.ai/api/mcp/auth_callback"
const VERIFIER = "a".repeat(43)

let bearer = ""
let readOnly = ""
let empty = ""

async function mintToken(idToken: string, scope: string): Promise<string> {
  const reg = await register(
    new Request(`${ORIGIN}/api/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [REDIRECT] }),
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payload = Record<string, any>

async function call(args: Record<string, unknown>, as = bearer): Promise<{ isError: boolean; payload: Payload }> {
  const res = await mcp(
    new Request(`${ORIGIN}/api/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${as}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "find_context", arguments: args } }),
    })
  )
  expect(res.status).toBe(200)
  const dataLine = (await res.text()).split("\n").find((l) => l.startsWith("data: "))!
  const { result } = JSON.parse(dataLine.slice(6)) as { result: { isError?: boolean; content: [{ text: string }] } }
  return { isError: result.isError ?? false, payload: JSON.parse(result.content[0].text) as Payload }
}

async function find(args: Record<string, unknown>, as = bearer): Promise<Payload> {
  const { isError, payload } = await call(args, as)
  expect(isError, payload.error).toBe(false)
  return payload
}

const names = (p: Payload) => p.matches.map((m: Payload) => `${m.kind} ${m.name}`).sort()

async function user(tag: string) {
  const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), `mcp-find-${tag}-${Date.now()}@example.com`, "Test1234!")
  return { uid: user.uid, idToken: await user.getIdToken() }
}

const terms = { dailyRate: 500, vatApplicable: true, defaultDaysPerMonth: 5 }

beforeAll(async () => {
  const me = await user("me")
  bearer = await mintToken(me.idToken, "data:read data:write")
  readOnly = await mintToken(me.idToken, "data:read")
  const u = me.uid

  const north = await admin.createClient(u, { name: "Northgate Partners" })
  const umbrella = await admin.createEngagement(u, { ...terms, clientId: north.id, name: "Umbrella - Phase 1" })
  await admin.createMeeting(u, { clientId: north.id, engagementId: null, date: "2026-03-04", time: null, health: null, text: "They asked about voice dictation." })
  await admin.createTask(u, { clientId: north.id, engagementId: null, title: "Try dictation with one user" })
  await admin.createSolution(u, { clientId: north.id, engagementId: umbrella.id, name: "Ward notes", target: "Dictation on the ward." })

  const harbor = await admin.createClient(u, { name: "Harbor Foods" })
  const old = await admin.createEngagement(u, { ...terms, clientId: harbor.id, name: "Warehouse feed" })
  await admin.updateEngagement(u, old.id, { isActive: false })
  await admin.createMeeting(u, { clientId: harbor.id, engagementId: old.id, date: "2026-02-01", time: null, health: null, text: "Dictation in the warehouse." })
  await admin.updateClient(u, harbor.id, { isActive: false })

  await admin.createOpportunity(u, {
    clientId: north.id, title: "Telemetry rollout", stage: "lead", probability: 10, dailyRate: 500, estimatedDaysPerMonth: 5,
    estimatedDurationMonths: 1, vatApplicable: true,
  })
  const decision = { clientId: north.id, engagementId: umbrella.id, kind: "decision" as const }
  const first = await admin.createJournalEntry(u, { ...decision, date: "2026-03-05", text: "Telemetry goes to a queue." })
  await admin.createJournalEntry(u, { ...decision, date: "2026-03-06", text: "Telemetry goes to a table.", replaces: first.id })

  for (let i = 1; i <= 25; i++) await admin.createTask(u, { clientId: north.id, engagementId: null, title: `Pallet count ${i}` })

  // Another user's records, with the same words.
  const them = await user("them")
  const theirs = await admin.createClient(them.uid, { name: "Northgate Partners" })
  const theirContract = await admin.createEngagement(them.uid, { ...terms, clientId: theirs.id, name: "Umbrella secret" })
  await admin.createMeeting(them.uid, { clientId: theirs.id, engagementId: theirContract.id, date: "2026-03-04", time: null, health: null, text: "Dictation, secretly." })

  empty = await mintToken((await user("empty")).idToken, "data:read")
})

describe("find_context", () => {
  it("answers what we have with a name only contracts carry", async () => {
    const out = await find({ words: ["Umbrella"] })
    expect(names(out)).toEqual(["contract Umbrella - Phase 1"])
    expect(out.matches[0]).toMatchObject({
      client: "Northgate Partners",
      lines: [{ field: "name", text: "Umbrella - Phase 1" }],
      linked: [{ kind: "solution", name: "Ward notes", state: "proposed" }],
    })
  })

  it("finds a deal and the journal, a replaced decision naming the one that stands", async () => {
    const out = await find({ words: ["telemetry"] })
    expect(out.found).toEqual({ deal: 1, journal: 2 })
    const byName = new Map<string, Payload>(out.matches.map((m: Payload) => [m.name, m]))
    expect(byName.get("Telemetry goes to a queue.")!.replacedBy).toBe(byName.get("Telemetry goes to a table.")!.id)
    expect(byName.get("Telemetry goes to a table.")!.replacedBy).toBeUndefined()
    expect(byName.get("Telemetry rollout")!.state).toBe("Lead")
  })

  it("finds one word in a solution, the calls and a task, a closed contract's call included", async () => {
    const out = await find({ words: ["dictation"] })
    expect(names(out)).toEqual([
      "call Dictation in the warehouse.",
      "call They asked about voice dictation.",
      "solution Ward notes",
      "task Try dictation with one user",
    ])
    expect(out.found).toEqual({ solution: 1, call: 2, task: 1 })
    expect(out.searched).toEqual({ client: 2, contract: 2, deal: 1, solution: 1, call: 2, task: 26, journal: 2 })
    expect(out.matches.find((m: Payload) => m.name === "Dictation in the warehouse.").linked).toEqual([
      { kind: "contract", id: expect.any(String), name: "Warehouse feed", state: "closed" },
    ])
  })

  it("marks a closed contract and an archived client", async () => {
    const out = await find({ words: ["warehouse feed", "harbor"] })
    expect(out.matches.map((m: Payload) => [m.kind, m.state]).sort()).toEqual([["client", "archived"], ["contract", "closed"]])
  })

  it.each([
    ["Northgate", ["call They asked about voice dictation.", "solution Ward notes", "task Try dictation with one user"]],
    ["harbor", ["call Dictation in the warehouse."]],
  ])("keeps to the records of %s", async (client, expected) => {
    expect(names(await find({ words: ["dictation"], client }))).toEqual(expected)
  })

  it("refuses an unknown client with the list", async () => {
    const { isError, payload } = await call({ words: ["dictation"], client: "Lumen" })
    expect(isError).toBe(true)
    expect(payload.error).toBe('No client matches "Lumen". Clients: Northgate Partners, Harbor Foods.')
  })

  it("says what it searched when nothing is found", async () => {
    const out = await find({ words: ["quantum", "secret"] })
    expect(out.matches).toEqual([])
    expect(out.summary).toBe(
      'Nothing found for "quantum", "secret" in 2 clients, 2 contracts, 1 deal, 1 solution, 2 calls, 26 tasks, 2 journal entries. ' +
        "That is not proof it never happened: try synonyms, in Italian and in English; notes on hours are in list_time, deadlines in list_deadlines, invoices in list_invoices."
    )
  })

  it("pages with no row twice and none missing, and names the words that found nothing", async () => {
    const first = await find({ words: ["pallet", "quantum"] })
    expect(first).toMatchObject({ total: 25, shown: 20, offset: 0, nextOffset: 20 })
    expect(first.summary).toBe(
      '20 of 25 matching records (25 tasks). More: call again with offset 20. Searched 2 clients, 2 contracts, 1 deal, ' +
        '1 solution, 2 calls, 26 tasks, 2 journal entries; nothing for "quantum".'
    )
    const rest = await find({ words: ["pallet", "quantum"], offset: 20 })
    expect(rest).toMatchObject({ total: 25, shown: 5, nextOffset: null })
    expect(new Set([...first.matches, ...rest.matches].map((m: Payload) => m.id)).size).toBe(25)
  })

  it("answers a read-only token", async () => {
    expect((await find({ words: ["Umbrella"] }, readOnly)).total).toBe(1)
  })

  it("answers plainly on an empty workspace", async () => {
    const out = await find({ words: ["dictation"] }, empty)
    expect(out.summary).toContain('Nothing found for "dictation" in 0 clients, 0 contracts')
    expect(out).toMatchObject({ total: 0, shown: 0, nextOffset: null, matches: [] })
  })
})
