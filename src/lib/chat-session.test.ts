import { describe, expect, it } from "vitest"
import {
  applyChatUpdate,
  EMPTY_CHAT,
  mergeChatUpdates,
  parseChatAnswer,
  parseChatOpen,
  upsertItems,
} from "./chat-session"
import type { ChatItem } from "./remote-chat"

const u = (id: string, seq: number, text = id): ChatItem => ({ id, kind: "user", text, seq })

describe("chat updates", () => {
  it("items upsert by id and keep their place; the same state when nothing changed", () => {
    const s1 = applyChatUpdate(EMPTY_CHAT, {
      id: "c",
      items: [u("a", 1), u("b", 2)],
      phase: "idle",
    })
    expect(s1.items.map((i) => i.id)).toEqual(["a", "b"])
    const s2 = applyChatUpdate(s1, { id: "c", items: [u("a", 1, "A")] })
    expect(s2.items.map((i) => (i as { text: string }).text)).toEqual(["A", "b"])
    expect(applyChatUpdate(s2, { id: "c", phase: "idle" })).toBe(s2)
    expect(applyChatUpdate(s2, { id: "c", reset: true, items: [] }).items).toEqual([])
  })

  it("a late item goes where its seq says", () => {
    expect(upsertItems([u("a", 1), u("c", 3)], [u("b", 2)]).map((i) => i.id)).toEqual([
      "a",
      "b",
      "c",
    ])
  })

  it("an ask shows and clears; a new turn can clear an error", () => {
    const ask = { id: "t", kind: "permission" as const, tool: "Bash", summary: "ls", always: true }
    const s1 = applyChatUpdate(EMPTY_CHAT, { id: "c", ask, error: "boom" })
    expect(s1.ask).toBe(ask)
    const s2 = applyChatUpdate(s1, { id: "c", ask: null, error: "" })
    expect(s2.ask).toBeNull()
    expect(s2.error).toBe("")
  })

  it("queued updates merge into one: items upserted, the last value of the rest", () => {
    const m = mergeChatUpdates(
      { id: "c", items: [u("a", 1)], draft: "x", phase: "working" },
      { id: "c", items: [u("a", 1, "A"), u("b", 2)], draft: "xy" },
    )
    expect(m).toEqual({
      id: "c",
      items: [u("a", 1, "A"), u("b", 2)],
      draft: "xy",
      phase: "working",
    })
    expect(
      mergeChatUpdates({ id: "c", items: [u("a", 1)] }, { id: "c", reset: true, items: [] }),
    ).toEqual({ id: "c", reset: true, items: [] })
  })
})

describe("chat IPC validation", () => {
  it("open: a chat id, a known agent, an absolute folder", () => {
    expect(parseChatOpen({ id: "chat-1", agent: "claude", cwd: "/w", message: "hi" })).toEqual({
      id: "chat-1",
      agent: "claude",
      cwd: "/w",
      message: "hi",
    })
    expect(
      parseChatOpen({ id: "chat-1", agent: "claude", cwd: "/w", resume: "a-b_1" }),
    ).toMatchObject({
      resume: "a-b_1",
    })
    expect(
      parseChatOpen({ id: "chat-1", agent: "claude", cwd: "/w", resume: "--x y" }),
    ).not.toHaveProperty("resume")
    expect(parseChatOpen({ id: "obj-1", agent: "claude", cwd: "/w" })).toBeNull()
    expect(parseChatOpen({ id: "chat-1", agent: "vim", cwd: "/w" })).toBeNull()
    expect(parseChatOpen({ id: "chat-1", agent: "claude", cwd: "w" })).toBeNull()
    expect(parseChatOpen(null)).toBeNull()
  })

  it("answer: allow (always), deny, answers as strings", () => {
    expect(parseChatAnswer({ kind: "allow", always: true })).toEqual({
      kind: "allow",
      always: true,
    })
    expect(parseChatAnswer({ kind: "allow", always: "yes" })).toEqual({ kind: "allow" })
    expect(parseChatAnswer({ kind: "deny" })).toEqual({ kind: "deny" })
    expect(parseChatAnswer({ kind: "answers", answers: { q: "a", n: 1 } })).toEqual({
      kind: "answers",
      answers: { q: "a" },
    })
    expect(parseChatAnswer({ kind: "rm" })).toBeNull()
  })
})

describe("upsertItems: a long session", () => {
  it("keeps the newest CHAT_MAX_ITEMS", async () => {
    const { upsertItems, CHAT_MAX_ITEMS } = await import("./chat-session")
    const many = Array.from({ length: CHAT_MAX_ITEMS }, (_, i) => ({
      id: `i${i}`,
      kind: "assistant" as const,
      text: "x",
      seq: i,
    }))
    const out = upsertItems(many, [
      { id: "new", kind: "assistant", text: "y", seq: CHAT_MAX_ITEMS },
    ])
    expect(out).toHaveLength(CHAT_MAX_ITEMS)
    expect(out[0]!.id).toBe("i1")
    expect(out[out.length - 1]!.id).toBe("new")
  })
})
