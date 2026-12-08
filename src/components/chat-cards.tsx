// The chat's cards (docs/architecture/DESIGN.md, "Session: Chat and Terminal"): a conversation's
// items as the chat views draw them, quiet tool calls folded to one line. Shared by the
// terminal session's chat (chat-view) and the headless one (headless-chat-view).
import { useContext, useMemo, useState } from "react"
import { ChatPane } from "./chat-pane"
import { usePolicy } from "../lib/policy-store"
import { ipc } from "../lib/ipc"
import { chatMarkdown } from "../lib/chat-markdown"
import { foldLabel, type ChatRow } from "../lib/chat-fold"
import type { ChatItem } from "../lib/remote-chat"
import { toolKind, type ToolKind } from "../lib/agent-kinds"
import { toolOutcome, type Outcome } from "../lib/chat-outcome"
import {
  ChatCircle,
  Check,
  FileCode,
  FileText,
  Globe,
  MagnifyingGlass,
  MinusCircle,
  Robot,
  TerminalWindow,
  Wrench,
  XCircle,
} from "./icons"

/** The rule that blocked tool call `id` in this pane, if one did. */
function useBlockedBy(id: string): string | undefined {
  const pane = useContext(ChatPane)
  return usePolicy((s) => {
    if (!pane) return undefined
    const ds = s.decisions[pane]
    if (!ds) return undefined
    for (let i = ds.length - 1; i >= 0; i--)
      if (ds[i]!.toolUseId === id) return ds[i]!.decision === "block" ? ds[i]!.rule : undefined
    return undefined
  })
}

export function Row({ row }: { row: ChatRow }) {
  if (row.kind === "tools") return <ToolsRow row={row} />
  return <ItemRow item={row.item} />
}

/** A tool kind's icon on its card. */
const TOOL_ICON: Record<ToolKind, typeof FileText> = {
  read: FileText,
  search: MagnifyingGlass,
  edit: FileCode,
  shell: TerminalWindow,
  fetch: Globe,
  other: Wrench,
}

/** A card's right side: the outcome's words, or its mark (✓, ✕); a dot while it runs. */
function OutcomeMark({ o }: { o: Outcome | undefined }) {
  if (!o) return <span className="chat-dot" aria-label="running" />
  if (o.text) return <span className={`chat-outcome ${o.tone}`}>{o.text}</span>
  if (o.tone === "bad") return <XCircle size={14} className="chat-bad" aria-label="failed" />
  if (o.tone === "dim") return <MinusCircle size={14} className="faint" aria-label="stopped" />
  return <Check size={14} className="chat-ok" aria-label="done" />
}

/** A run of quiet tools (reads, searches) as one line; a click lists them. */
function ToolsRow({ row }: { row: Extract<ChatRow, { kind: "tools" }> }) {
  const [open, setOpen] = useState(false)
  const Icon = TOOL_ICON[toolKind(row.name)]
  return (
    <div className="chat-tool quiet">
      <button className="chat-tool-line" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Icon size={15} className="chat-tool-icon" />
        <span className="chat-tool-text">
          {foldLabel(row.name, row.items.length)}{" "}
          <span className="chat-mono faint">
            {row.items
              .map((t) => t.summary.split(/[\\/]/).pop())
              .slice(0, 4)
              .join(", ")}
            {row.items.length > 4 ? "…" : ""}
          </span>
        </span>
        <OutcomeMark o={row.items.every((t) => t.done || t.stopped) ? { tone: "ok" } : undefined} />
      </button>
      {open && (
        <ul className="chat-tool-list">
          {row.items.map((t) => (
            <li key={t.id} className="chat-mono">
              {t.summary}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ItemRow({ item: it }: { item: ChatItem }) {
  switch (it.kind) {
    case "user":
      return <div className="chat-user">{it.text}</div>
    case "assistant":
      return <Markdown text={it.text} />
    case "interrupted":
      return <p className="chat-empty">Stopped.</p>
    case "question":
      return (
        <div className="chat-tool">
          <div className="chat-tool-line static">
            <ChatCircle size={15} className="chat-tool-icon" />
            <span className="chat-tool-text">
              Asked: {it.questions.map((q) => q.question).join(" · ")}
              {it.answer && <span className="faint"> — {it.answer}</span>}
            </span>
          </div>
        </div>
      )
    case "tool": {
      if (it.agent)
        return (
          <div className={`chat-tool sub${it.error ? " failed" : ""}`}>
            <div className="chat-tool-line static" title={it.result}>
              <Robot size={15} className="chat-tool-icon" />
              <span className="chat-tool-text">Sub-agent: {it.agent.description}</span>
              <OutcomeMark o={toolOutcome(it)} />
            </div>
          </div>
        )
      return <ToolRow item={it} />
    }
  }
}

function ToolRow({ item: it }: { item: Extract<ChatItem, { kind: "tool" }> }) {
  const blockedBy = useBlockedBy(it.callId ?? it.id)
  const Icon = TOOL_ICON[toolKind(it.name)]
  return (
    <div className={`chat-tool${(it.error && !it.stopped) || blockedBy ? " failed" : ""}`}>
      <div className="chat-tool-line static" title={it.result}>
        <Icon size={15} className="chat-tool-icon" />
        <span className="chat-tool-text">
          {verb(it.name)} <span className="chat-mono">{it.summary}</span>
        </span>
        {blockedBy ? (
          <span className="chat-outcome bad">Blocked by {blockedBy}</span>
        ) : (
          <OutcomeMark o={toolOutcome(it)} />
        )}
      </div>
    </div>
  )
}

/** A tool's name as a verb (a shell → Ran, an edit → Edited); others as they are. */
function verb(name: string): string {
  const VERB: Partial<Record<ToolKind, string>> = {
    shell: "Ran",
    edit: "Edited",
    fetch: "Fetched",
    read: "Read",
  }
  return VERB[toolKind(name)] ?? name
}

/** A link that shows its own address (a bare URL the reply wrote out): nothing hidden. */
const shownAs = (text: string, href: string) => {
  const t = text.trim().replace(/\/$/, "")
  const h = href.trim().replace(/\/$/, "")
  return t === h || `mailto:${t}` === h
}

export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => chatMarkdown(text), [text])
  return (
    <div
      className="chat-assistant md"
      dangerouslySetInnerHTML={{ __html: html }}
      // A link opens in the system's browser (the window never opens one itself). One whose
      // text isn't its address asks first, naming it, as the terminal's hyperlinks do: an
      // agent's reply can carry a link written by a page it read.
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest?.("a[href]")
        if (!a) return
        e.preventDefault()
        const href = a.getAttribute("href")!
        // (a mail link opens the mail app, nothing to hide; the confirm takes web links only)
        if (shownAs(a.textContent ?? "", href) || /^mailto:/i.test(href)) ipc.openExternal(href)
        else ipc.openExternalConfirm(href)
      }}
    />
  )
}
