/** What `GET /api/fic/status` answers, read by the server route and by the pages. */
export type FicRefusal = "token" | "scope" | "forbidden" | "several_companies" | "unknown_company" | "no_company"

export type FicStatus =
  | { state: "connected"; company: string }
  | { state: "not_set_up" }
  /** `scope` when Fatture in Cloud names the missing one; `message` is its own wording of a refusal. */
  | { state: "refused"; reason: FicRefusal; scope?: string; message?: string }
