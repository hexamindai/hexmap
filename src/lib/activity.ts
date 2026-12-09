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
