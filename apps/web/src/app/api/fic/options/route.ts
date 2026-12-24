import { ficCompany } from "@/lib/fic/client"
import { ficClientByVat, ficPaymentAccounts, ficPaymentMethods, ficVatTypes } from "@/lib/fic/documents"
import { ficCaller, ficFailure, ficInvoice, ficReply } from "@/lib/fic/route"

import type { FicOptions } from "@/types/fic"

export const runtime = "nodejs"

/** What the review needs before anything is written: the customer in Fatture in Cloud, and its lists. Owner only. */
export async function GET(request: Request): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    const found = await ficInvoice(userId, new URL(request.url).searchParams.get("invoice") ?? "")
    if (!found) return ficReply({ error: "not_found" }, 404)
    const name = found.client?.name ?? ""
    const vatNumber = found.client?.vatNumber ?? null
    const { id } = await ficCompany()
    const client = await ficClientByVat(id, vatNumber)
    if (!client) return ficReply({ state: "client_missing", name, vatNumber } satisfies FicOptions)

    const [vatTypes, methods, accounts] = await Promise.all([ficVatTypes(id), ficPaymentMethods(id), ficPaymentAccounts(id)])
    return ficReply({
      state: "ready",
      client: { name: client.name, vatNumber: vatNumber! },
      vatTypes,
      methods: methods.map((m) => ({ id: m.id, name: m.name, isDefault: !!m.is_default, defaultAccountId: m.default_payment_account?.id ?? null })),
      accounts,
    } satisfies FicOptions)
  } catch (error) {
    return ficFailure(error)
  }
}
