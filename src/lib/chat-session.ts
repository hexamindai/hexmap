// A headless chat session (docs/plan/done/PR3_HEADLESS_CHAT.md): the agent runs with no terminal,
// driven by main's chat host (electron/chat), and the renderer draws the conversation. The wire
// shapes shared by main, the preload and the renderer, and the pure fold of updates. Pure.
import { AGENT_KINDS } from "./agent-kinds"
import type { AgentKind } from "./agent-graph"
import type { ChatItem, ChatQuestion } from "./remote-chat"

/** Where a chat host is: starting its agent, at rest, in a turn, or over. */
export type ChatPhase = "starting" | "idle" | "working" | "ended" | "failed"

/** Something the agent waits on the user for: a tool's permission, or a question. */
export type ChatAsk =
  | {
      id: string
      kind: "permission"
      tool: string
      summary: string // what it runs or touches (a command, a path)
      title?: string // the agent's own sentence for it ("Claude wants to …")
      rule?: string // the hexmap rule that asked (the policy gate)
      exact?: { field: "command" | "path"; value: string } // what it asks for, in full
      always: boolean // "Always (for this session)" is offered
      since?: number // when it started waiting (the host's clock)
    }
  | { id: string; kind: "question"; questions: ChatQuestion[]; since?: number }

/** The user's answer to an ask. `answers`: each question's text → the label(s) picked. */
export type ChatAnswer =
  | { kind: "allow"; always?: boolean }
  | { kind: "deny" }
  | { kind: "answers"; answers: Record<string, string> }

/** What a chat shows, all of it (a host's snapshot). */
export interface ChatState {
  items: ChatItem[]
  draft: string // the reply being written (streamed), "" when none
  thinking?: number // when the agent started thinking (ms since the epoch); 0 or none: it isn't
  phase: ChatPhase
  ask: ChatAsk | null
  error?: string // why it failed or ended badly, in the agent's words when it gave some
  sessionId?: string // the agent's session id, once the agent confirmed it (resume)
  model?: string
}

/** A change to one chat: items upserted by id, the rest replaced when present. */
export interface ChatUpdate {
  id: string // the chat entry's id
  reset?: true // `items` is the whole conversation (a fresh start)
  items?: ChatItem[]
  draft?: string
  thinking?: number
  phase?: ChatPhase
  ask?: ChatAsk | null
  error?: string
  sessionId?: string
  model?: string
}

/** What opens a chat host (renderer → main). */
export interface ChatOpenOpts {
  id: string // the chat entry's id: `chat-<uuid>`
  agent: AgentKind
  cwd: string
  resume?: string // the agent session to go on with
  message?: string // the first message (a new session)
}

export const EMPTY_CHAT: ChatState = { items: [], draft: "", phase: "starting", ask: null }

/** `state` with `u` applied; the same state when nothing changed. */
export function applyChatUpdate(state: ChatState, u: ChatUpdate): ChatState {
  let next = state
  const put = <K extends keyof ChatState>(k: K, v: ChatState[K] | undefined) => {
    if (v === undefined || next[k] === v) return
    next = { ...next, [k]: v }
  }
  if (u.reset) next = { ...next, items: u.items ?? [] }
  else if (u.items?.length) next = { ...next, items: upsertItems(next.items, u.items) }
  put("draft", u.draft)
  put("thinking", u.thinking)
  put("phase", u.phase)
  if (u.ask !== undefined && u.ask?.id !== next.ask?.id) next = { ...next, ask: u.ask }
  put("error", u.error)
  put("sessionId", u.sessionId)
  put("model", u.model)
  return next
}

/** The most items a chat keeps (the transcript readers' MAX_ITEMS). */
export const CHAT_MAX_ITEMS = 2000

/** Items with `changed` upserted by id (an update keeps its place; a new one goes by seq). */
export function upsertItems(items: ChatItem[], changed: ChatItem[]): ChatItem[] {
  const out = items.slice()
  const at = new Map(out.map((it, i) => [it.id, i]))
  for (const it of changed) {
    const i = at.get(it.id)
    if (i !== undefined) out[i] = it
    else {
      at.set(it.id, out.length)
      out.push(it)
    }
  }
  // (a late item with an earlier seq goes where it belongs: stable by seq, unseq'd ones last)
  const seqOf = (it: ChatItem) => it.seq ?? Number.MAX_SAFE_INTEGER
  for (let i = 1; i < out.length; i++)
    if (seqOf(out[i - 1]!) > seqOf(out[i]!)) {
      out.sort((a, b) => seqOf(a) - seqOf(b))
      break
    }
  // (the newest only, as the transcript readers keep: a long session never grows without end)
  return out.length > CHAT_MAX_ITEMS ? out.slice(-CHAT_MAX_ITEMS) : out
}

/** Merge queued updates for one chat into one (sent per tick). */
export function mergeChatUpdates(a: ChatUpdate, b: ChatUpdate): ChatUpdate {
  const items = b.reset
    ? b.items
    : a.items && b.items
      ? upsertItems(a.items, b.items)
      : (b.items ?? a.items)
  const out: ChatUpdate = { ...a, ...b, id: a.id }
  if (a.reset || b.reset) out.reset = true
  if (items) out.items = items
  else delete out.items
  return out
}

const AGENTS = new Set<string>(Object.keys(AGENT_KINDS)) // (agent-kinds: the one list)
const str = (v: unknown): v is string => typeof v === "string"

/** A chat:open request from the renderer, validated (null: refused). */
export function parseChatOpen(v: unknown): ChatOpenOpts | null {
  const o = v as Partial<Record<keyof ChatOpenOpts, unknown>> | null
  if (!o || typeof o !== "object") return null
  if (!str(o.id) || !o.id.startsWith("chat-") || !str(o.agent) || !AGENTS.has(o.agent)) return null
  // (an absolute local folder: the agent works there)
  if (!str(o.cwd) || !/^(\/|[A-Za-z]:[\\/])/.test(o.cwd)) return null
  return {
    id: o.id,
    agent: o.agent as AgentKind,
    cwd: o.cwd,
    ...(str(o.resume) && /^[\w-]{1,128}$/.test(o.resume) ? { resume: o.resume } : {}),
    ...(str(o.message) && o.message.trim() ? { message: o.message } : {}),
  }
}

/** A chat:answer from the renderer, validated (null: refused). */
export function parseChatAnswer(v: unknown): ChatAnswer | null {
  const a = v as { kind?: unknown; always?: unknown; answers?: unknown } | null
  if (!a || typeof a !== "object") return null
  if (a.kind === "deny") return { kind: "deny" }
  if (a.kind === "allow") return { kind: "allow", ...(a.always === true ? { always: true } : {}) }
  if (a.kind !== "answers" || !a.answers || typeof a.answers !== "object") return null
  const answers: Record<string, string> = {}
  for (const [k, val] of Object.entries(a.answers)) if (str(val)) answers[k] = val
  return { kind: "answers", answers }
}
