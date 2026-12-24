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
