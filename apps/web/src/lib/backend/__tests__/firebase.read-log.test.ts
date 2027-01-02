/**
 * The read log through the real adapter — runs against the Firebase Emulator Suite.
 *
 * Own file: one user, signed in once and never signed out (see firebase.freshness.test.ts).
 */
import { readLog } from "@alter-ego/kernel/read-log"
import { createUserWithEmailAndPassword } from "firebase/auth"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { createFirebaseAdapter } from "@/lib/backend/firebase"
import { getFirebaseAuth } from "@/lib/firebase-client"

const db = createFirebaseAdapter().db
let uid: string
let accountId: string

beforeAll(async () => {
  uid = (await createUserWithEmailAndPassword(getFirebaseAuth(), `read-log-${Date.now()}@example.com`, "Test1234!")).user.uid
  const client = await db.createClient(uid, { name: "Acme" })
  const solution = await db.createSolution(uid, { clientId: client.id, name: "Portal" })
  const account = await db.createAccount(uid, { name: "Checking", type: "checking", currency: "EUR", balance: 100, color: "#000000", icon: "wallet" })
  accountId = account.id
  for (const text of ["One", "Two", "Three"]) {
    await db.createJournalEntry(uid, { clientId: client.id, solutionId: solution.id, date: "2026-11-07", text })
    await db.createTransaction(uid, { accountId: account.id, type: "expense", amount: 10, currency: "EUR", date: new Date(2026, 10, 7), description: text })
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const read = async () => {
  readLog.length = 0
  await db.getJournal(uid)
  await db.getTransactions(uid, { limit: 2 })
  return readLog.map(({ label, docs }) => ({ label, docs })).sort((a, b) => a.label.localeCompare(b.label))
}

// Neither write reads anything but the document it just wrote.
const write = async () => {
  readLog.length = 0
  await db.createClient(uid, { name: "Globex" }) // the app adapter's readBack
  await db.createAccount(uid, { name: "Savings", type: "savings", currency: "EUR", balance: 0, color: "#000000", icon: "wallet" }) // the finance adapter's
  return readLog.map(({ label, docs }) => ({ label, docs }))
}

describe("firebase — the read log", () => {
  it("says each read's collection and documents when the switch is on", async () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "read-log" ? "1" : null) })
    expect(await read()).toEqual([
      { label: "journal", docs: 3 },
      { label: "transactions", docs: 2 },
      // a count returns a number, no documents
      { label: "transactions count", docs: 0 },
    ])
  })

  it("says 1 for a document that is there and 0 for one that is not", async () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "read-log" ? "1" : null) })
    readLog.length = 0
    await db.getAccount(uid, accountId) // the finance adapter's getDoc
    await db.getCompanySettings(uid) // the app adapter's getDoc; never saved, so no document
    expect(readLog.map(({ label, docs }) => ({ label, docs }))).toEqual([
      { label: "accounts", docs: 1 },
      { label: "company_settings", docs: 0 },
    ])
  })

  it("says the re-read after a write", async () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "read-log" ? "1" : null) })
    expect(await write()).toEqual([
      { label: "clients", docs: 1 },
      { label: "accounts", docs: 1 },
    ])
  })

  it("logs nothing when the switch is off", async () => {
    expect(await read()).toEqual([])
    expect(await write()).toEqual([])
  })
})
