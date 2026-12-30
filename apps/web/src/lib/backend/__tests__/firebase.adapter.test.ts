/**
 * Firebase adapter contract tests — runs against the Firebase Emulator Suite.
 *
 * Requires (run before `pnpm test:firebase`):
 *   firebase emulators:start --only auth,firestore
 *
 * The vitest.emulator.ts config handles:
 *  - Setting fake NEXT_PUBLIC_FIREBASE_* env vars
 *  - Connecting the SDK to localhost:9099 (Auth) and localhost:8080 (Firestore)
 *  - Clearing all emulator data before the test run
 */
import { createFirebaseFinance } from "@alter-ego/finance/adapter-firebase"
import { initializeApp, deleteApp } from "firebase/app"
import { connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, getAuth, signInWithEmailAndPassword } from "firebase/auth"
import { addDoc, collection, connectFirestoreEmulator, doc, getDocFromServer, getDocs, getFirestore, runTransaction, setDoc, Timestamp, type DocumentReference, type Transaction } from "firebase/firestore"
import { describe, expect, it, vi } from "vitest"

import { createFirebaseAdapter } from "@/lib/backend/firebase"
import { setInvoiceFic } from "@/lib/backend/firebase-admin"
import { CLIENT_HAS_FIC } from "@/lib/cash-book"
import { getAdminFirestore } from "@/lib/firebase-admin-client"
import { getFirebaseAuth, getFirebaseDb } from "@/lib/firebase-client"

import { describeAdapterContract } from "./adapter-contract"
import { emulatorHosts } from "./emulator-hosts"

import type * as FirestoreSdk from "firebase/firestore"

// The real SDK, with a runTransaction one test can make fail the way a lost race does.
vi.mock("firebase/firestore", async (importOriginal) => {
  const real = await importOriginal<typeof FirestoreSdk>()
  return { ...real, runTransaction: vi.fn(real.runTransaction) }
})

describeAdapterContract("firebase", async () => {
  const email = `contract-${Date.now()}@example.com`
  const password = "Test1234!"

  const auth = getFirebaseAuth()
  const { user } = await createUserWithEmailAndPassword(auth, email, password)

  const adapter = createFirebaseAdapter()

  return {
    db: adapter.db,
    files: adapter.files,
    userId: user.uid,
    otherUserId: "nonexistent-user-isolation-test",
    // Through the client SDK with rules enforced: exactly what the old app bundle writes.
    seedLegacyTask: async (engagementId, title) =>
      (
        await addDoc(collection(getFirebaseDb(), `users/${user.uid}/tasks`), {
          userId: user.uid, engagementId, title, dueDate: null, notes: null, isDone: false,
          createdAt: new Date(), updatedAt: new Date(),
        })
      ).id,
    seedLegacyInvoice: async (engagementId, number) =>
      (
        await addDoc(collection(getFirebaseDb(), `users/${user.uid}/invoices`), {
          userId: user.uid, engagementId, number, yearMonth: "2027-01", amount: 1000, vat: 220,
          dueDate: null, paidDate: null, createdAt: new Date(), updatedAt: new Date(),
        })
      ).id,
    // A raw document with the one `file` key, written with the rules out of the way: what a row saved before several files holds.
    seedLegacyFile: async (target, file) => {
      const ref = getAdminFirestore().collection(`users/${user.uid}/${target === "cost" ? "company_expenses" : "invoices"}`).doc()
      const stored = { path: file.path, name: file.name, kind: file.kind, size: file.size, uploadedAt: file.uploadedAt }
      await ref.set(
        target === "cost"
          ? { userId: user.uid, description: "Legacy", category: "other", amount: 10, date: new Date(), isRecurring: false, file: stored, createdAt: new Date(), updatedAt: new Date() }
          : { userId: user.uid, clientId: "c1", number: "L1", yearMonth: "2027-01", amount: 100, vat: 22, file: stored, createdAt: new Date(), updatedAt: new Date() },
      )
      return ref.id
    },
    legacyBalanceSnapshots: {
      seed: async () => {
        await addDoc(collection(getFirebaseDb(), `users/${user.uid}/account_balance_snapshots`), {
          userId: user.uid, accountId: "gone", balance: 100, date: new Date(), createdAt: new Date(),
        })
      },
      count: async () =>
        (await getDocs(collection(getFirebaseDb(), `users/${user.uid}/account_balance_snapshots`))).size,
    },
    seedNetWorthSnapshot: async (date, netWorth) => {
      const id = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
      await setDoc(doc(getFirebaseDb(), `users/${user.uid}/net_worth_snapshots/${id}`), {
        userId: user.uid, date: Timestamp.fromDate(new Date(date.getFullYear(), date.getMonth(), date.getDate())),
        totalAssets: netWorth, totalLiabilities: 0, netWorth,
      })
    },
    cleanup: async () => {
      // Delete the test user — Firestore subcollection docs are cleaned by
      // the globalSetup teardown at the end of the full run
      await deleteUser(user).catch(() => {})
    },
  }
})

describe("firebase adapter, a document written before kind, target and steps existed", () => {
  it("reads as a product with no target and no steps", async () => {
    const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), `legacy-solution-${Date.now()}@example.com`, "Test1234!")
    // Through the client SDK with rules enforced: exactly what the old app bundle wrote.
    await addDoc(collection(getFirebaseDb(), `users/${user.uid}/solutions`), {
      userId: user.uid, clientId: "c1", engagementId: null, name: "Old graph", status: "building", domain: null,
      stack: [], sections: {}, entities: [], relations: [], createdAt: new Date(), updatedAt: new Date(),
    })
    const [old] = await createFirebaseAdapter().db.getSolutions(user.uid)
    expect(old).toMatchObject({ name: "Old graph", kind: "product", target: null, steps: [] })
    await deleteUser(user).catch(() => {})
  })
})

// The link is written by the server and read by the page: the client mapping is what the sheet's lock reads.
describe("firebase — a linked invoice through the client adapter", () => {
  it("reads the link back, and neither it nor its client can be deleted", async () => {
    const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), `fic-${Date.now()}@example.com`, "Test1234!")
    const { db } = createFirebaseAdapter()
    const client = await db.createClient(user.uid, { name: "Nordwind" })
    const { id } = await db.createInvoice(user.uid, { clientId: client.id, number: "14/2026", yearMonth: "2026-12", amount: 100, vat: 22 })
    const sdi = { status: "discarded", reason: "Invalid VAT number", code: "00305", date: "2026-12-31", checkedAt: new Date("2026-12-31T12:00:00.000Z") }
    const fic = { documentId: 901, companyId: 1, createdAt: new Date("2026-12-31T10:00:00.000Z"), sentAt: new Date("2026-12-31T11:00:00.000Z"), sdi, corrects: "i-13", noticed: true as const }
    await setInvoiceFic(user.uid, id, fic, "14")

    const read = async () => (await db.getInvoices(user.uid)).find((i) => i.id === id)
    expect(await read()).toMatchObject({ number: "14", fic })
    await expect(db.deleteInvoice(user.uid, id)).rejects.toThrow()
    await expect(db.deleteClient(user.uid, client.id)).rejects.toThrow(CLIENT_HAS_FIC)
    expect(await read()).toBeDefined()
  })
})

// Two tabs or two devices: separate apps, so neither sees the other's cache or pending writes.
describe("firebase adapter, two devices posting the due payments at the same instant", () => {
  it("posts each due date once, ten times over", async () => {
    const email = `two-devices-${Date.now()}@example.com`
    const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), email, "Test1234!")
    const first = createFirebaseAdapter().db

    const hosts = emulatorHosts()
    const app = initializeApp(getFirebaseAuth().app.options, "second-device")
    const auth = getAuth(app)
    connectAuthEmulator(auth, `http://${hosts.auth}`, { disableWarnings: true })
    const firestore = getFirestore(app)
    const [host, port] = hosts.firestore.split(":")
    connectFirestoreEmulator(firestore, host, Number(port))
    await signInWithEmailAndPassword(auth, email, "Test1234!")
    const second = createFirebaseFinance(() => firestore)

    const results: { transactions: number; balance: number | undefined; month: number }[] = []
    for (let i = 0; i < 10; i++) {
      const account = await first.createAccount(user.uid, { name: `Run ${i}`, type: "checking", currency: "EUR", balance: 1000 })
      const rule = await first.createRecurringTransaction(user.uid, {
        accountId: account.id, type: "expense", amount: 100, currency: "EUR", description: `Run ${i}`,
        frequency: "monthly", startDate: new Date(2026, 0, 10), endDate: new Date(2026, 2, 10),
      })
      await Promise.all([first.generateDue(user.uid, new Date(2026, 2, 20)), second.generateDue(user.uid, new Date(2026, 2, 20))])
      results.push({
        transactions: (await first.getRecurringHistory(user.uid, rule.id)).length,
        balance: (await first.getAccount(user.uid, account.id))?.balance,
        month: (await first.getMonthlyTotals(user.uid, "2026-01", "2026-01"))["2026-01"].total,
      })
    }

    // January's total counts the expenses of every run so far: 100 more each time.
    expect(results).toEqual(results.map((_, i) => ({ transactions: 3, balance: 700, month: 100 * (i + 1) })))
    await deleteApp(app)
    await deleteUser(user).catch(() => {})
  }, 120_000)
})

// With a long backlog the loser can use up runTransaction's five attempts, one per date the other wins.
describe("firebase adapter, a transaction that gives up while posting the due payments", () => {
  const dueRule = async () => {
    const { user } = await createUserWithEmailAndPassword(getFirebaseAuth(), `gave-up-${Date.now()}@example.com`, "Test1234!")
    const db = createFirebaseAdapter().db
    const account = await db.createAccount(user.uid, { name: "Lost", type: "checking", currency: "EUR", balance: 1000 })
    await db.createRecurringTransaction(user.uid, {
      accountId: account.id, type: "expense", amount: 100, currency: "EUR", description: "Lost",
      frequency: "monthly", startDate: new Date(2026, 0, 10), endDate: new Date(2026, 2, 10),
    })
    return { user, db, account, run: () => db.generateDue(user.uid, new Date(2026, 2, 20)) }
  }
  // The last attempt: it reads, `meanwhile` happens, and the commit is refused.
  const giveUpOnce = (meanwhile?: () => Promise<unknown>) => {
    const failure = Object.assign(new Error("the stored version does not match the required base version"), { code: "failed-precondition" })
    vi.mocked(runTransaction).mockImplementationOnce(async (_, attempt) => {
      await attempt({ get: (ref: DocumentReference) => getDocFromServer(ref), set: () => {}, update: () => {} } as unknown as Transaction)
      await meanwhile?.()
      throw failure
    })
    return failure
  }

  it("is not an error when another session moved the rule on", async () => {
    const { user, db, account, run } = await dueRule()
    giveUpOnce(run)

    expect(await run()).toEqual([])
    expect((await db.getAccount(user.uid, account.id))?.balance).toBe(700)
    await deleteUser(user).catch(() => {})
  })

  it("is still an error when the rule has not moved", async () => {
    const { user, run } = await dueRule()
    const failure = giveUpOnce()

    await expect(run()).rejects.toBe(failure)
    await deleteUser(user).catch(() => {})
  })
})
