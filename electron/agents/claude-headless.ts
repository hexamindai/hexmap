// A headless Claude chat session (docs/plan/done/PR3_HEADLESS_CHAT.md): the user's own `claude`
// driven through the Agent SDK in streaming-input mode, one query per chat. The stream goes
// through ClaudeStream (claude-headless-map) to the neutral chat host (electron/chat), which
// owns the wire. Everything Claude-specific about a chat session lives here.

import fs from "node:fs"
import path from "node:path"
// (the SDK, ~1.5 MB, loads with the first chat: never at startup)
import type {
  CanUseTool,
  HookCallback,
  PreToolUseHookInput,
  Query,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk"
import { claudeProjectDirName } from "../../src/lib/claude-project"
import type { ChatItem } from "../../src/lib/remote-chat"
import type { ChatDriver, DriverHooks, DriverOpts } from "../chat/chat-host"
import { claudeChat } from "./claude-chat"
import { actionSummary } from "../../src/lib/policy/describe"
import { claudeHome } from "./claude-history"
import { askFor, ClaudeStream, decide } from "./claude-headless-map"

const STDERR_KEEP = 2000 // the end of claude's stderr, for "couldn't start" notes

/** A queue the SDK reads the user's messages from (ends on close). */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private queue: SDKUserMessage[] = []
  private wake: (() => void) | null = null
  private closed = false

  push(m: SDKUserMessage): void {
    if (this.closed) return
    this.queue.push(m)
    this.wake?.()
  }

  close(): void {
    this.closed = true
    this.wake?.()
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    for (;;) {
      const next = this.queue.shift()
      if (next) {
        yield next
        continue
      }
      if (this.closed) return
      await new Promise<void>((r) => (this.wake = r))
      this.wake = null
    }
  }
}

/** The conversation so far, from the session's transcript (a resume): [] when unreadable. */
async function history(cwd: string, sessionId: string): Promise<ChatItem[]> {
  const file = path.join(claudeHome(), "projects", claudeProjectDirName(cwd), `${sessionId}.jsonl`)
  try {
    const reader = claudeChat([file])
    await reader.read()
    return reader.log.items.map(({ seq, ...it }) => (void seq, it as ChatItem))
  } catch {
    return []
  }
}

/** Start a Claude chat session; its output goes to `hooks`. */
export function startClaudeChat(o: DriverOpts, hooks: DriverHooks): ChatDriver {
  // (Claude names the session's folder after its real cwd: /tmp/x is /private/tmp/x)
  let realCwd = o.cwd
  try {
    realCwd = fs.realpathSync(o.cwd)
  } catch {
    /* as given */
  }
  const stream = new ClaudeStream(o.id, o.sessionId, Date.now, (id) =>
    path.join(claudeHome(), "projects", claudeProjectDirName(realCwd), `${id}.jsonl`),
  )
  const inbox = new Inbox()
  const abort = new AbortController()
  let stderr = ""
  let closed = false
  let q: Query | null = null

  // The policy gate (docs/plan/done/PR4_POLICY_GATE.md): before every tool call, whatever
  // the user's own allow rules say. An ask comes back through canUseTool: the rule that asked
  // is kept by the call's id for its card.
  const askedBy = new Map<string, string>()
  const preToolUse: HookCallback = async (input) => {
    const h = input as PreToolUseHookInput
    if (h.hook_event_name !== "PreToolUse" || !o.gate || closed) return {}
    const v = await o.gate({
      agent: "claude",
      tool: h.tool_name,
      input: (h.tool_input && typeof h.tool_input === "object" ? h.tool_input : {}) as Record<
        string,
        unknown
      >,
      cwd: h.cwd || o.cwd,
      sessionId: h.session_id || o.sessionId,
    })
    if (!v || closed) return {}
    hooks.out({
      events: [stream.policy(h.tool_use_id, h.tool_name, v, actionSummary(h.tool_input))],
    })
    if (v.decision === "ask") {
      askedBy.set(h.tool_use_id, v.rule)
      if (askedBy.size > 200) askedBy.delete(askedBy.keys().next().value!)
    }
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: v.decision === "block" ? "deny" : v.decision,
        permissionDecisionReason: `hexmap: ${v.rule}${v.reason ? ` (${v.reason})` : ""}`,
      },
    }
  }

  const canUseTool: CanUseTool = async (toolName, input, opts) => {
    const rule = askedBy.get(opts.toolUseID)
    askedBy.delete(opts.toolUseID)
    const ask = askFor(toolName, input, opts.toolUseID, {
      title: opts.title,
      // (a hexmap rule asks every time: "Always" couldn't keep it from asking again)
      always: !opts.suppressAlwaysAllowRule && !rule,
      rule,
    })
    hooks.out({ events: stream.asking(ask) })
    const answer = await hooks.ask(ask, opts.signal)
    hooks.out({ events: [stream.answered(ask)] })
    return decide(ask, input, answer, opts.suggestions) as Awaited<ReturnType<CanUseTool>>
  }

  const run = async () => {
    hooks.out({ events: [stream.start(o.cwd, !!o.resume)] })
    if (o.resume) {
      const past = await history(o.cwd, o.resume)
      if (closed) return
      for (const it of past) stream.log.upsert(it)
      hooks.out({ items: stream.log.takeChanged(), reset: true })
    }
    const { query } = await import("@anthropic-ai/claude-agent-sdk")
    if (closed) return // (closed while the SDK loaded: no process for it)
    q = query({
      prompt: inbox,
      options: {
        cwd: o.cwd,
        ...(o.resume ? { resume: o.resume } : { sessionId: o.sessionId }),
        pathToClaudeCodeExecutable: o.executable,
        systemPrompt: { type: "preset", preset: "claude_code" },
        includePartialMessages: true,
        // (asks come to hexmap's cards: never a classifier's or a settings file's silent mode)
        permissionMode: "default",
        canUseTool,
        hooks: { PreToolUse: [{ hooks: [preToolUse] }] },
        abortController: abort,
        env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "hexmap" },
        stderr: (d) => (stderr = (stderr + d).slice(-STDERR_KEEP)),
      },
    })
    hooks.out({ phase: "idle" })
    if (o.message) send(o.message)
    for await (const m of q) {
      hooks.out(stream.take(m))
      // (a turn over: what fills its context now, the agent panel's breakdown; best-effort)
      if ((m as { type?: string }).type === "result") void contextNow()
    }
  }

  // (asked after each turn; an answer older than one already sent is dropped)
  let contextAsked = 0
  let contextSent = 0
  const contextNow = async () => {
    const n = ++contextAsked
    try {
      const u = await q?.getContextUsage({ detail: "summary" })
      if (!u || closed || n < contextSent) return
      contextSent = n
      const context = {
        total: u.totalTokens,
        max: u.maxTokens,
        ...(u.isAutoCompactEnabled && u.autoCompactThreshold
          ? { compactAt: u.autoCompactThreshold }
          : {}),
        ...(stream.biggest ? { biggest: stream.biggest } : {}),
        parts: u.categories
          .filter((c) => c.tokens > 0)
          .map((c) => ({
            ...(c.id ? { id: c.id } : {}),
            name: c.name,
            tokens: c.tokens,
            kind: c.kind,
          })),
      }
      hooks.out({ events: [stream.ev("ContextUsage", { context })] })
    } catch {
      /* an older claude: no breakdown */
    }
  }

  const send = (text: string) => {
    const uuid = crypto.randomUUID()
    hooks.out(stream.sent(text, uuid))
    inbox.push({
      type: "user",
      message: { role: "user", content: text },
      parent_tool_use_id: null,
      uuid: uuid as SDKUserMessage["uuid"],
      session_id: o.sessionId,
    } as SDKUserMessage)
  }

  const done = run().then(
    () => hooks.ended(stream.end()),
    (err: unknown) => {
      if (closed) return hooks.ended(stream.end())
      const why = String((err as Error)?.message ?? err)
      const tail = stderr.trim().split("\n").slice(-3).join("\n")
      hooks.ended(stream.end(), `Claude stopped: ${why}${tail ? `\n${tail}` : ""}`)
    },
  )

  return {
    send,
    interrupt: () => {
      stream.interrupting()
      void q?.interrupt().catch(() => {})
    },
    // (resolves once the query is over and its process gone, at most CLOSE_WAIT_MS: a session's
    // next process, a terminal's `claude --resume`, must never write beside this one)
    close: () => {
      if (closed) return closeWait(done)
      closed = true
      inbox.close()
      try {
        q?.close()
      } catch {
        // already over
      }
      abort.abort()
      return closeWait(done)
    },
  }
}

const CLOSE_WAIT_MS = 5000

/** `done`, or CLOSE_WAIT_MS, whichever comes first. */
const closeWait = (done: Promise<unknown>): Promise<void> =>
  Promise.race([
    done.then(
      () => {},
      () => {},
    ),
    new Promise<void>((ok) => setTimeout(ok, CLOSE_WAIT_MS)),
  ])
