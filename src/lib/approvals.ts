// Approvals (docs/plan/active/PR6_APPROVALS_ACTIVITY.md): an agent waiting on the user for one
// action, whatever the agent and however it runs. The page never knows which: each kind of
// session says what it waits for and what it can take. Pure.
import type { AgentKind } from "./agent-graph"
import type { ChatState } from "./chat-session"
import type { PaneDecision } from "./policy-store"

/** An answer: once, for the rest of the session (the agent's own), a hexmap rule ("Always"), no. */
export type ApprovalAnswer = "once" | "session" | "rule" | "deny"

export interface Approval {
  id: string // unique across sources
  via: "chat" | "terminal" // how it's answered
  waitId: string // the source's own id for it (a chat's ask, a terminal's wait)
  agent: AgentKind
  paneId: string
  kind: "permission" | "question"
  tool?: string
  summary?: string // what it runs or touches, when known (a chat's; a terminal's from its dialog)
  title?: string // the agent's own sentence
  rule?: string // the hexmap rule that asked, when one did
  exact?: Exact // what it asks for, in full (Always matches it exactly); none: no Always
  since: number
  can: ApprovalAnswer[] // empty: answer it where it waits (a question, an agent we can't type for)
}

/** An action in full: the command or the path it asks for (never a display summary). */
export interface Exact {
  field: "command" | "path"
  value: string
}

/** A terminal pane's open dialog, as main tracks it. */
export interface TerminalWait {
  id: string
  paneId: string
  agent: AgentKind
  subAgent?: string
  kind: "permission" | "question"
  tool?: string
  exact?: Exact
  message?: string
  since: number
  cwd?: string // its agent's folder (its project's, for "Always" and the log)
  answerable: boolean // main can type its answers (the agent's dialog is known)
}

const ASKED_WINDOW_MS = 60_000

/** The hexmap rule that asked for this pane's call: its latest ask decision just before. */
export function askedBy(
  decisions: readonly PaneDecision[] | undefined,
  since: number,
  tool?: string,
  toolUseId?: string,
): string | undefined {
  if (!decisions) return undefined
  for (let i = decisions.length - 1; i >= 0; i--) {
    const d = decisions[i]!
    if (d.decision !== "ask") continue
    if (tool && d.tool && d.tool !== tool) continue // (another tool's ask)
    if (
      toolUseId ? d.toolUseId === toolUseId : d.at <= since + 2000 && since - d.at < ASKED_WINDOW_MS
    )
      return d.rule
  }
  return undefined
}

/** The chats' approvals: each one's ask (an exact one: its agent's own callback waits). */
export function chatApprovals(
  chats: Record<string, ChatState | undefined>,
  agentOf: (paneId: string) => AgentKind,
  decisions: Record<string, PaneDecision[]>,
): Approval[] {
  const out: Approval[] = []
  for (const [paneId, c] of Object.entries(chats)) {
    const ask = c?.ask
    if (!ask) continue
    const since = ask.since ?? 0
    if (ask.kind === "question")
      out.push({
        id: `chat:${paneId}:${ask.id}`,
        via: "chat",
        waitId: ask.id,
        agent: agentOf(paneId),
        paneId,
        kind: "question",
        title: ask.questions.map((q) => q.question).join(" · "),
        since,
        can: [], // (its options are answered in the chat)
      })
    else
      out.push({
        id: `chat:${paneId}:${ask.id}`,
        via: "chat",
        waitId: ask.id,
        agent: agentOf(paneId),
        paneId,
        kind: "permission",
        tool: ask.tool,
        summary: ask.summary,
        title: ask.title,
        rule: ask.rule ?? askedBy(decisions[paneId], since, ask.tool, ask.id),
        ...(ask.exact ? { exact: ask.exact } : {}),
        since,
        can: ["once", ...(ask.always ? (["session"] as const) : []), "rule", "deny"],
      })
  }
  return out
}

/** The terminals' approvals: each pane's open dialogs (main's), oldest first. */
export function terminalApprovals(
  waits: readonly TerminalWait[],
  decisions: Record<string, PaneDecision[]>,
): Approval[] {
  return waits.map((w) => ({
    id: `term:${w.paneId}:${w.id}`,
    via: "terminal",
    waitId: w.id,
    agent: w.agent,
    paneId: w.paneId,
    kind: w.kind,
    tool: w.tool,
    title: w.message,
    rule: w.tool ? askedBy(decisions[w.paneId], w.since, w.tool) : undefined, // (no guess)
    ...(w.exact ? { exact: w.exact } : {}),
    since: w.since,
    // (no "session": a TUI's "always" writes the agent's own settings, never hexmap's)
    can: w.answerable && w.kind === "permission" ? ["once", "rule", "deny"] : [],
  }))
}

/** Every approval, oldest first (the one waiting longest on top). */
export const allApprovals = (...lists: Approval[][]): Approval[] =>
  lists.flat().sort((a, b) => a.since - b.since || a.id.localeCompare(b.id))

const compact = (s: string) => s.replace(/\s+/g, "")

/** A terminal's exact action is the one its dialog shows (the screen wraps and cuts it: the
 *  start of its command, or its path's end), so "Always" never names another call's. */
export function exactShown(exact: Exact, body: readonly string[]): boolean {
  const screen = compact(body.join(""))
  if (!screen) return false
  if (exact.field === "command") {
    const head = compact(exact.value.split("\n")[0]!.slice(0, 80))
    return head.length > 0 && screen.includes(head)
  }
  return body.some((l) => {
    const t = l.trim()
    return t.length > 0 && (exact.value === t || exact.value.endsWith(`/${t}`))
  })
}
