import { describe, expect, it } from "vitest"

import { CLIENT_HAS_FIC } from "@/lib/cash-book"

import { createMockAdapter, __resetMockState, __seedLegacyInvoice, __seedLegacyTask } from "../mock"
import { describeAdapterContract, describeInvoiceFicContract } from "./adapter-contract"

import type { CrmServerAdapter, DatabaseAdapter } from "../types"

describeAdapterContract("mock", async () => {
  __resetMockState()
  return {
    db: createMockAdapter().db,
    files: createMockAdapter().files,
    userId: "contract-user-1",
    otherUserId: "contract-user-2",
    seedLegacyTask: async (engagementId, title) => __seedLegacyTask("contract-user-1", engagementId, title).id,
    seedLegacyInvoice: async (engagementId, number) => __seedLegacyInvoice("contract-user-1", engagementId, number).id,
    cleanup: async () => {
      __resetMockState()
    },
  }
})

// The mock db holds the server-only halves too; BackendAdapter types it as the client's.
describeInvoiceFicContract("mock", () => createMockAdapter().db as DatabaseAdapter & CrmServerAdapter)

describe("mock — deleting a client with an invoice in Fatture in Cloud", () => {
  it("is refused, keeping both", async () => {
    __resetMockState()
    const db = createMockAdapter().db as DatabaseAdapter & CrmServerAdapter
    const client = await db.createClient("u", { name: "Nordwind" })
    const { id } = await db.createInvoice("u", { clientId: client.id, number: "14", yearMonth: "2026-12", amount: 100, vat: 22 })
    await db.setInvoiceFic("u", id, { documentId: 901, createdAt: new Date(), sentAt: null })
    await expect(db.deleteClient("u", client.id)).rejects.toThrow(CLIENT_HAS_FIC)
    expect(await db.getInvoices("u")).toHaveLength(1)
    expect(await db.getClients("u")).toHaveLength(1)
  })
})
