import { describe, it, expect, vi, beforeEach } from "vitest"
import { ipc } from "./ipc"
import { attachLiveChats, closeChat, isClosingChat, openChat } from "./chat-store"
import type { ChatEntry } from "./folder-entries"

const entry: ChatEntry = { kind: "chat", agent: "claude", cwd: "/w/shop" }

beforeEach(() => vi.clearAllMocks())

describe("chat-store: open and close", () => {
  it("nothing opens a chat while it closes; a second close waits on the first", async () => {
    let gone: () => void = () => {}
    vi.mocked(ipc.chatClose).mockImplementationOnce(() => new Promise<void>((ok) => (gone = ok)))
    const first = closeChat("chat-a")
    expect(isClosingChat("chat-a")).toBe(true)
    expect(closeChat("chat-a")).toBe(first)
    openChat("chat-a", entry)
    expect(ipc.chatOpen).not.toHaveBeenCalled()
    gone()
    await first
    expect(isClosingChat("chat-a")).toBe(false)
    openChat("chat-a", entry)
    expect(ipc.chatOpen).toHaveBeenCalledTimes(1)
  })

  it("after a reload: attaches to live chats a tab holds, closes the ones none does", async () => {
    vi.mocked(ipc.chatLive).mockResolvedValueOnce(["chat-b", "chat-orphan"])
    await attachLiveChats({ "chat-b": entry })
    expect(ipc.chatOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "chat-b" }))
    expect(ipc.chatClose).toHaveBeenCalledWith("chat-orphan")
  })
})
