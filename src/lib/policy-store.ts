// The policy gate in the renderer (docs/plan/active/PR4_POLICY_GATE.md): the files as main reads
// them, the decisions of each session (from PolicyDecision events: the chat's tool rows, the
// agent panel) and the 7-day counts. Its own store: decisions never touch the agent graph.
import { create } from "zustand"
import type { AgentEvent } from "./agent-graph"
import type { Decision, PolicyState } from "./policy/types"

export interface PaneDecision {
  sessionId: string // the agent session it was in (a pane can run several, one after another)
  toolUseId?: string
  tool: string
  decision: Decision
  rule: string
  source?: string
  at: number
}

const KEEP = 200 // per pane

interface PolicyStore {
  state: PolicyState | null
  counts: Record<string, Record<string, number>> // project ("" none) → rule → 7 days
  decisions: Record<string, PaneDecision[]> // pane (a terminal's session id, a chat's entry id)
  setState(s: PolicyState): void
  setCounts(c: Record<string, Record<string, number>>): void
  /** PolicyDecision events into each pane's list (others ignored); same reference when none. */
  applyEvents(events: AgentEvent[], now?: number): void
  dropPanes(ids: string[]): void
}

export const usePolicy = create<PolicyStore>((set, get) => ({
  state: null,
  counts: {},
  decisions: {},
  setState: (state) => set({ state }),
  setCounts: (counts) => set({ counts }),
  applyEvents: (events, now = Date.now()) => {
    let next: Record<string, PaneDecision[]> | null = null
    for (const ev of events) {
      if (ev.event !== "PolicyDecision" || !ev.policy || !ev.paneId) continue
      next ??= { ...get().decisions }
      const list = next[ev.paneId] ?? []
      const d: PaneDecision = {
        sessionId: ev.sessionId,
        toolUseId: ev.toolUseId,
        tool: ev.toolName ?? "",
        decision: ev.policy.decision,
        rule: ev.policy.rule,
        source: ev.policy.source,
        at: now,
      }
      next[ev.paneId] = [...list, d].slice(-KEEP)
    }
    if (next) set({ decisions: next })
  },
  dropPanes: (ids) => {
    const cur = get().decisions
    if (!ids.some((id) => id in cur)) return
    const next = { ...cur }
    for (const id of ids) delete next[id]
    set({ decisions: next })
  },
}))

/** A pane's decisions by rule: what each rule did in that session (the agent panel). */
export function rulesInPane(
  ds: readonly PaneDecision[],
  sessionId?: string, // only this session's
): { rule: string; decision: Decision; count: number; last: number }[] {
  const by = new Map<string, { rule: string; decision: Decision; count: number; last: number }>()
  for (const d of ds) {
    if (sessionId && d.sessionId !== sessionId) continue
    const r = by.get(d.rule)
    if (r) by.set(d.rule, { ...r, count: r.count + 1, last: d.at, decision: d.decision })
    else by.set(d.rule, { rule: d.rule, decision: d.decision, count: 1, last: d.at })
  }
  return [...by.values()].sort((a, b) => b.last - a.last)
}
