import { ficReview } from "@/lib/fic/actions"
import { ficCaller, ficFailure, ficReply } from "@/lib/fic/route"

export const runtime = "nodejs"

/** What the review needs before anything is written: the customer in Fatture in Cloud, and its lists. Owner only. */
export async function GET(request: Request): Promise<Response> {
  const userId = await ficCaller(request)
  if (typeof userId !== "string") return userId
  try {
    const review = await ficReview(userId, new URL(request.url).searchParams.get("invoice") ?? "")
    if (review.state === "not_found") return ficReply({ error: "not_found" }, 404)
    return ficReply(review.state === "ready" ? review.options : review)
  } catch (error) {
    return ficFailure(error)
  }
}
