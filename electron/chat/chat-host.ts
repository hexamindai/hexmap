// Chat hosts (docs/plan/done/PR3_HEADLESS_CHAT.md): one per headless chat session, keyed by its
// chat entry's id. A host runs its agent's driver (electron/agents/*-headless.ts), keeps what
// the chat shows, holds the asks the agent waits on until the user answers, and pushes changes
// on the chat channel, coalesced per tick, never through terminal data. Agent-neutral; main
// wires it to IPC.

import type { AgentEvent, AgentKind } from "../../src/lib/agent-graph"
import {
  applyChatUpdate,
  mergeChatUpdates,
  type ChatAnswer,
  type ChatAsk,
  type ChatOpenOpts,
  type ChatState,
  type ChatUpdate,
} from "../../src/lib/chat-session"
import type { StreamOut } from "../agents/claude-headless-map"

/** What a driver is started with. */
export interface DriverOpts {
  id: string
  cwd: string
  sessionId: string // the session it runs (a new one's id, chosen here, or the one resumed)
  resume?: string
  message?: string
  executable: string
  gate?: Gate
}

/** What a hexmap rule decided for one tool call (the policy gate), or null: no rule matched. */
export interface GateVerdict {
  decision: "allow" | "ask" | "block"
  rule: string
  reason?: string
  source?: string
  project?: string | null
}
export type Gate = (call: {
  agent: AgentKind
  tool: string
  input: Record<string, unknown>
  cwd: string
  sessionId: string
}) => Promise<GateVerdict | null>

/** What a driver reports to its host. */
export interface DriverHooks {
  out(o: StreamOut & { reset?: true }): void
  /** An ask waits on the user; resolves with the answer (a deny when the host closes). */
  ask(ask: ChatAsk, signal: AbortSignal): Promise<ChatAnswer>
  /** Its session is over (`end`: its SessionEnd), with why when it failed. */
  ended(end: AgentEvent, error?: string): void
}

/** A running agent session, as a host drives it. */
export interface ChatDriver {
  send(text: string): void
  interrupt(): void
  close(): void | Promise<void> // resolves once its process is gone
}

export type DriverFactory = (o: DriverOpts, hooks: DriverHooks) => ChatDriver

export interface HostDeps {
  drivers: Partial<Record<AgentKind, DriverFactory>>
  /** The agent's executable (the user's own), or null when it isn't installed. */
  executable(agent: AgentKind): Promise<string | null>
  /** Push what changed: the chats' updates and the agents' events. */
  emit(updates: ChatUpdate[], events: AgentEvent[]): void
  newId(): string
  flushMs?: number
  /** The policy gate: hexmap's rules for a tool call (docs/plan/done/PR4_POLICY_GATE.md). */
  gate?: Gate
}

const DENY: ChatAnswer = { kind: "deny" }

interface Host {
  state: ChatState
  driver: ChatDriver | null
  asks: { ask: ChatAsk; resolve: (a: ChatAnswer) => void }[] // in the order they came
  sessionId: string
  agent: AgentKind
  cwd: string
  ended: boolean
  context?: AgentEvent["context"] // the last context breakdown the agent gave
}

export class ChatHosts {
  private hosts = new Map<string, Host>()
  private outbox = new Map<string, ChatUpdate>()
  private events: AgentEvent[] = []
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly deps: HostDeps) {}

  /** Chat sessions with a live agent (the quit guard counts them). */
  get live(): number {
    let n = 0
    for (const h of this.hosts.values()) if (!h.ended) n++
    return n
  }

  /** The chats with a live agent, by id (a reloaded renderer attaches to them all). */
  liveIds(): string[] {
    return [...this.hosts].flatMap(([id, h]) => (h.ended ? [] : [id]))
  }

  /** Open chat `o.id`: its host's state (a live one is attached to as it is). */
  async open(o: ChatOpenOpts): Promise<ChatState> {
    const cur = this.hosts.get(o.id)
    if (cur) {
      // (a reloaded renderer lost its agent graph: tell it where this session is)
      this.queueEvents(replay(o.id, cur))
      return cur.state
    }
    const sessionId = o.resume ?? this.deps.newId()
    const host: Host = {
      state: { items: [], draft: "", phase: "starting", ask: null },
      driver: null,
      asks: [],
      sessionId,
      agent: o.agent,
      cwd: o.cwd,
      ended: false,
    }
    this.hosts.set(o.id, host)
    const factory = this.deps.drivers[o.agent]
    const exe = factory ? await this.deps.executable(o.agent).catch(() => null) : null
    if (this.hosts.get(o.id) !== host) return host.state // closed meanwhile
    if (!factory || !exe) {
      host.ended = true
      this.update(o.id, {
        phase: "failed",
        error: factory
          ? `${o.agent} isn't installed on this computer (not found on PATH).`
          : `Chat sessions don't support ${o.agent} yet.`,
      })
      return host.state
    }
    const hooks: DriverHooks = {
      out: (out) => this.fromDriver(o.id, host, out),
      ask: (ask, signal) => this.waitAnswer(o.id, host, ask, signal),
      ended: (end, error) => {
        if (host.ended) return
        host.ended = true
        this.denyAll(o.id, host)
        this.queueEvents([end])
        if (this.hosts.get(o.id) === host)
          this.update(o.id, {
            phase: error ? "failed" : "ended",
            draft: "",
            ...(error ? { error } : {}),
          })
      },
    }
    try {
      host.driver = factory(
        {
          id: o.id,
          cwd: o.cwd,
          sessionId,
          resume: o.resume,
          message: o.message,
          executable: exe,
          gate: this.deps.gate,
        },
        hooks,
      )
    } catch (err) {
      hooks.ended({ agent: o.agent, event: "SessionEnd", sessionId, paneId: o.id }, String(err))
    }
    return host.state
  }

  /** Send the user's message (false: the chat can't take one now). */
  send(id: string, text: string): boolean {
    const h = this.hosts.get(id)
    const msg = text.trim()
    if (!h?.driver || h.ended || !msg || h.asks.length) return false
    h.driver.send(msg)
    return true
  }

  interrupt(id: string): void {
    const h = this.hosts.get(id)
    if (!h?.driver || h.ended) return
    this.denyAll(id, h) // (a pending ask is part of the turn being stopped)
    h.driver.interrupt()
  }

  /** The user's answer to ask `askId` (a stale one does nothing). */
  /** Answer chat `id`'s ask `askId`: the ask and its session, for the log (null: none). */
  answer(
    id: string,
    askId: string,
    answer: ChatAnswer,
  ): { ask: ChatAsk; agent: AgentKind; cwd: string; sessionId: string } | null {
    const h = this.hosts.get(id)
    const i = h?.asks.findIndex((a) => a.ask.id === askId) ?? -1
    if (!h || i < 0) return null
    const [a] = h.asks.splice(i, 1)
    this.update(id, { ask: h.asks[0]?.ask ?? null })
    a!.resolve(answer)
    return { ask: a!.ask, agent: h.agent, cwd: h.cwd, sessionId: h.sessionId }
  }

  /** End chat `id`: resolves once its agent's process is gone (or after a bounded wait). */
  async close(id: string): Promise<void> {
    const h = this.hosts.get(id)
    if (!h) return
    this.denyAll(id, h)
    const gone = h.driver?.close()
    this.hosts.delete(id)
    this.outbox.delete(id)
    if (!h.ended) {
      h.ended = true
      this.queueEvents([
        { agent: h.agent, event: "SessionEnd", sessionId: h.sessionId, paneId: id },
      ])
    }
    await gone
  }

  closeAll(): void {
    for (const id of [...this.hosts.keys()]) void this.close(id)
    this.flush()
  }

  /** Push what's queued now (the tick does it otherwise). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const updates = [...this.outbox.values()]
    const events = this.events
    this.outbox.clear()
    this.events = []
    if (updates.length || events.length) this.deps.emit(updates, events)
  }

  private fromDriver(id: string, h: Host, out: StreamOut & { reset?: true }): void {
    if (this.hosts.get(id) !== h) return
    for (const ev of out.events ?? [])
      if (ev.event === "ContextUsage" && ev.context) h.context = ev.context
    if (out.events?.length) this.queueEvents(out.events)
    if (out.sessionId) h.sessionId = out.sessionId
    const u: ChatUpdate = { id }
    if (out.reset) u.reset = true
    if (out.items?.length || out.reset) u.items = out.items ?? []
    if (out.draft !== undefined) u.draft = out.draft
    if (out.thinking !== undefined) u.thinking = out.thinking
    if (out.phase) u.phase = out.phase
    if (out.sessionId) u.sessionId = out.sessionId
    if (out.model) u.model = out.model
    if (out.error) u.error = out.error
    // (a new turn clears the last one's error)
    if (out.phase === "working" && h.state.error) u.error = ""
    if (Object.keys(u).length > 1) this.update(id, u)
  }

  private waitAnswer(id: string, h: Host, ask: ChatAsk, signal: AbortSignal): Promise<ChatAnswer> {
    // (a call already given up on: its card would hold the chat with nothing to answer)
    if (h.ended || this.hosts.get(id) !== h || signal.aborted) return Promise.resolve(DENY)
    return new Promise<ChatAnswer>((resolve) => {
      const entry = { ask: { ...ask, since: Date.now() }, resolve }
      h.asks.push(entry)
      if (h.asks.length === 1) this.update(id, { ask: entry.ask })
      signal.addEventListener(
        "abort",
        () => {
          const i = h.asks.indexOf(entry)
          if (i < 0) return
          h.asks.splice(i, 1)
          if (this.hosts.get(id) === h) this.update(id, { ask: h.asks[0]?.ask ?? null })
          resolve(DENY)
        },
        { once: true },
      )
    })
  }

  private denyAll(id: string, h: Host): void {
    const asks = h.asks.splice(0)
    if (asks.length && this.hosts.get(id) === h) this.update(id, { ask: null })
    for (const a of asks) a.resolve(DENY)
  }

  private update(id: string, u: Omit<ChatUpdate, "id">): void {
    const h = this.hosts.get(id)
    if (!h) return
    const full: ChatUpdate = { ...u, id }
    h.state = applyChatUpdate(h.state, full)
    const prev = this.outbox.get(id)
    this.outbox.set(id, prev ? mergeChatUpdates(prev, full) : full)
    this.schedule()
  }

  private queueEvents(evs: AgentEvent[]): void {
    if (!evs.length) return
    this.events.push(...evs)
    this.schedule()
  }

  private schedule(): void {
    this.timer ??= setTimeout(() => this.flush(), this.deps.flushMs ?? 50)
  }
}

/** The events that put a live session back where it is (a reloaded renderer's graph). */
function replay(id: string, h: Host): AgentEvent[] {
  if (h.ended) return []
  const base = { agent: h.agent, sessionId: h.sessionId, paneId: id }
  const out: AgentEvent[] = [{ ...base, event: "SessionStart", cwd: h.cwd, source: "resume" }]
  if (h.state.phase === "working") out.push({ ...base, event: "UserPromptSubmit" })
  const ask = h.asks[0]?.ask
  if (ask) out.push({ ...base, event: "PermissionRequest", toolKey: ask.id })
  // (its last context breakdown: a reloaded renderer's panel shows it before the next turn)
  if (h.context) out.push({ ...base, event: "ContextUsage", context: h.context })
  return out
}
