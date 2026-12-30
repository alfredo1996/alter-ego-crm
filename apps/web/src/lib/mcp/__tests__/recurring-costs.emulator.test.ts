/**
 * Recurring costs over MCP — end to end through the route handler, real Firestore: add, a new price from a month,
 * an end month, read back, and the Plan counting each as it counts the same cost written the way the form writes it.
 *
 * Its own users, so nothing here reaches the other files' Plan. Runs under the Firebase emulator
 * (vitest.emulator.ts).
 */
import { isoDate } from "@alter-ego/kernel/dates"
import { addMonths, format, startOfMonth } from "date-fns"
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

const start = startOfMonth(new Date())
const month = (k: number) => format(addMonths(start, k), "yyyy-MM")

async function mintToken(idToken: string): Promise<string> {
  const post = (path: string, body: unknown) =>
    new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const scope = "data:read data:write"
  const reg = await register(post("/api/oauth/register", { client_name: "test", redirect_uris: [REDIRECT] }))
  const { client_id: clientId } = (await reg.json()) as { client_id: string }
  const auth = await approve(
    post("/api/oauth/authorize", { idToken, clientId, redirectUri: REDIRECT, scope, codeChallenge: await s256(VERIFIER), codeChallengeMethod: "S256" }),
  )
  const { code } = (await auth.json()) as { code: string }
  const tok = await token(
    new Request(`${ORIGIN}/api/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: clientId, redirect_uri: REDIRECT }),
    }),
  )
  return ((await tok.json()) as { access_token: string }).access_token
}

type User = { uid: string; bearer: string }
async function newUser(tag: string): Promise<User> {
  const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), `mcp-recurring-${tag}-${Date.now()}@example.com`, "Test1234!")
  return { uid: user.uid, bearer: await mintToken(await user.getIdToken()) }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payload = Record<string, any>

async function call(user: User, name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; payload: Payload }> {
  const res = await mcp(
    new Request(`${ORIGIN}/api/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${user.bearer}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
  )
  const line = (await res.text()).split("\n").find((l) => l.startsWith("data: "))!
  const rpc = JSON.parse(line.slice(6)) as { result: { isError?: boolean; content: [{ text: string }] } }
  return { isError: rpc.result.isError ?? false, payload: JSON.parse(rpc.result.content[0].text) as Payload }
}

let tools: User
let form: User
beforeAll(async () => {
  tools = await newUser("tools")
  form = await newUser("form")
})

describe("recurring costs over MCP", () => {
  it("adds, reprices and ends one, and the Plan counts it as the form's", async () => {
    const added = await call(tools, "add_recurring_cost", { description: "Accountant", amount: 300, vat: 66, category: "accountant", date: isoDate(start), everyMonths: 3 })
    expect(added.isError).toBe(false)
    const changed = await call(tools, "update_recurring_cost", {
      cost: added.payload.id, priceChanges: [{ from: month(5), amount: 360 }], endMonth: month(9), confirm: true,
    })
    expect(changed.isError).toBe(false)

    const listed = await call(tools, "list_recurring_costs")
    expect(listed.payload.costs).toMatchObject([
      { id: added.payload.id, amount: 300, vat: 66, everyMonths: 3, endMonth: month(9), priceChanges: [{ from: month(5), amount: 360 }], countedInPaidMonths: true },
    ])

    await admin.createCompanyExpense(form.uid, {
      description: "Accountant", category: "accountant", amount: 300, vat: 66, date: new Date(`${isoDate(start)}T00:00:00`), isRecurring: true,
      recurrenceMonths: 3, accountId: null, paidByOwner: false, recurringExpenseId: null, documentRef: null, project: null, notes: null,
      collaboratorId: null, engagementId: null, forMonth: null, endMonth: month(9), priceChanges: [{ from: month(5), amount: 360 }], countedWhenPaid: true,
    })
    const [mine, theirs] = await Promise.all([call(tools, "get_plan"), call(form, "get_plan")])
    expect(mine.payload.months).toEqual(theirs.payload.months)
    // Paid in months 0, 3, 6 and 9, at the new price from month 5.
    expect(mine.payload.months.slice(0, 7).map((m: Payload) => m.costs.other)).toEqual([300, 0, 0, 300, 0, 0, 360])
  })

  it("writes nothing for an end before the start or two changes in one month", async () => {
    const before = await admin.getCompanyExpenses(tools.uid)
    for (const input of [{ endMonth: month(-1) }, { priceChanges: [{ from: month(2), amount: 1 }, { from: month(2), amount: 2 }] }]) {
      const refused = await call(tools, "update_recurring_cost", { cost: before[0].id, ...input, confirm: true })
      expect(refused.isError).toBe(true)
      expect(refused.payload.error).not.toContain("Preview first")
      expect((await call(tools, "add_recurring_cost", { description: "Other", amount: 1, category: "other", date: isoDate(start), ...input })).isError).toBe(true)
    }
    expect(await admin.getCompanyExpenses(tools.uid)).toEqual(before)
  })
})
