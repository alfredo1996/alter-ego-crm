/** What `GET /api/fic/status` answers, sent by the server route and parsed by the page. */
import { z } from "@/lib/zod"

const refusal = z.enum(["token", "scope", "forbidden", "several_companies", "unknown_company", "no_company"])
export type FicRefusal = z.infer<typeof refusal>

export const ficStatusSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("connected"), company: z.string() }),
  z.object({ state: z.literal("not_set_up") }),
  // `scope` when the missing one is known; `message` is Fatture in Cloud's own wording of a refusal.
  z.object({ state: z.literal("refused"), reason: refusal, scope: z.string().optional(), message: z.string().optional() }),
])
export type FicStatus = z.infer<typeof ficStatusSchema>
