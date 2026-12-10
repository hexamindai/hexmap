// @vitest-environment node
import { describe, expect, it } from "vitest"
import { askFor, ClaudeStream, decide, DENIED } from "./claude-headless-map"
import { emptyGraph, paneLeads, reduceAgentEvent, type AgentEvent } from "../../src/lib/agent-graph"

const SID = "11111111-2222-3333-4444-555555555555"
const PANE = "chat-abc"

// A turn as the Agent SDK streams it (includePartialMessages): init, a streamed reply, a tool
// call and its result, the final reply, the result. Shapes from sdk.d.ts (0.3.337).
const TURN = [
  { type: "system", subtype: "init", session_id: SID, model: "claude-opus-5-5", cwd: "/w" },
  {
    type: "stream_event",
    parent_tool_use_id: null,
    event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  },
  {
    type: "stream_event",
    parent_tool_use_id: null,
    event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Look" } },
  },
  {
    type: "stream_event",
    parent_tool_use_id: null,
    event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ing." } },
  },
  {
    type: "assistant",
    uuid: "a1",
    session_id: SID,
    parent_tool_use_id: null,
    message: { content: [{ type: "text", text: "Looking." }] },
  },
  {
    type: "assistant",
    uuid: "a2",
    session_id: SID,
    parent_tool_use_id: null,
    message: {
      content: [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls -la" } }],
    },
  },
  {
    type: "user",
    uuid: "u1",
    session_id: SID,
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "tu1", content: "a\nb" }],
    },
  },
  {
    type: "assistant",
    uuid: "a3",
    session_id: SID,
    parent_tool_use_id: null,
    message: { content: [{ type: "text", text: "Two files." }] },
  },
  { type: "result", subtype: "success", is_error: false, result: "Two files.", session_id: SID },
]

describe("ClaudeStream", () => {
  it("a turn: the user's message, the streamed reply, a tool card with its result, events", () => {
    const s = new ClaudeStream(PANE, SID, () => 1000)
    expect(s.start("/w", false)).toEqual({
      agent: "claude",
      event: "SessionStart",
      sessionId: SID,
      paneId: PANE,
      cwd: "/w",
      source: "startup",
    })
    const sent = s.sent("list the files", "m1")
    expect(sent.phase).toBe("working")
    expect(sent.items).toEqual([
      { id: "m1", kind: "user", text: "list the files", at: 1000, seq: 1 },
    ])
    expect(sent.events!.map((e) => e.event)).toEqual(["UserPromptSubmit"])

    const outs = TURN.map((m) => s.take(m))
    expect(outs[0]).toEqual({ sessionId: SID, model: "claude-opus-5-5" })
    expect(outs[2]!.draft).toBe("Look")
    expect(outs[3]!.draft).toBe("Looking.")
    // the whole reply came: the draft goes, the item takes its place
    expect(outs[4]!.draft).toBe("")
    expect(outs[4]!.items).toMatchObject([{ id: "a1:0", kind: "assistant", text: "Looking." }])
    expect(outs[5]!.items).toMatchObject([
      { id: "a2:0", kind: "tool", name: "Bash", summary: "ls -la" },
    ])
    expect(outs[5]!.events).toEqual([
      expect.objectContaining({
        event: "PreToolUse",
        toolName: "Bash",
        toolKey: "tu1",
        paneId: PANE,
      }),
    ])
    expect(outs[6]!.items).toMatchObject([
      { id: "a2:0", kind: "tool", result: "a\nb", error: false },
    ])
    expect(outs[6]!.events).toEqual([
      expect.objectContaining({ event: "PostToolUse", toolName: "Bash", toolKey: "tu1" }),
    ])
    expect(outs[8]!.phase).toBe("idle")
    expect(outs[8]!.events).toEqual([
      expect.objectContaining({ event: "Stop", message: "Two files." }),
    ])
    expect(s.log.items.map((i) => i.kind)).toEqual(["user", "assistant", "tool", "assistant"])
  })

  it("sub-agents' own messages and replays stay out; unknown ones change nothing", () => {
    const s = new ClaudeStream(PANE, SID)
    expect(
      s.take({ type: "assistant", uuid: "x", parent_tool_use_id: "tu9", message: { content: [] } }),
    ).toEqual({})
    expect(s.take({ type: "user", isReplay: true, message: { content: "hi" } })).toEqual({})
    expect(s.take({ type: "tool_progress" })).toEqual({})
    expect(s.take(null)).toEqual({})
    expect(s.take({ type: "assistant", message: "not an object" })).toMatchObject({ items: [] })
  })

  it("a stopped turn ends with Stopped; a failed one with its words", () => {
    const s = new ClaudeStream(PANE, SID)
    s.sent("go", "m1")
    s.interrupting()
    const out = s.take({ type: "result", subtype: "error_during_execution", is_error: true })
    expect(out.items).toMatchObject([{ kind: "interrupted" }])
    expect(out.error).toBeUndefined()
    s.sent("again", "m2")
    const bad = s.take({
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      errors: ["API Error: 500"],
    })
    expect(bad.error).toBe("API Error: 500")
    expect(bad.phase).toBe("idle")
  })

  it("a message sent mid-turn: still working when the first turn ends, idle after its own", () => {
    const s = new ClaudeStream(PANE, SID)
    s.sent("one", "m1")
    s.sent("two", "m2")
    const first = s.take({ type: "result", subtype: "success", result: "a" })
    expect(first.phase).toBe("working")
    expect(first.events).toBeUndefined()
    const second = s.take({ type: "result", subtype: "success", result: "b" })
    expect(second.phase).toBe("idle")
    expect(second.events!.map((e) => e.event)).toEqual(["Stop"])
  })

  it("two sends folded into one turn: idle on its result (the result's own count)", () => {
    const s = new ClaudeStream(PANE, SID)
    s.sent("one", "m1")
    s.sent("two", "m2")
    const only = s.take({ type: "result", subtype: "success", result: "a", queued_turn_count: 0 })
    expect(only.phase).toBe("idle")
    expect(only.events!.map((e) => e.event)).toEqual(["Stop"])
  })

  it("the result says one more send waits: still working", () => {
    const s = new ClaudeStream(PANE, SID)
    s.sent("one", "m1")
    s.sent("two", "m2")
    expect(s.take({ type: "result", subtype: "success", queued_turn_count: 1 }).phase).toBe(
      "working",
    )
  })

  it("an auth error on the reply is said plainly", () => {
    const s = new ClaudeStream(PANE, SID)
    const out = s.take({
      type: "assistant",
      uuid: "a",
      parent_tool_use_id: null,
      error: "authentication_failed",
      message: { content: [{ type: "text", text: "Not logged in" }] },
    })
    expect(out.error).toMatch(/isn't logged in/)
  })

  it("a question tool: its card in the conversation, its answer from the result", () => {
    const s = new ClaudeStream(PANE, SID)
    const input = {
      questions: [{ question: "Which db?", options: [{ label: "pg" }, { label: "sqlite" }] }],
    }
    s.take({
      type: "assistant",
      uuid: "q",
      parent_tool_use_id: null,
      message: { content: [{ type: "tool_use", id: "tq", name: "AskUserQuestion", input }] },
    })
    const out = s.take({
      type: "user",
      uuid: "r",
      parent_tool_use_id: null,
      message: { content: [{ type: "tool_result", tool_use_id: "tq", content: "pg" }] },
    })
    expect(out.items).toMatchObject([{ id: "q:0", kind: "question", answer: "pg" }])
  })
})

describe("asks as events", () => {
  it("a wait the board shows (Needs you, in words), then its end", () => {
    const s = new ClaudeStream(PANE, SID)
    const ask = askFor("Bash", { command: "ls" }, "tu1")
    const evs = s.asking(ask)
    expect(evs).toEqual([
      expect.objectContaining({ event: "PermissionRequest", toolName: "Bash", toolKey: "tu1" }),
      expect.objectContaining({
        event: "Notification",
        notificationType: "permission_prompt",
        message: "Claude wants to use Bash: ls",
      }),
    ])
    expect(s.answered(ask)).toMatchObject({ event: "PermissionReplied", toolKey: "tu1" })
    const q = askFor(
      "AskUserQuestion",
      { questions: [{ question: "Which db?", options: [] }] },
      "q",
    )
    expect(s.asking(q)[1]).toMatchObject({ message: "Claude asks: Which db?" })
  })
})

describe("the board follows a chat session (the renderer's own reducer)", () => {
  it("idle → working → waiting on an ask → working → idle; gone at close", () => {
    const s = new ClaudeStream(PANE, SID)
    let g = emptyGraph
    const feed = (evs: AgentEvent[] | undefined) =>
      evs?.forEach((e) => (g = reduceAgentEvent(g, e)))
    const status = () => paneLeads(g)[PANE]?.status
    feed([s.start("/w", false)])
    expect(status()).toBe("idle")
    feed(s.sent("go", "m1").events)
    expect(status()).toBe("working")
    const ask = askFor("Bash", { command: "ls" }, "tu1")
    feed(s.asking(ask)) // (canUseTool may come before the call's message)
    feed(s.take(TURN[5]).events)
    expect(status()).toBe("waiting")
    feed([s.answered(ask)])
    expect(status()).toBe("working")
    feed(s.take(TURN[6]).events)
    feed(s.take(TURN[8]).events)
    expect(status()).toBe("idle")
    feed([s.end()])
    expect(paneLeads(g)[PANE]).toBeUndefined()
  })
})

describe("askFor / decide", () => {
  it("a permission ask: its summary, Always unless the agent forbids it", () => {
    const ask = askFor("Bash", { command: "rm -rf build" }, "tu1", { title: "Claude wants to run" })
    expect(ask).toEqual({
      id: "tu1",
      kind: "permission",
      tool: "Bash",
      summary: "rm -rf build",
      title: "Claude wants to run",
      exact: { field: "command", value: "rm -rf build" }, // (in full, for Approvals' Always)
      always: true,
    })
    expect(askFor("Bash", {}, "t", { always: false })).toMatchObject({ always: false })
  })

  it("allow once, always (session rules only), deny", () => {
    const input = { command: "ls" }
    const ask = askFor("Bash", input, "tu1")
    expect(decide(ask, input, { kind: "allow" })).toEqual({
      behavior: "allow",
      updatedInput: input,
    })
    const rule = {
      type: "addRules",
      rules: [{ toolName: "Bash" }],
      behavior: "allow",
      destination: "localSettings",
    }
    expect(decide(ask, input, { kind: "allow", always: true }, [rule])).toEqual({
      behavior: "allow",
      updatedInput: input,
      updatedPermissions: [{ ...rule, destination: "session" }],
    })
    expect(decide(ask, input, { kind: "deny" })).toEqual({ behavior: "deny", message: DENIED })
  })

  it("a question: the picked labels go back as its answers", () => {
    const input = { questions: [{ question: "Which db?", options: [{ label: "pg" }] }] }
    const ask = askFor("AskUserQuestion", input, "tq")
    expect(ask).toMatchObject({ kind: "question", questions: [{ question: "Which db?" }] })
    expect(decide(ask, input, { kind: "answers", answers: { "Which db?": "pg" } })).toEqual({
      behavior: "allow",
      updatedInput: { ...input, answers: { "Which db?": "pg" } },
    })
    expect(decide(ask, input, { kind: "allow" })).toMatchObject({ behavior: "deny" })
  })
})

describe("ClaudeStream: errors in plain words", () => {
  it("an auth error stays in plain words when the error result follows", () => {
    const s = new ClaudeStream(PANE, SID)
    s.sent("hi", "m1")
    const a = s.take({
      type: "assistant",
      uuid: "a",
      parent_tool_use_id: null,
      error: "authentication_failed",
      message: { id: "x", role: "assistant", content: [{ type: "text", text: "Invalid API key" }] },
    })
    const r = s.take({
      type: "result",
      subtype: "success",
      is_error: true,
      result: "Invalid API key",
    })
    expect(r.error).toBe(a.error)
  })
})

describe("thinking", () => {
  it("from its block's start to the next block; a reply ends it too", () => {
    let t = 1000
    const s = new ClaudeStream("chat-x", "s1", () => t)
    const ev = (event: Record<string, unknown>) => ({
      type: "stream_event",
      event,
      parent_tool_use_id: null,
    })
    expect(
      s.take(ev({ type: "content_block_start", content_block: { type: "thinking" } })),
    ).toEqual({ thinking: 1000 })
    t = 4000
    expect(s.take(ev({ type: "content_block_start", content_block: { type: "text" } }))).toEqual({
      thinking: 0,
      draft: "",
    })
    s.take(ev({ type: "content_block_start", content_block: { type: "thinking" } }))
    expect(
      s.take({ type: "assistant", message: { content: [{ type: "thinking", thinking: "x" }] } })
        .thinking,
    ).toBe(0)
  })
})

describe("the chat's transcript", () => {
  it("rides on Stop and SessionEnd: main reads it for the chat's tokens, model and toolbox", () => {
    const s = new ClaudeStream(
      "chat-x",
      "s1",
      () => 0,
      (id) => `/home/.claude/projects/p/${id}.jsonl`,
    )
    expect(s.ev("Stop").transcriptPath).toBe("/home/.claude/projects/p/s1.jsonl")
    expect(s.end().transcriptPath).toBe("/home/.claude/projects/p/s1.jsonl")
    expect(s.ev("PreToolUse").transcriptPath).toBeUndefined()
  })
})

describe("the biggest file read (the context's note)", () => {
  it("the largest Read result, ~4 chars a token; gone after a compaction", () => {
    const s = new ClaudeStream(PANE, SID)
    const read = (id: string, file: string, chars: number) => {
      s.take({
        type: "assistant",
        uuid: `a-${id}`,
        message: { content: [{ type: "tool_use", id, name: "Read", input: { file_path: file } }] },
      })
      s.take({
        type: "user",
        uuid: `u-${id}`,
        message: {
          content: [{ type: "tool_result", tool_use_id: id, content: "x".repeat(chars) }],
        },
      })
    }
    read("r1", "/w/a.ts", 4000)
    read("r2", "/w/big.ts", 40_000)
    read("r3", "/w/b.ts", 8000)
    expect(s.biggest).toEqual({ path: "/w/big.ts", tokens: 10_000 })
    s.take({ type: "system", subtype: "compact_boundary", uuid: "c1" })
    expect(s.biggest).toBeUndefined()
  })
})
