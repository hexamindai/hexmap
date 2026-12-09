// Approvals in the renderer (docs/plan/active/PR6_APPROVALS_ACTIVITY.md): the terminals' open
// dialogs (main's, pushed), merged with the chats' asks into one list; and answering any of
// them, whichever way its session takes an answer.
import { useEffect, useMemo, useRef } from "react"
import { create } from "zustand"
import { useStore } from "../store"
import { ipc } from "./ipc"
import { answerChat, useChats } from "./chat-store"
import { usePolicy } from "./policy-store"
import {
  allApprovals,
  chatApprovals,
  exactShown,
  terminalApprovals,
  type Approval,
  type ApprovalAnswer,
  type TerminalWait,
} from "./approvals"
import { withAlwaysRule } from "./policy/edit"
import { actionWords } from "./policy/describe"
import { agentInfo } from "./agent-kinds"
import { notify } from "./notify"
import type { AgentKind } from "./agent-graph"
import type { ChatEntry } from "./folder-entries"

export const useTerminalWaits = create<{ waits: TerminalWait[] }>(() => ({ waits: [] }))

/** Every approval waiting, oldest first. */
export function useApprovals(): Approval[] {
  const chats = useChats((s) => s.chats)
  const waits = useTerminalWaits((s) => s.waits)
  const decisions = usePolicy((s) => s.decisions)
  const objects = useStore((s) => s.objects)
  return useMemo(() => {
    const agentOf = (pane: string): AgentKind =>
      (objects[pane] as ChatEntry | undefined)?.agent ?? "claude"
    return allApprovals(
      chatApprovals(chats, agentOf, decisions),
      terminalApprovals(waits, decisions),
    )
  }, [chats, waits, decisions, objects])
}

/** What "Always" writes: a rule for this exact action in one project. */
export interface AlwaysRule {
  tool: string
  field: "command" | "path"
  value: string
  project: string
  projectName: string
}

/** The rule "Always" would write for an approval: its exact command or path, in one project
 *  (null: the approval doesn't carry the action in full, so no Always: never a whole tool). */
export function alwaysRuleFor(
  a: Approval,
  project: string | null,
  shown?: readonly string[], // a terminal's: its dialog on screen, which must show this action
): AlwaysRule | null {
  if (!project || !a.tool || !a.exact) return null
  if (a.via === "terminal" && !(shown && exactShown(a.exact, shown))) return null
  return {
    tool: a.tool,
    field: a.exact.field,
    value: a.exact.value,
    project,
    projectName: project.split(/[\\/]/).filter(Boolean).pop() ?? project,
  }
}

const WHY: Record<string, string> = {
  stale: "It was answered or moved on already.",
  changed: "The dialog on its screen isn't that one any more: answer it in the terminal.",
  unsupported: "hexmap can't answer this agent's dialog yet: answer it in the terminal.",
  error: "Couldn't type the answer into its terminal.",
}

/** Save "Always"'s rule to the user's policy.yml; null when saved, else why not. */
async function saveRule(rule: AlwaysRule): Promise<string | null> {
  const user = usePolicy.getState().state?.user
  let text: string
  try {
    text = withAlwaysRule(user?.exists ? user.text : "", rule).text
  } catch (e) {
    return (e as Error).message
  }
  return ipc.policySave({ kind: "user" }, text, user?.exists ? user.hash : null)
}

/** Answer an approval; null when done, else why not. "rule" allows once and writes the rule
 *  (a terminal's only once its answer was typed: never a rule for an answer that didn't land). */
export async function answerApproval(
  a: Approval,
  answer: ApprovalAnswer,
  o: { rule?: AlwaysRule | null; seen?: string } = {},
): Promise<string | null> {
  const rule = o.rule
  if (answer === "rule" && !rule)
    return "hexmap can't name this action for a rule: allow it once instead."
  if (a.via === "chat") {
    if (answer === "rule") {
      const err = await saveRule(rule!)
      if (err) return err
    }
    answerChat(
      a.paneId,
      a.waitId,
      answer === "deny"
        ? { kind: "deny" }
        : { kind: "allow", ...(answer === "session" ? { always: true } : {}) },
    )
    return null
  }
  // (a terminal's: typed only into the dialog the user was shown)
  if (!o.seen) return "Its dialog isn't read yet: try again in a moment."
  const r = await ipc.approvalsAnswer(
    a.paneId,
    a.waitId,
    answer === "rule" ? "once" : answer,
    o.seen,
    a.rule,
  )
  if (!r.ok) return WHY[r.reason] ?? WHY.error!
  if (answer !== "rule") return null
  const err = await saveRule(rule!)
  return err ? `Allowed once, but the rule wasn't saved: ${err}` : null
}

/** A system notification for each new approval while you're away from hexmap (the window not
 *  focused), as a terminal's bell does. */
export function useApprovalNotifications(list: Approval[]): void {
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    const ids = new Set(list.map((a) => a.id))
    // (the first list is what was already waiting: never announced again)
    if (seen.current && !useStore.getState().windowFocused)
      for (const a of list)
        if (!seen.current.has(a.id)) {
          // (a terminal whose bell already raised one: never twice for one prompt)
          if (
            a.via === "terminal" &&
            useStore.getState().sessions[a.paneId]?.status === "attention"
          )
            continue
          const who = agentInfo(a.agent).label
          void notify(
            a.kind === "question"
              ? `${who} asks you a question`
              : `${who} wants to ${actionWords(a.tool)}`,
            [a.summary, a.rule ? `asked by ${a.rule}` : ""].filter(Boolean).join(" · ") ||
              "Waiting for you in hexmap",
          )
        }
    seen.current = ids
  }, [list])
}
