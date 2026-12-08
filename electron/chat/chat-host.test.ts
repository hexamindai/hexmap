// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { AgentEvent } from "../../src/lib/agent-graph"
import type { ChatAnswer, ChatAsk, ChatUpdate } from "../../src/lib/chat-session"
import { ChatHosts, type ChatDriver, type DriverHooks, type DriverOpts } from "./chat-host"

const ID = "chat-1"
const ASK: ChatAsk = { id: "tu1", kind: "permission", tool: "Bash", summary: "ls", always: true }

/** A driver the test drives: what it was started with, its hooks, what the host told it. */
function fake() {
  const made: {
    o: DriverOpts
    hooks: DriverHooks
    sent: string[]
    closed: boolean
    stopped: number
  }[] = []
  const factory = (o: DriverOpts, hooks: DriverHooks): ChatDriver => {
    const d = { o, hooks, sent: [] as string[], closed: false, stopped: 0 }
    made.push(d)
    return {
      send: (t) => d.sent.push(t),
      interrupt: () => d.stopped++,
      close: () => {
        d.closed = true
      },
    }
  }
  return { made, factory }
}

function hosts(over: Partial<ConstructorParameters<typeof ChatHosts>[0]> = {}) {
  const f = fake()
  const pushed: { updates: ChatUpdate[]; events: AgentEvent[] }[] = []
  const h = new ChatHosts({
    drivers: { claude: f.factory },
    executable: async () => "/bin/claude",
    emit: (updates, events) => pushed.push({ updates, events }),
    newId: () => "sid-new",
    ...over,
  })
  return { h, f, pushed }
}

const OPEN = { id: ID, agent: "claude" as const, cwd: "/w", message: "hi" }

describe("ChatHosts", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("opens a driver with the user's executable and a new session id; one host per chat", async () => {
    const { h, f } = hosts()
    await h.open(OPEN)
    expect(f.made[0]!.o).toEqual({
      id: ID,
      cwd: "/w",
      sessionId: "sid-new",
      message: "hi",
      executable: "/bin/claude",
      resume: undefined,
    })
    await h.open(OPEN) // (a reloaded renderer attaches)
    expect(f.made).toHaveLength(1)
    expect(h.live).toBe(1)
  })

  it("a resume runs the session it names", async () => {
    const { h, f } = hosts()
    await h.open({ id: ID, agent: "claude", cwd: "/w", resume: "old" })
    expect(f.made[0]!.o).toMatchObject({ sessionId: "old", resume: "old" })
  })

  it("no executable, or an agent with no driver: failed, with why", async () => {
    const { h } = hosts({ executable: async () => null })
    expect(await h.open(OPEN)).toMatchObject({
      phase: "failed",
      error: expect.stringMatching(/isn't installed/),
    })
    const { h: h2 } = hosts()
    expect(await h2.open({ ...OPEN, agent: "codex" })).toMatchObject({
      phase: "failed",
      error: expect.stringMatching(/don't support codex/),
    })
    expect(h2.live).toBe(0)
  })

  it("driver output is coalesced per tick: one push with merged items and the events", async () => {
    const { h, f, pushed } = hosts()
    await h.open(OPEN)
    const d = f.made[0]!
    d.hooks.out({ phase: "idle", events: [{ event: "SessionStart", sessionId: "s", paneId: ID }] })
    d.hooks.out({ items: [{ id: "m", kind: "user", text: "hi", seq: 1 }], phase: "working" })
    d.hooks.out({ draft: "Hel" })
    d.hooks.out({ draft: "Hello" })
    expect(pushed).toHaveLength(0)
    vi.advanceTimersByTime(60)
    expect(pushed).toHaveLength(1)
    expect(pushed[0]!.updates).toEqual([
      {
        id: ID,
        phase: "working",
        items: [{ id: "m", kind: "user", text: "hi", seq: 1 }],
        draft: "Hello",
      },
    ])
    expect(pushed[0]!.events.map((e) => e.event)).toEqual(["SessionStart"])
  })

  it("asks wait for the user's answer, one shown at a time; sending waits too", async () => {
    const { h, f } = hosts()
    await h.open(OPEN)
    const d = f.made[0]!
    const signal = new AbortController().signal
    const a1 = d.hooks.ask(ASK, signal)
    const a2 = d.hooks.ask({ ...ASK, id: "tu2" }, signal)
    expect((await h.open(OPEN)).ask?.id).toBe("tu1")
    expect(h.send(ID, "more")).toBe(false) // (an ask is pending)
    h.answer(ID, "nope", { kind: "allow" }) // a stale id: nothing
    h.answer(ID, "tu1", { kind: "allow", always: true })
    await expect(a1).resolves.toEqual({ kind: "allow", always: true })
    expect((await h.open(OPEN)).ask?.id).toBe("tu2")
    h.answer(ID, "tu2", { kind: "deny" })
    await expect(a2).resolves.toEqual({ kind: "deny" })
    expect((await h.open(OPEN)).ask).toBeNull()
    expect(h.send(ID, "  more  ")).toBe(true)
    expect(d.sent).toEqual(["more"])
  })

  it("an ask the agent drops (its signal) goes; Stop denies what's pending and interrupts", async () => {
    const { h, f } = hosts()
    await h.open(OPEN)
    const d = f.made[0]!
    const ac = new AbortController()
    const a = d.hooks.ask(ASK, ac.signal)
    ac.abort()
    await expect(a).resolves.toEqual({ kind: "deny" })
    const b = d.hooks.ask(ASK, new AbortController().signal)
    h.interrupt(ID)
    await expect(b).resolves.toEqual({ kind: "deny" })
    expect(d.stopped).toBe(1)
  })

  it("close denies pending asks, ends the driver and says SessionEnd once", async () => {
    const { h, f, pushed } = hosts()
    await h.open(OPEN)
    const d = f.made[0]!
    const pending: Promise<ChatAnswer> = d.hooks.ask(ASK, new AbortController().signal)
    h.close(ID)
    await expect(pending).resolves.toEqual({ kind: "deny" })
    expect(d.closed).toBe(true)
    expect(h.live).toBe(0)
    d.hooks.ended({ event: "SessionEnd", sessionId: "sid-new", paneId: ID }) // its run winding down
    h.flush()
    const ends = pushed.flatMap((p) => p.events).filter((e) => e.event === "SessionEnd")
    expect(ends).toHaveLength(1)
    // later asks from a closed session are denied at once
    await expect(d.hooks.ask(ASK, new AbortController().signal)).resolves.toEqual({ kind: "deny" })
  })

  it("the agent ending on its own: ended or failed, with its words", async () => {
    const { h, f } = hosts()
    await h.open(OPEN)
    f.made[0]!.hooks.ended(
      { event: "SessionEnd", sessionId: "s", paneId: ID },
      "Claude stopped: boom",
    )
    expect(await h.open(OPEN)).toMatchObject({ phase: "failed", error: "Claude stopped: boom" })
    expect(h.live).toBe(0)
  })

  it("a reopened live host replays where its session is (a reloaded renderer)", async () => {
    const { h, f, pushed } = hosts()
    await h.open(OPEN)
    const d = f.made[0]!
    d.hooks.out({ phase: "working" })
    void d.hooks.ask(ASK, new AbortController().signal)
    h.flush()
    pushed.length = 0
    await h.open(OPEN)
    h.flush()
    expect(pushed[0]!.events.map((e) => e.event)).toEqual([
      "SessionStart",
      "UserPromptSubmit",
      "PermissionRequest",
    ])
  })
})

describe("ChatHosts.close", () => {
  it("resolves once the driver's process is gone", async () => {
    let gone: () => void = () => {}
    const hosts = new ChatHosts({
      drivers: {
        claude: () => ({
          send: () => {},
          interrupt: () => {},
          close: () => new Promise<void>((ok) => (gone = ok)),
        }),
      },
      executable: async () => "/bin/claude",
      emit: () => {},
      newId: () => "s1",
    } as never)
    await hosts.open({ id: "chat-1", agent: "claude", cwd: "/w" } as never)
    let closed = false
    const p = hosts.close("chat-1").then(() => (closed = true))
    await Promise.resolve()
    expect(closed).toBe(false)
    gone()
    await p
    expect(closed).toBe(true)
  })
})

describe("ChatHosts: an ask already given up on", () => {
  it("is denied at once and never holds the chat", async () => {
    let hooks: DriverHooks | null = null
    const updates: ChatUpdate[] = []
    const hosts = new ChatHosts({
      drivers: {
        claude: (_o: DriverOpts, h: DriverHooks): ChatDriver => {
          hooks = h
          return { send: () => {}, interrupt: () => {}, close: () => {} }
        },
      },
      executable: async () => "/bin/claude",
      emit: (u: ChatUpdate[]) => updates.push(...u),
      newId: () => "s1",
    } as never)
    await hosts.open({ id: "chat-1", agent: "claude", cwd: "/w" } as never)
    const gone = new AbortController()
    gone.abort()
    const ask: ChatAsk = { id: "t1", kind: "permission", tool: "Bash", summary: "ls", always: true }
    await expect(hooks!.ask(ask, gone.signal)).resolves.toMatchObject({ kind: "deny" })
    hosts.flush()
    expect(updates.some((u) => u.ask?.id === "t1")).toBe(false)
  })
})
