// The chat sessions' policy gate, off the main thread (docs/plan/active/PR4_POLICY_GATE.md): a
// rule's regex comes from a file anyone can commit, and one that backtracks forever must never
// stall main (every terminal draws through it). Main posts the compiled rules and each call; a
// call past its budget gets no decision and the worker is replaced (gate-client).
import fs from "node:fs"
import { parentPort } from "node:worker_threads"
import { decide } from "../../src/lib/policy/resolve"
import type { Action, CompiledPolicy } from "../../src/lib/policy/types"

export type GateRequest =
  { type: "rules"; compiled: CompiledPolicy } | { type: "decide"; id: number; action: Action }

let compiled: CompiledPolicy | null = null

parentPort?.on("message", (m: GateRequest) => {
  if (m.type === "rules") {
    compiled = m.compiled
    return
  }
  let verdict = null
  try {
    if (compiled) {
      const v = decide(compiled, m.action, fs.realpathSync.native)
      if (v.decision && v.rule)
        verdict = {
          decision: v.decision,
          rule: v.rule.name,
          reason: v.rule.reason,
          source: v.rule.source,
          project: v.project,
        }
    }
  } catch {
    /* fail open */
  }
  parentPort?.postMessage({ id: m.id, verdict })
})
