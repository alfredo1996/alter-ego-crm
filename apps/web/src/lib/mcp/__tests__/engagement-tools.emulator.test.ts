/**
 * The connector reads and keeps a whole contract (#154): get_engagement, the summary in update_engagement,
 * a collaborator's hours in log_time and list_time, delete_meeting. Its own user, synthetic data only.
 *
 * Runs under the Firebase emulator (vitest.emulator.ts).
 */
import { isoDate } from "@alter-ego/kernel/dates"
import { addMonths, format, parseISO, subDays, subMonths } from "date-fns"
import { createUserWithEmailAndPassword } from "firebase/auth"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { POST as mcp } from "@/app/api/mcp/route"
import { POST as approve } from "@/app/api/oauth/authorize/route"
import { POST as register } from "@/app/api/oauth/register/route"
import { POST as token } from "@/app/api/oauth/token/route"
import * as admin from "@/lib/backend/firebase-admin"
import { contractFigures } from "@/lib/contract-page"
import { inContractUnit } from "@/lib/engagements"
import { getAdminFirestore } from "@/lib/firebase-admin-client"
import { getFirebaseAuth } from "@/lib/firebase-client"
import { s256 } from "@/lib/oauth/pkce"

const ORIGIN = "https://mcp.test"
const REDIRECT = "https://claude.ai/api/mcp/auth_callback"
const VERIFIER = "a".repeat(43)

const today = isoDate(new Date())
const prev = format(subMonths(new Date(), 1), "yyyy-MM")
const older = format(subMonths(new Date(), 3), "yyyy-MM")
const SUMMARY = `Unifying two product catalogues. ${"Long history. ".repeat(100)}`.trim()

let userId = ""
let writeBearer = ""
let readOnlyBearer = ""
let nordwind = ""
let graph = ""
let retainer = ""
let pilot = ""
let gina = ""
let call = ""
/** A second and a third client, so the Nordwind lists above stay as they are. */
let orsa = ""
let lince = ""
let hourly = ""
let other = ""
let bea = ""
const next = format(addMonths(new Date(), 2), "yyyy-MM")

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
const contractOf = async (id: string) => (await admin.getEngagements(userId)).find((e) => e.id === id)!
const hoursOn = async (engagementId: string, date: string) =>
  (await admin.getTimecards(userId))
    .filter((t) => t.engagementId === engagementId && t.date === date)
    .map((t) => [t.collaboratorId, t.hours])
    .sort((a, b) => Number(b[1]) - Number(a[1]))

beforeAll(async () => {
  const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), `mcp-engagement-${Date.now()}@example.com`, "Test1234!")
  userId = user.uid
  const idToken = await user.getIdToken()
  writeBearer = await mintToken(idToken, "data:read data:write")
  readOnlyBearer = await mintToken(idToken, "data:read")
  nordwind = (await admin.createClient(userId, { name: "Nordwind" })).id
  const terms = { clientId: nordwind, vatApplicable: true }
  graph = (await admin.createEngagement(userId, { ...terms, name: "Graph", dailyRate: 520, contractedDays: 80, defaultDaysPerMonth: 8, startMonth: prev, notes: SUMMARY })).id
  retainer = (await admin.createEngagement(userId, { ...terms, name: "Retainer", dailyRate: 450, defaultDaysPerMonth: 10, startMonth: prev })).id
  pilot = (await admin.createEngagement(userId, { ...terms, name: "Pilot", dailyRate: 500, contractedDays: 5, defaultDaysPerMonth: 5, startMonth: older, endMonth: older })).id
  await admin.updateEngagement(userId, pilot, { isActive: false })
  gina = (await admin.createCollaborator(userId, { name: "Gina Grey", type: "freelancer" })).id
  await admin.createCollaborator(userId, { name: "Luca Neri", type: "freelancer" })
  await admin.createAssignment(userId, { collaboratorId: gina, engagementId: graph, dailyRate: 320, from: prev, until: null, defaultDays: 2, monthDays: {} })
  await admin.setTimecard(userId, { engagementId: pilot, date: `${older}-07`, hours: 8 })
  await admin.setTimecard(userId, { engagementId: graph, date: `${prev}-03`, hours: 8, notes: "Kickoff" })
  await admin.setTimecard(userId, { engagementId: graph, date: `${prev}-05`, hours: 6, collaboratorId: gina })
  await admin.setTimecard(userId, { engagementId: retainer, date: `${prev}-10`, hours: 4 })
  await admin.createInvoice(userId, { clientId: nordwind, number: "21/2026", yearMonth: prev, amount: 1000, vat: 220 })
  await admin.createTask(userId, { clientId: nordwind, engagementId: graph, title: "Send the report" })
  const done = await admin.createTask(userId, { clientId: nordwind, engagementId: graph, title: "Old one" })
  await admin.updateTask(userId, done.id, { isDone: true })
  await admin.createSolution(userId, {
    clientId: nordwind, engagementId: graph, name: "Product Graph", status: "building",
    steps: [{ title: "Load the catalogue", state: "now", fromMonth: prev, toMonth: null, paidBy: null, goal: null, outcome: null, doneOn: null }],
  } as unknown as Parameters<typeof admin.createSolution>[1])
  await admin.createMeeting(userId, { clientId: nordwind, engagementId: graph, date: `${prev}-02`, time: null, health: "green", text: "Fine." })
  call = (await admin.createMeeting(userId, { clientId: nordwind, engagementId: graph, date: `${prev}-20`, time: "10:30", health: "yellow", text: "Tests are slipping." })).id
  orsa = (await admin.createClient(userId, { name: "Orsa" })).id
  lince = (await admin.createClient(userId, { name: "Lince" })).id
  hourly = (await admin.createEngagement(userId, { clientId: orsa, vatApplicable: true, name: "Hourly", unit: "hour", dailyRate: 480, contractedDays: 40, defaultDaysPerMonth: 5, startMonth: prev })).id
  other = (await admin.createEngagement(userId, { clientId: lince, vatApplicable: true, name: "Other", dailyRate: 400, defaultDaysPerMonth: 5, startMonth: prev })).id
  bea = (await admin.createCollaborator(userId, { name: "Bea Blu", type: "freelancer" })).id
  for (const engagementId of [hourly, other]) {
    await admin.createAssignment(userId, { collaboratorId: bea, engagementId, dailyRate: 300, from: prev, until: null, defaultDays: 2, monthDays: {} })
  }
  await admin.setTimecard(userId, { engagementId: hourly, date: `${prev}-04`, hours: 3 })
})

/** The page's own figures over what is stored, so a tool that computed its own would differ. */
async function pageFigures(id: string) {
  const [engagements, timecards, invoices, allocations, assignments, collaborators] = await Promise.all([
    admin.getEngagements(userId), admin.getTimecards(userId), admin.getInvoices(userId), admin.getAllocations(userId),
    admin.getAssignments(userId), admin.getCollaborators(userId),
  ])
  return contractFigures({ engagement: engagements.find((e) => e.id === id)!, engagements, timecards, invoices, allocations, assignments, collaborators, today })
}

describe("get_engagement", () => {
  it.each([
    ["capped", "Graph", () => graph, "active"],
    ["uncapped", "Retainer", () => retainer, "active"],
    ["closed", "Pilot", () => pilot, "closed"],
    ["hourly", "Hourly", () => hourly, "active"],
  ])("gives the page's own figures for a %s contract", async (_, name, id, state) => {
    const { isError, payload } = await callTool("get_engagement", { engagementId: name })
    expect(isError).toBe(false)
    const f = await pageFigures(id())
    expect(payload.engagement).toMatchObject({ id: id(), name, state })
    const u = (d: number | null) => (d === null ? null : inContractUnit(d, f.unit))
    expect(payload.days).toEqual({ unit: name === "Hourly" ? "hour" : "day", total: u(f.total), used: u(f.used), left: u(f.left), planned: f.sumHasPlan ? u(f.sum.planned) : null, runsOut: f.runOut?.month ?? null, notPlanned: u(f.gap) })
    // No contract value once a contract has started, as on the page.
    expect(payload.money).toEqual({ revenue: f.revenue, cost: f.cost, margin: f.margin, invoiced: f.invoiced, toInvoice: f.toInvoice })
    expect(payload.months).toEqual(
      f.months.map((m) => ({ ...m, planned: u(m.planned), logged: u(m.logged) }))
    )
    expect(payload.monthsToInvoice).toEqual(f.due.map((m) => ({ ...m, days: u(m.days), logged: u(m.logged) })))
    expect(payload.invoices.map((i: Payload) => [i.number, i.part])).toEqual(f.bills.map((b) => [b.invoice.number, b.part]))
  })

  it("adds the last days and who worked them, the open tasks, the solution's step and the last call", async () => {
    const { payload } = await callTool("get_engagement", { client: "Nordwind", engagementId: "Graph" })
    expect(payload.lastDays).toEqual([
      { date: `${prev}-05`, who: "Gina Grey", hours: 6, notes: null },
      { date: `${prev}-03`, who: "you", hours: 8, notes: "Kickoff" },
    ])
    expect(payload.openTasks.map((t: Payload) => t.title)).toEqual(["Send the report"])
    expect(payload.solution).toMatchObject({ name: "Product Graph", status: "building", nowStep: { number: 1, title: "Load the catalogue" }, paysStep: null })
    expect(payload.lastMeeting).toMatchObject({ id: call, date: `${prev}-20`, text: "Tests are slipping." })
    expect(payload.health).toEqual({ health: "yellow", asOf: `${prev}-20` })
  })

  it("shortens a long summary with its length and the way to the whole, which fullSummary returns", async () => {
    const short = (await callTool("get_engagement", { engagementId: graph })).payload.notes
    expect(short.text).toBe(`${SUMMARY.slice(0, 500)}… [shortened: ${SUMMARY.length} characters in all, get_engagement fullSummary true]`)
    expect(short.length).toBe(SUMMARY.length)
    expect((await callTool("get_engagement", { engagementId: graph, fullSummary: true })).payload.notes.text).toBe(SUMMARY)
  })

  it("gives the contract value only before the contract starts, so an amended running one shows no wrong one", async () => {
    const terms = { clientId: lince, vatApplicable: true, dailyRate: 500, contractedDays: 20, defaultDaysPerMonth: 5 }
    const running = (await admin.createEngagement(userId, { ...terms, name: "Amended", startMonth: older })).id
    await admin.updateEngagement(userId, running, { amendments: [{ from: today.slice(0, 7), dailyRate: 600, addedDays: null, lastDay: null, lastDayBefore: null, note: null }] })
    await admin.createEngagement(userId, { ...terms, name: "Signed", startMonth: next })
    expect((await callTool("get_engagement", { engagementId: "Amended" })).payload.money).not.toHaveProperty("contractValue")
    expect((await callTool("get_engagement", { engagementId: "Signed" })).payload.money.contractValue).toBe(10_000)
  })

  it("finds the solution of a contract that only pays one of its steps, as the page does", async () => {
    const step = (title: string, state: string, engagementId: string) =>
      ({ title, state, fromMonth: prev, toMonth: null, paidBy: { type: "contract", id: engagementId }, goal: null, outcome: null, doneOn: null })
    await admin.createSolution(userId, {
      clientId: lince, engagementId: null, name: "Search", status: "building", steps: [step("Model", "now", hourly), step("Rank", "next", other)],
    } as unknown as Parameters<typeof admin.createSolution>[1])
    expect((await callTool("get_engagement", { engagementId: other })).payload.solution).toMatchObject({
      name: "Search", nowStep: { number: 1, title: "Model" }, paysStep: { number: 2, title: "Rank" },
    })
  })

  it("lists the choices for a name that fits several contracts", async () => {
    const error = await refusal("get_engagement", { client: "Nordwind" })
    expect(error).toContain("Graph")
    expect(error).toContain("Retainer")
  })
})

describe("get_client", () => {
  it("shortens each contract's summary as get_engagement does", async () => {
    const { payload } = await callTool("get_client", { client: "Nordwind" })
    expect(payload.engagements.find((e: Payload) => e.id === graph).notes).toBe(
      `${SUMMARY.slice(0, 500)}… [shortened: ${SUMMARY.length} characters in all, get_engagement fullSummary true]`
    )
  })
})

describe("update_engagement appendNotes", () => {
  it("adds a paragraph at the end without the rest being sent, and says so", async () => {
    const { isError, payload } = await callTool("update_engagement", { engagementId: retainer, appendNotes: "First." })
    expect(isError).toBe(false)
    await callTool("update_engagement", { engagementId: retainer, appendNotes: "Second." })
    expect((await contractOf(retainer)).notes).toBe("First.\n\nSecond.")
    expect(payload.summary).toContain("added to the notes (now 6 characters)")
    expect(payload.changed).toEqual(["notes"])
    expect((await audit("update_engagement", 2))[0]).toMatchObject({ result: "ok", documentIds: [retainer], params: { appendNotes: "First." } })
  })

  it("refuses past 20,000 characters and changes nothing, not even the other fields", async () => {
    const error = await refusal("update_engagement", { engagementId: graph, appendNotes: "x".repeat(20_000 - SUMMARY.length), name: "Renamed" })
    expect(error).toContain("would exceed 20000 characters")
    expect(error).toContain("Shorten it with notes (get_engagement fullSummary true returns it whole).")
    expect(await contractOf(graph)).toMatchObject({ name: "Graph", notes: SUMMARY })
  })

  it("says a close's reason is what did not fit", async () => {
    const full = (await admin.createEngagement(userId, { clientId: lince, vatApplicable: true, name: "Full", dailyRate: 400, defaultDaysPerMonth: 5, notes: "x".repeat(20_000) })).id
    expect(await refusal("update_engagement", { engagementId: full, active: false, reason: "done" })).toContain(
      "Shorten it with notes (get_engagement fullSummary true returns it whole), or close without reason."
    )
    expect(await contractOf(full)).toMatchObject({ isActive: true })
  })

  it("refuses notes and appendNotes together", async () => {
    expect(await refusal("update_engagement", { engagementId: graph, notes: "a", appendNotes: "b" })).toBe("Pass notes or appendNotes, not both.")
  })
})

describe("log_time for a collaborator", () => {
  it("keeps both people's hours on the same day, and a repeat does not double them", async () => {
    await callTool("log_time", { engagementId: graph, hours: 5 })
    const theirs = await callTool("log_time", { engagementId: graph, hours: 8, collaborator: "gina grey" })
    expect(theirs.isError).toBe(false)
    expect(theirs.payload).toMatchObject({ who: "Gina Grey", collaboratorId: gina, previousHours: null, dayTotalHours: 8 })
    expect(theirs.payload.summary).toContain("(Gina Grey's hours)")
    const again = await callTool("log_time", { engagementId: graph, hours: 8, collaborator: "Gina Grey" })
    expect(again.payload).toMatchObject({ change: "unchanged", hours: 8 })
    expect(await hoursOn(graph, today)).toEqual([[gina, 8], [null, 5]])
    const mine = await callTool("log_time", { engagementId: graph, hours: 5 })
    expect(mine.payload).toMatchObject({ who: "you", collaboratorId: null, dayTotalHours: 5 })
    expect(mine.payload.summary).toContain("(your hours)")
    // The month is everyone's, and says so once someone else is in it.
    expect(mine.payload.summary).toMatch(/\d{4}-\d{2}, everyone: /)
    expect((await audit("log_time", 4))[1]).toMatchObject({ result: "ok", documentIds: [`${graph}_${today}_${gina}`] })
  })

  it("holds the same replace rule and 8-hour day, naming whose hours it refuses", async () => {
    const conflict = await refusal("log_time", { engagementId: graph, hours: 2, collaborator: "Gina Grey" })
    expect(conflict).toContain("on Graph (Gina Grey's hours) already has 8 hours")
    expect(conflict).toContain("repeat with replace: true and the same collaborator")
    expect(await refusal("log_time", { engagementId: graph, hours: 9, collaborator: "Gina Grey", replace: true })).toContain("on Graph (Gina Grey's hours): That makes 9 h")
    expect(await hoursOn(graph, today)).toEqual([[gina, 8], [null, 5]])
  })

  it("list_time says who worked each row and never counts theirs as yours", async () => {
    const { payload } = await callTool("list_time", { from: today, to: today })
    expect(payload.rows.map((r: Payload) => [r.who, r.hours])).toEqual([["you", 5], ["Gina Grey", 8]])
    expect(payload.byPerson).toEqual([{ who: "you", hours: 5, days: 0.63 }, { who: "Gina Grey", hours: 8, days: 1 }])
    expect(payload.summary).toContain("5 hours yours, 8 hours Gina Grey's")
  })

  it("removes only theirs with hours 0", async () => {
    await callTool("log_time", { engagementId: graph, hours: 0, collaborator: "Gina Grey" })
    expect(await hoursOn(graph, today)).toEqual([[null, 5]])
  })

  it.each([
    ["not assigned to the contract", () => ({ engagementId: graph, hours: 1, collaborator: "Luca Neri" }), "Luca Neri is not on Graph. On it: Gina Grey."],
    ["assigned to no one there", () => ({ engagementId: retainer, hours: 1, collaborator: "Gina Grey" }), "Gina Grey is not on Retainer. Nobody is assigned to it."],
    ["a month before their assignment", () => ({ engagementId: graph, hours: 1, collaborator: "Gina Grey", date: `${older}-07` }), "starts in"],
  ])("refuses one %s", async (_, args, message) => {
    expect(await refusal("log_time", args())).toContain(message)
    expect(await hoursOn(retainer, today)).toEqual([])
  })
})

describe("log_time, a collaborator's limits", () => {
  const log = (args: Record<string, unknown>) => callTool("log_time", { collaborator: "Bea Blu", ...args })
  const before = isoDate(subDays(new Date(), 14))

  it("counts their 8-hour day across clients, and their appendNotes and hours work on a closed contract", async () => {
    expect((await log({ engagementId: hourly, hours: 6 })).isError).toBe(false)
    expect(await refusal("log_time", { engagementId: other, hours: 3, collaborator: "Bea Blu" })).toContain("That makes 9 h on this day across clients")
    await admin.updateEngagement(userId, hourly, { isActive: false, endMonth: today.slice(0, 7) })
    expect((await log({ engagementId: hourly, hours: 7, replace: true })).payload).toMatchObject({ who: "Bea Blu", hours: 7 })
    expect((await callTool("update_engagement", { engagementId: hourly, appendNotes: "After the close." })).isError).toBe(false)
    expect((await contractOf(hourly)).notes).toBe("After the close.")
  })

  it("lets an Inactive person's stored hours be lowered, annotated and removed, and adds none to an empty week", async () => {
    await admin.updateCollaborator(userId, bea, { isActive: false })
    expect((await log({ engagementId: hourly, hours: 5, replace: true })).isError).toBe(false)
    expect((await log({ engagementId: hourly, hours: 5, notes: "Workshop" })).isError).toBe(false)
    expect(await refusal("log_time", { engagementId: hourly, hours: 1, date: before, collaborator: "Bea Blu" })).toContain("Bea Blu is Inactive: no new hours.")
    expect((await log({ engagementId: hourly, hours: 0 })).isError).toBe(false)
    expect(await hoursOn(hourly, today)).toEqual([])
  })

  it("names them where an end moved earlier leaves their hours behind", async () => {
    await admin.updateCollaborator(userId, bea, { isActive: true })
    await log({ engagementId: other, hours: 4 })
    const last = isoDate(subDays(new Date(), 1))
    const moved = await callTool("update_engagement", { engagementId: other, endDate: last })
    expect(moved.payload.hoursAfterEnd).toEqual([{ date: today, hours: 4, who: "Bea Blu" }])
    expect(moved.payload.summary).toContain(`(${today} Bea Blu), and they bill`)
    expect(await refusal("log_time", { engagementId: other, hours: 5, replace: true, collaborator: "Bea Blu" })).toContain(
      "The 4 hours already logged (Bea Blu's hours) can be removed with hours 0 and the same collaborator."
    )
  })
})

describe("delete_meeting", () => {
  it("needs the write scope", async () => {
    const res = await mcp(rpcRequest(readOnlyBearer, "delete_meeting", { meetingId: call, confirm: true }))
    expect(res.status).toBe(403)
  })

  it("shows the meeting without deleting it, deletes on confirm, then says it is gone", async () => {
    const preview = await callTool("delete_meeting", { meetingId: call })
    expect(preview.payload).toMatchObject({ preview: true, before: { id: call, text: "Tests are slipping." } })
    expect(preview.payload.notes).toEqual([`The contract's status goes from yellow since ${prev}-20 to green since ${prev}-02.`])
    expect((await admin.getMeetings(userId)).map((m) => m.id)).toContain(call)

    const done = await callTool("delete_meeting", { meetingId: call, confirm: true })
    expect(done.payload.summary).toContain(`Deleted the meeting on ${prev}-20 at 10:30 (Nordwind, Graph)`)
    expect((await admin.getMeetings(userId)).map((m) => m.id)).not.toContain(call)
    expect(await refusal("delete_meeting", { meetingId: call, confirm: true })).toContain("already gone")

    const rows = await audit("delete_meeting", 3)
    expect(rows.map((r) => [r.result, r.preview ?? false])).toEqual([["ok", true], ["ok", false], ["error", false]])
    expect(rows[1].documentIds).toEqual([call])
  })
})

/** The refusal of the input schema: plain text, not the tools' JSON. */
async function schemaRefusal(name: string, args: Record<string, unknown>): Promise<string> {
  const res = await mcp(rpcRequest(writeBearer, name, args))
  const dataLine = (await res.text()).split("\n").find((l) => l.startsWith("data: "))!
  const rpc = JSON.parse(dataLine.slice(6)) as { result: { isError?: boolean; content: [{ text: string }] } }
  expect(rpc.result.isError).toBe(true)
  return rpc.result.content[0].text
}

describe("update_engagement, the Edit form's terms", () => {
  const mon = (ym: string) => format(parseISO(`${ym}-01`), "MMM yyyy")
  let vela = ""
  const make = async (name: string, extra: Record<string, unknown> = {}) =>
    (await admin.createEngagement(userId, { clientId: vela, name, vatApplicable: true, dailyRate: 500, contractedDays: 40, defaultDaysPerMonth: 8, startMonth: prev, ...extra })).id
  beforeAll(async () => {
    vela = (await admin.createClient(userId, { name: "Vela" })).id
  })

  it("changes start month, days per month, signed days and VAT, with the form's repricing warnings", async () => {
    const id = await make("Terms")
    const { isError, payload } = await callTool("update_engagement", {
      engagementId: id, startMonth: older, contractedDays: 60, vatApplicable: false, defaultDaysPerMonth: 5,
    })
    expect(isError).toBe(false)
    expect(await contractOf(id)).toMatchObject({ startMonth: older, contractedDays: 60, vatApplicable: false, defaultDaysPerMonth: 5 })
    expect(payload.changed).toEqual(["vatApplicable", "contractedDays", "defaultDaysPerMonth", "startMonth"])
    expect(payload.summary).toBe(
      `Contract Terms (Vela): VAT off (was on), signed 60 days (was 40 days), 5 days/month (was 8 days), starts ${older} (was ${prev}).` +
        " Changes VAT on every month since the start; a VAT change is usually a new contract." +
        ` Changed every past month not confirmed with Use: ${mon(older)}–${mon(prev)}. To keep them as they were, set 8 days/month again, confirm them in Edit Plan on Projections, then change it.` +
        " Months that ran over budget can bill again."
    )
  })

  it("takes hours on an hourly contract, and clears the budget", async () => {
    const id = await make("Hours terms", { unit: "hour", startMonth: next })
    await callTool("update_engagement", { engagementId: id, contractedDays: 80, defaultDaysPerMonth: 40 })
    expect(await contractOf(id)).toMatchObject({ contractedDays: 10, defaultDaysPerMonth: 5 })
    await callTool("update_engagement", { engagementId: id, contractedDays: null })
    expect((await contractOf(id)).contractedDays).toBeNull()
  })

  it.each<[string, Record<string, unknown>, Record<string, unknown>, string]>([
    ["no cap over added days", { amendments: [{ from: today.slice(0, 7), dailyRate: null, addedDays: 10, lastDay: null, lastDayBefore: null, note: null }] }, { contractedDays: null },
      "Amendments add 10 days to this budget, so it can't become time and materials. Remove them with amend_contract remove first."],
    ["a start after the end", { endMonth: today.slice(0, 7) }, { startMonth: next },
      `Start month ${next} is after the contract's last month (${today.slice(0, 7)}): pass endDate or endMonth too, from ${next} on.`],
    ["more days a month than one holds", {}, { defaultDaysPerMonth: 40 }, "A month holds at most 31 days: 40 days is more."],
  ])("refuses %s, and writes nothing", async (label, stored, args, message) => {
    const id = await make(label)
    if (Object.keys(stored).length) await admin.updateEngagement(userId, id, stored)
    const before = await contractOf(id)
    expect(await refusal("update_engagement", { engagementId: id, ...args })).toBe(message)
    expect(await contractOf(id)).toEqual(before)
  })

  it("names an argument it does not take instead of dropping it, and says where the client is changed", async () => {
    const id = await make("Strict")
    const error = await schemaRefusal("update_engagement", { engagementId: id, clientId: orsa, name: "Moved" })
    expect(error).toContain("update_engagement takes no clientId: nothing was written. The client of a contract is changed on the contract page.")
    expect((await contractOf(id)).name).toBe("Strict")
    expect(await refusal("update_engagement", { engagementId: id })).toContain("The client is changed on the contract page.")
  })

  it("does not add the same paragraph twice", async () => {
    const id = await make("Retry", { notes: "Start." })
    await callTool("update_engagement", { engagementId: id, appendNotes: "Go live in March." })
    const again = await callTool("update_engagement", { engagementId: id, appendNotes: "Go live in March." })
    expect(again.isError).toBe(false)
    expect(again.payload.summary).toBe("Nothing written. The notes of contract Retry already end with that paragraph.")
    expect(again.payload.changed).toEqual([])
    expect((await contractOf(id)).notes).toBe("Start.\n\nGo live in March.")
  })
})

describe("log_meeting, the same call again", () => {
  it("writes nothing and returns the one already there", async () => {
    const args = { engagementId: retainer, date: `${prev}-12`, time: "10:30", health: "yellow", text: "Tests slip two weeks." }
    const first = await callTool("log_meeting", args)
    const again = await callTool("log_meeting", args)
    expect(again.isError).toBe(false)
    expect(again.payload.meeting.id).toBe(first.payload.meeting.id)
    expect(again.payload.summary).toBe(
      `Nothing written. Already filed: meeting on ${prev}-12 at 10:30 for Nordwind, contract Retainer. update_meeting changes it. If there were two calls, give it another time.`
    )
    const other = await callTool("log_meeting", { ...args, time: "16:00" })
    expect(other.payload.meeting.id).not.toBe(first.payload.meeting.id)
    expect((await admin.getMeetings(userId)).filter((m) => m.engagementId === retainer)).toHaveLength(2)
  })
})

describe("log_meeting, a status said again after another meeting", () => {
  it("writes it, so the status changes back, and a retry of that one writes nothing", async () => {
    const clientId = (await admin.createClient(userId, { name: "Faro" })).id
    const id = (await admin.createEngagement(userId, { clientId, name: "Flapping", vatApplicable: true, dailyRate: 500, defaultDaysPerMonth: 5 })).id
    const say = (health: string, text: string) => callTool("log_meeting", { engagementId: id, date: `${prev}-12`, health, text })
    await say("red", "Down.")
    await say("green", "Up.")
    expect((await say("red", "Down.")).payload.contractHealth.health).toBe("red")
    expect((await say("red", "Down.")).payload.summary).toMatch(/^Nothing written/)
    expect((await admin.getMeetings(userId)).filter((m) => m.engagementId === id)).toHaveLength(3)
  })
})

describe("list_meetings past the reply size", () => {
  const long = "x".repeat(20_000)
  let ids: string[] = []
  let id = ""
  beforeAll(async () => {
    const clientId = (await admin.createClient(userId, { name: "Molo" })).id
    id = (await admin.createEngagement(userId, { clientId, name: "Long calls", vatApplicable: true, dailyRate: 500, defaultDaysPerMonth: 5 })).id
    ids = []
    for (const day of ["01", "02", "03"]) {
      ids.push((await admin.createMeeting(userId, { clientId, engagementId: id, date: `${older}-${day}`, time: null, health: null, text: long })).id)
    }
  })

  it("shortens the texts after the first ones, and returns one whole by id", async () => {
    const { payload } = await callTool("list_meetings", { engagementId: id })
    expect(payload.meetings.map((m: Payload) => m.text)).toEqual([
      long,
      ...[ids[1], ids[0]].map((m) => `${long.slice(0, 500)}… [shortened: 20000 characters in all, list_meetings with meeting "${m}" returns it whole]`),
    ])
    const one = await callTool("list_meetings", { meeting: ids[0] })
    expect(one.payload.meeting).toMatchObject({ id: ids[0], text: long })
    expect(await refusal("list_meetings", { meeting: "nope" })).toBe('No meeting has the id "nope". list_meetings gives them.')
  })

  it("get_engagement points at that call", async () => {
    const { payload } = await callTool("get_engagement", { engagementId: id })
    expect(payload.lastMeeting.text).toContain(`list_meetings with meeting "${ids[2]}" returns it whole`)
  })
})

describe("get_engagement, who is on the contract", () => {
  it("lists collaborators with rate and days a month in the contract's unit, as the Terms do", async () => {
    expect((await callTool("get_engagement", { engagementId: graph })).payload.collaborators).toEqual([
      { name: "Gina Grey", dailyRate: 320, defaultDaysPerMonth: 2, from: prev, until: null },
    ])
    expect((await callTool("get_engagement", { engagementId: hourly })).payload.collaborators).toEqual([
      { name: "Bea Blu", hourlyRate: 37.5, defaultHoursPerMonth: 16, from: prev, until: null },
    ])
  })
})
