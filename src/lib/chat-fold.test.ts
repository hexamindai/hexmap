import { describe, expect, it } from "vitest"
import { foldChat, foldLabel } from "./chat-fold"
import type { ChatItem } from "./remote-chat"

const tool = (id: string, name: string, extra = {}): ChatItem => ({
  id,
  kind: "tool",
  name,
  summary: id,
  ...extra,
})

describe("foldChat", () => {
  it("folds a run of the same quiet tool into one row; others stay as they are", () => {
    const rows = foldChat([
      { id: "u", kind: "user", text: "hi" },
      tool("a", "Read"),
      tool("b", "Read"),
      tool("c", "Bash"),
      tool("d", "Read"),
      tool("e", "Read", { error: true }),
    ])
    expect(rows.map((r) => (r.kind === "tools" ? `tools:${r.items.length}` : r.item.id))).toEqual([
      "u",
      "tools:2",
      "c",
      "tools:1",
      "e", // a failed read shows on its own
    ])
  })
})

describe("foldLabel", () => {
  it("says it in words", () => {
    expect(foldLabel("Read", 3)).toBe("Read 3 files")
    expect(foldLabel("Read", 1)).toBe("Read a file")
    expect(foldLabel("Grep", 2)).toBe("Searched 2 times")
  })
})
