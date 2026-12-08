// The terminal sessions' policy gate (docs/plan/active/PR4_POLICY_GATE.md): Claude's PreToolUse
// command hook in hexmap's panes. Bundled alone (esbuild, electron.vite.config.ts) into
// `policy-gate.cjs`, copied to the config dir and run by the user's `node`, so it works with
// hexmap closed. Reads the compiled rules main writes beside it, answers on stdout, and drops a
// PolicyDecision event for hexmap (like the observer hook). Fails open: any error, an unknown
// file version, no rule matched → no output, exit 0, and Claude behaves as it normally does.
import fs from "node:fs"
import path from "node:path"
import { decide } from "../../src/lib/policy/resolve"
import type { CompiledPolicy } from "../../src/lib/policy/types"

/** The hook's stdin → its stdout (empty: no decision) and the event to drop (if any). */
export function gate(
  input: string,
  compiledText: string | null,
  real?: (p: string) => string,
  home?: string,
): { out: string; event: Record<string, unknown> | null } {
  const none = { out: "", event: null }
  try {
    if (!compiledText) return none
    const h = JSON.parse(input) as Record<string, unknown>
    const c = JSON.parse(compiledText) as CompiledPolicy
    const tool = typeof h.tool_name === "string" ? h.tool_name : ""
    if (h.hook_event_name !== "PreToolUse" || !tool) return none
    const v = decide(
      c,
      {
        agent: "claude",
        tool,
        input: (h.tool_input && typeof h.tool_input === "object" ? h.tool_input : {}) as Record<
          string,
          unknown
        >,
        cwd: typeof h.cwd === "string" ? h.cwd : undefined,
        home,
      },
      real,
    )
    if (!v.decision || !v.rule) return none
    const reason = `hexmap: ${v.rule.name}${v.rule.reason ? ` (${v.rule.reason})` : ""}`
    const out = JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: v.decision === "block" ? "deny" : v.decision,
        permissionDecisionReason: reason,
      },
    })
    const event = {
      hook_event_name: "PolicyDecision",
      session_id: h.session_id,
      tool_use_id: h.tool_use_id,
      tool_name: tool,
      tool_input: h.tool_input,
      cwd: h.cwd,
      decision: v.decision,
      rule: v.rule.name,
      rule_source: v.rule.source,
      project: v.project,
    }
    return { out, event }
  } catch {
    return none
  }
}

/** The hook process (the bundle's entry calls it; `__dirname` is the bundle's folder). */
export function main() {
  let d = ""
  process.stdin.on("data", (c) => (d += c))
  process.stdin.on("end", () => {
    try {
      let compiled: string | null = null
      try {
        compiled = fs.readFileSync(path.join(__dirname, "policy", "compiled.json"), "utf8")
      } catch {
        /* no rules yet */
      }
      const { out, event } = gate(d, compiled, fs.realpathSync.native, process.env.HOME)
      if (out) process.stdout.write(out)
      // the decision, for hexmap's board and log (only inside a hexmap pane, as the observer)
      const root = process.env.HEXMAP_AGENT_EVENTS
      if (event && root) {
        const id = process.env.HEXMAP_PANE_ID || "none"
        const f = path.join(
          root,
          "claude",
          `${id}.${process.ppid}.${Date.now()}.${Math.random().toString(36).slice(2)}.json`,
        )
        fs.writeFileSync(f, JSON.stringify(event))
      }
    } catch {
      /* fail open */
    }
  })
}
