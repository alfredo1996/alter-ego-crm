import { ficCompany } from "@/lib/fic/client"
import { ficClientsByVat, ficPaymentAccounts, ficPaymentMethods, ficVatTypes } from "@/lib/fic/documents"
import { clientStop, ficCaller, ficFailure, ficInvoice, ficReply } from "@/lib/fic/route"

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
    const matches = await ficClientsByVat(id, vatNumber)
    if (matches.length !== 1) return ficReply(clientStop(matches, name, vatNumber) satisfies FicOptions)
    const [client] = matches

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
