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
import { bellNotifiedWithin } from "../terminal/terminal-manager"
import type { AgentKind } from "./agent-graph"
import type { ChatEntry } from "./folder-entries"

export const useTerminalWaits = create<{ waits: TerminalWait[] }>(() => ({ waits: [] }))

/** Every approval waiting, oldest first. */
export function useApprovals(): Approval[] {
  // (the asks only: a streaming chat replaces its record every 50 ms, its ask stays)
  const asks = useChats((s) => {
    let k = ""
    for (const [id, c] of Object.entries(s.chats)) if (c?.ask) k += `${id}:${c.ask.id}|`
    return k
  })
  const waits = useTerminalWaits((s) => s.waits)
  const decisions = usePolicy((s) => s.decisions)
  const objects = useStore((s) => s.objects)
  return useMemo(() => {
    const agentOf = (pane: string): AgentKind =>
      (objects[pane] as ChatEntry | undefined)?.agent ?? "claude"
    return allApprovals(
      chatApprovals(useChats.getState().chats, agentOf, decisions),
      terminalApprovals(waits, decisions),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- (asks: the chats' asks changed)
  }, [asks, waits, decisions, objects])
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
  busy: "Its screen didn't answer in time: try again.",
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
  const told = useRef(new Set<string>())
  const mounted = useRef(Date.now())
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    for (const a of list) {
      // (what was waiting before this window loaded: told already)
      if (told.current.has(a.id) || (a.since && a.since < mounted.current)) continue
      told.current.add(a.id)
      if (useStore.getState().windowFocused) continue
      const who = agentInfo(a.agent).label
      const say = () =>
        void notify(
          a.kind === "question"
            ? `${who} asks you a question`
            : `${who} wants to ${actionWords(a.tool)}`,
          [a.summary, a.rule ? `asked by ${a.rule}` : ""].filter(Boolean).join(" · ") ||
            "Waiting for you in hexmap",
        )
      // (a terminal's bell may announce the same prompt, a moment before or after: once)
      if (a.via === "terminal")
        timers.push(setTimeout(() => !bellNotifiedWithin(a.paneId, 5000) && say(), 1500))
      else say()
    }
    return () => timers.forEach(clearTimeout)
  }, [list])
}
