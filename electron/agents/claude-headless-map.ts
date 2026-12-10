// Claude's headless stream (the Agent SDK's messages) as what hexmap draws and tracks: the chat
// view's items (the transcript reader's own line handler, so both draw the same cards), the
// reply being streamed, and neutral AgentEvents for the sidebar, the Map and Needs you.
// Best-effort over the SDK's shapes: unknown messages are skipped, nothing throws. Pure.

import type { GateVerdict } from "../chat/chat-host"
import type { AgentEvent } from "../../src/lib/agent-graph"
import type { ChatItem } from "../../src/lib/remote-chat"
import type { ChatAnswer, ChatAsk, ChatPhase } from "../../src/lib/chat-session"
import { ChatLog } from "./chat-log"
import { claudeLine, toolSummary } from "./claude-chat"
import { questionsOf } from "./questions"

/** What one SDK message changed. */
export interface StreamOut {
  items?: ChatItem[]
  draft?: string
  events?: AgentEvent[]
  phase?: ChatPhase
  sessionId?: string
  model?: string
  error?: string
  thinking?: number // when the agent started thinking (ms), 0: it isn't
}

type Rec = Record<string, unknown>
const rec = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {})
const str = (v: unknown): string => (typeof v === "string" ? v : "")

const FILE_KEYS = ["file_path", "notebook_path", "path"] as const

/** A tool result's text length (a string, or its text blocks). */
function resultChars(c: unknown): number {
  if (typeof c === "string") return c.length
  if (!Array.isArray(c)) return 0
  let n = 0
  for (const b of c)
    if (b && typeof b === "object" && typeof (b as Rec).text === "string")
      n += ((b as Rec).text as string).length
  return n
}

/** Folds the SDK's messages for one chat session. */
export class ClaudeStream {
  readonly log = new ChatLog()
  private draft = ""
  private thinking = 0 // when the current thinking block started (0: none)
  private lineNo = 0
  private tools = new Map<string, string>() // tool_use id → its tool's name
  private reads = new Map<string, string>() // a Read call's id → its file
  /** The biggest file this session read (its result's size, ~4 chars a token). */
  biggest: { path: string; tokens: number } | undefined
  private stopping = false // an interrupt was asked: the turn's end reads "Stopped"
  private said = "" // this turn's error, in plain words (an auth or a rate limit)
  private queued = 0 // messages sent whose turn hasn't ended (one sent mid-turn runs next)

  constructor(
    private readonly paneId: string, // the chat entry's id
    private sessionId: string,
    private readonly now: () => number = Date.now,
    // the session's transcript (Claude writes it as the TUI does): main reads it on Stop for
    // the chat's tokens, model, MCP servers and skills, as it does a terminal's
    private readonly transcriptOf?: (sessionId: string) => string,
  ) {}

  /** An event of this session, in its pane. */
  ev(event: string, extra: Partial<AgentEvent> = {}): AgentEvent {
    const ev: AgentEvent = {
      agent: "claude",
      event,
      sessionId: this.sessionId,
      paneId: this.paneId,
      ...extra,
    }
    if (this.transcriptOf && (event === "Stop" || event === "SessionEnd"))
      ev.transcriptPath = this.transcriptOf(this.sessionId)
    return ev
  }

  /** A hexmap rule decided a tool call (the policy gate). */
  policy(toolUseId: string, toolName: string, v: GateVerdict, summary?: string): AgentEvent {
    return this.ev("PolicyDecision", {
      toolName,
      toolUseId,
      policy: {
        decision: v.decision,
        rule: v.rule,
        source: v.source,
        project: v.project ?? undefined,
        ...(summary ? { summary } : {}),
      },
    })
  }

  /** The session started (or resumed) in `cwd`. */
  start(cwd: string, resumed: boolean): AgentEvent {
    return this.ev("SessionStart", { cwd, source: resumed ? "resume" : "startup" })
  }

  /** The user's message: its item and the new turn's event. */
  sent(text: string, uuid: string): StreamOut {
    if (!this.queued) this.stopping = false
    this.queued++
    this.log.upsert({ id: uuid, kind: "user", text, at: this.now() })
    return {
      items: this.log.takeChanged(),
      phase: "working",
      events: [this.ev("UserPromptSubmit")],
    }
  }

  /** An ask waits on the user: the session waits (Needs you), in words the Map shows. */
  asking(ask: ChatAsk): AgentEvent[] {
    const message =
      ask.kind === "question"
        ? `Claude asks: ${ask.questions.map((q) => q.question).join(" · ")}`
        : ask.title || `Claude wants to use ${ask.tool}: ${ask.summary}`
    const tool = ask.kind === "question" ? "AskUserQuestion" : ask.tool
    return [
      this.ev("PermissionRequest", { toolName: tool, toolKey: ask.id }),
      this.ev("Notification", { notificationType: "permission_prompt", message }),
    ]
  }

  /** The user answered: the session goes on. */
  answered(ask: ChatAsk): AgentEvent {
    return this.ev("PermissionReplied", { toolKey: ask.id })
  }

  /** An interrupt was asked (Stop). */
  interrupting(): void {
    this.stopping = true
  }

  /** The session is over (closed, or its process ended). */
  end(): AgentEvent {
    return this.ev("SessionEnd", { reason: "other" })
  }

  /** One SDK message → what it changed (an empty object: nothing). */
  take(raw: unknown): StreamOut {
    const m = rec(raw)
    try {
      const out = this.message(m)
      // (thinking is over once anything else of the session's comes: a reply, a tool, the end)
      if (
        this.thinking &&
        !m.parent_tool_use_id &&
        (m.type === "assistant" || m.type === "user" || m.type === "result")
      ) {
        this.thinking = 0
        return { ...out, thinking: 0 }
      }
      return out
    } catch {
      return {} // (an odd shape: skipped, never thrown into the stream)
    }
  }

  private message(m: Rec): StreamOut {
    switch (m.type) {
      case "system":
        return this.system(m)
      case "stream_event":
        return this.partial(m)
      case "assistant":
        return this.assistant(m)
      case "user":
        return this.user(m)
      case "result":
        return this.result(m)
      default:
        return {}
    }
  }

  private system(m: Rec): StreamOut {
    // (a compaction: what was read is summarised away, so is the biggest read)
    if (m.subtype === "compact_boundary") {
      this.biggest = undefined
      this.reads.clear()
      return {}
    }
    if (m.subtype !== "init") return {}
    const out: StreamOut = {}
    const id = str(m.session_id)
    if (id && id !== this.sessionId) this.sessionId = id
    if (id) out.sessionId = id
    if (str(m.model)) out.model = str(m.model)
    return out
  }

  // (sub-agents' own streams stay out: only the session's reply is drawn live)
  private partial(m: Rec): StreamOut {
    if (m.parent_tool_use_id) return {}
    const e = rec(m.event)
    const kind = rec(e.content_block).type
    // thinking: from its block's start to the next block or its stop (the view's "Thinking… 8s")
    if (e.type === "content_block_start" && kind === "thinking") {
      this.thinking = this.now()
      return { thinking: this.thinking }
    }
    const done: StreamOut = {}
    if (this.thinking && (e.type === "content_block_start" || e.type === "content_block_stop")) {
      this.thinking = 0
      done.thinking = 0
    }
    if (e.type === "content_block_start" && kind === "text") {
      this.draft = ""
      return { ...done, draft: "" }
    }
    if (done.thinking === 0) return done
    if (e.type !== "content_block_delta") return {}
    const d = rec(e.delta)
    if (d.type !== "text_delta" || !str(d.text)) return {}
    this.draft += str(d.text)
    return { draft: this.draft }
  }

  private line(m: Rec): void {
    claudeLine({ ...m, timestamp: m.timestamp ?? this.now() }, this.log, ++this.lineNo)
  }

  private assistant(m: Rec): StreamOut {
    if (m.parent_tool_use_id) return {} // a sub-agent's (its call shows as one card)
    const content = rec(m.message).content
    const blocks = Array.isArray(content) ? content.map(rec) : []
    const events: AgentEvent[] = []
    for (const b of blocks) {
      if (b.type !== "tool_use") continue
      const name = str(b.name)
      const id = str(b.id)
      this.tools.set(id, name)
      const input = rec(b.input)
      const file = FILE_KEYS.map((k) => str(input[k])).find(Boolean)
      if (name === "Read" && file) this.reads.set(id, file)
      events.push(
        this.ev("PreToolUse", { toolName: name, toolKey: id, ...(file ? { filePath: file } : {}) }),
      )
    }
    this.line(m)
    const out: StreamOut = { items: this.log.takeChanged() }
    if (events.length) out.events = events
    // The reply's text came whole: what was streamed of it is in the item now.
    if (blocks.some((b) => b.type === "text") && this.draft) {
      this.draft = ""
      out.draft = ""
    }
    const err = str(m.error)
    if (err) out.error = this.said = errorWords(err)
    return out
  }

  private user(m: Rec): StreamOut {
    if (m.parent_tool_use_id || m.isReplay === true) return {}
    const content = rec(m.message).content
    const events: AgentEvent[] = []
    if (Array.isArray(content))
      for (const b of content.map(rec)) {
        if (b.type !== "tool_result") continue
        const id = str(b.tool_use_id)
        events.push(this.ev("PostToolUse", { toolName: this.tools.get(id) ?? "", toolKey: id }))
        this.tools.delete(id)
        const path = this.reads.get(id)
        if (path) {
          this.reads.delete(id)
          const tokens = Math.round(resultChars(b.content) / 4)
          if (b.is_error !== true && tokens > (this.biggest?.tokens ?? 0))
            this.biggest = { path, tokens }
        }
      }
    this.line(m)
    const out: StreamOut = { items: this.log.takeChanged() }
    if (events.length) out.events = events
    return out
  }

  private result(m: Rec): StreamOut {
    const text = str(m.result)
    // (the result says how many sends still wait: queued ones can fold into fewer turns, so a
    // count of our own would wait for a result that never comes)
    this.queued =
      typeof m.queued_turn_count === "number"
        ? Math.max(0, m.queued_turn_count)
        : Math.max(0, this.queued - 1)
    const out: StreamOut = {
      // (a message sent during this turn starts the next one: still working)
      phase: this.queued ? "working" : "idle",
    }
    if (!this.queued) out.events = [this.ev("Stop", text ? { message: text.slice(0, 500) } : {})]
    if (this.draft) {
      this.draft = ""
      out.draft = ""
    }
    if (this.stopping) {
      this.stopping = false
      const last = this.log.items[this.log.items.length - 1]
      if (last?.kind !== "interrupted")
        this.log.upsert({ id: `stopped:${str(m.uuid) || this.lineNo}`, kind: "interrupted" })
      out.items = this.log.takeChanged()
    } else if (m.is_error === true || (str(m.subtype) && m.subtype !== "success")) {
      const errors = Array.isArray(m.errors) ? m.errors.filter((e) => typeof e === "string") : []
      // (the reply's own error said it plainly: the result's raw text doesn't replace it)
      out.error =
        this.said ||
        (text || errors.join("\n") || `Claude stopped: ${str(m.subtype)}`).slice(0, 500)
    }
    this.said = "" // (the turn is over)
    return out
  }
}

/** An SDK assistant error kind in words. */
function errorWords(kind: string): string {
  if (kind === "authentication_failed")
    return "Claude isn't logged in: run `claude` once and log in."
  if (kind === "rate_limit") return "Claude hit a rate limit."
  if (kind === "billing_error") return "Claude's account has a billing problem."
  return `Claude reported an error: ${kind}`
}

/** The ask a tool's permission request (or a question) shows. */
export function askFor(
  toolName: string,
  input: Record<string, unknown>,
  toolUseID: string,
  opts: { title?: string; always?: boolean; rule?: string } = {},
): ChatAsk {
  if (toolName === "AskUserQuestion") {
    const questions = questionsOf(input)
    if (questions) return { id: toolUseID, kind: "question", questions }
  }
  return {
    id: toolUseID,
    kind: "permission",
    tool: toolName,
    summary: toolSummary(toolName, input),
    ...(opts.title ? { title: opts.title } : {}),
    ...(opts.rule ? { rule: opts.rule } : {}),
    ...(exactOf(input) ? { exact: exactOf(input)! } : {}),
    always: opts.always !== false,
  }
}

/** What a call asks for, in full: its command, else the file it touches (Approvals' Always). */
function exactOf(
  input: Record<string, unknown>,
): { field: "command" | "path"; value: string } | null {
  if (typeof input.command === "string" && input.command)
    return { field: "command", value: input.command }
  for (const k of ["file_path", "notebook_path"])
    if (typeof input[k] === "string" && input[k])
      return { field: "path", value: input[k] as string }
  return null
}

/** The SDK's PermissionResult for the user's answer. */
export type Decision =
  | { behavior: "allow"; updatedInput: Record<string, unknown>; updatedPermissions?: unknown[] }
  | { behavior: "deny"; message: string; interrupt?: boolean }

export const DENIED = "The user declined this in hexmap."

/** The answer as the SDK takes it (`suggestions`: the session rules "Always" adds). */
export function decide(
  ask: ChatAsk,
  input: Record<string, unknown>,
  answer: ChatAnswer,
  suggestions?: unknown[],
): Decision {
  if (answer.kind === "deny") return { behavior: "deny", message: DENIED }
  if (ask.kind === "question") {
    if (answer.kind !== "answers") return { behavior: "deny", message: DENIED }
    return { behavior: "allow", updatedInput: { ...input, answers: answer.answers } }
  }
  if (answer.kind !== "allow") return { behavior: "deny", message: DENIED }
  // "Always" for this session only: the suggestions moved to the session (never the user's files).
  const session = answer.always
    ? (suggestions ?? []).map((s) => ({ ...rec(s), destination: "session" }))
    : []
  return {
    behavior: "allow",
    updatedInput: input,
    ...(session.length ? { updatedPermissions: session } : {}),
  }
}
