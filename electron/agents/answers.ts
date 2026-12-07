// Answering an agent's dialog from a phone (docs/architecture/features/REMOTE_CONTROL.md, "Answering"): what the
// dialog on the pane's screen asks and offers, and the key that picks an option. Read from the
// screen itself (the remote-host worker's mirror of the pane), never assumed: an answer is only
// typed when the option it names is on screen right now. Agent specifics stay here.

import type { AgentKind } from "../../src/lib/agent-graph"

import { dialogSignature, type Dialog, type DialogOption } from "../../src/lib/remote-protocol"

export type { Dialog, DialogOption }
export { dialogSignature }

export { parseDialog } from "../../src/lib/tui-dialog"

// Claude's permission prompts take the option's number (Claude Code's own strings). Its question
// dialogs don't end on a digit (a multi-select or multi-question ask only picks), and Codex's and
// OpenCode's keys aren't verified: those are answered in the Terminal view.
/** The keys that answer a permission prompt with option `n`, or null where we don't type. */

export function answerKeys(
  agent: AgentKind | undefined,
  kind: "permission" | "question",
  n: number,
): string | null {
  if (n < 1 || n > 9 || kind !== "permission") return null
  return agent === "claude" ? String(n) : null
}
