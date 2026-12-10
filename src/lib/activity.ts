// Activity's outcomes (docs/plan/active/PR6_APPROVALS_ACTIVITY.md): what a logged decision says
// happened, and by whom. Pure.
import type { DecisionRecord } from "./policy/types"

export type Outcome = "blocked" | "asked" | "allowed" | "you-allowed" | "you-denied"
export const OUTCOMES: { o: Outcome; label: string }[] = [
  { o: "blocked", label: "Blocked" },
  { o: "asked", label: "Asked" },
  { o: "you-allowed", label: "Allowed by you" },
  { o: "you-denied", label: "Denied by you" },
  { o: "allowed", label: "Allowed by a rule" },
]

/** What a record says happened. */
export function outcomeOf(r: DecisionRecord): Outcome {
  if (r.by === "you") return r.answer === "denied" ? "you-denied" : "you-allowed"
  return r.decision === "block" ? "blocked" : r.decision === "ask" ? "asked" : "allowed"
}

/** The page's views (the canvas): everything, what asked you (and how you answered), blocked. */
export type ActivityView = "all" | "asked" | "blocked"
export const VIEWS: { v: ActivityView; label: string }[] = [
  { v: "all", label: "Everything" },
  { v: "asked", label: "Asked you" },
  { v: "blocked", label: "Blocked" },
]

/** A record is in the view. */
export function inView(r: DecisionRecord, v: ActivityView): boolean {
  const o = outcomeOf(r)
  if (v === "blocked") return o === "blocked"
  if (v === "asked") return o === "asked" || o === "you-allowed" || o === "you-denied"
  return true
}
