import { describe, it, expect } from "vitest"
import { chatId, isChatEntry, isTerminalEntry, OBJECT_PREFIX } from "./entries"

describe("entries", () => {
  it("a session id is a terminal entry", () => {
    expect(isTerminalEntry(crypto.randomUUID())).toBe(true)
    expect(isTerminalEntry("a")).toBe(true)
  })

  it("an object id is not", () => {
    expect(isTerminalEntry(`${OBJECT_PREFIX}${crypto.randomUUID()}`)).toBe(false)
  })

  it("a chat id is a chat entry, not a terminal", () => {
    const id = chatId(crypto.randomUUID())
    expect(isChatEntry(id)).toBe(true)
    expect(isTerminalEntry(id)).toBe(false)
    expect(isChatEntry(crypto.randomUUID())).toBe(false)
  })
})
