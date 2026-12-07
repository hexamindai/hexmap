// The chat view's rows: the transcript's items with runs of the same quiet tool (reads, searches)
// folded into one line, as hexmap's design shows them ("Read 3 files"). Pure.
import type { ChatItem } from "./remote-chat"

type Tool = Extract<ChatItem, { kind: "tool" }>

export type ChatRow =
  { kind: "item"; item: ChatItem } | { kind: "tools"; id: string; name: string; items: Tool[] }

// Tools that only look: several in a row read as one step.
const QUIET = new Set(["Read", "Grep", "Glob", "LS", "read", "grep", "glob", "list", "view"])

export function foldChat(items: ChatItem[]): ChatRow[] {
  const rows: ChatRow[] = []
  for (const it of items) {
    const last = rows[rows.length - 1]
    if (it.kind === "tool" && !it.agent && QUIET.has(it.name) && !it.error) {
      if (last?.kind === "tools" && last.name === it.name) last.items.push(it)
      else rows.push({ kind: "tools", id: it.id, name: it.name, items: [it] })
    } else rows.push({ kind: "item", item: it })
  }
  return rows
}

/** A folded run's one line: "Read 3 files", "Searched 2 times". */
export function foldLabel(name: string, n: number): string {
  const lower = name.toLowerCase()
  if (lower === "read" || lower === "view") return n === 1 ? "Read a file" : `Read ${n} files`
  if (lower === "grep" || lower === "glob") return n === 1 ? "Searched" : `Searched ${n} times`
  return n === 1 ? name : `${name} × ${n}`
}
