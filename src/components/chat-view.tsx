// An agent session as a chat (docs/architecture/DESIGN.md, "Session: Chat and Terminal"): the
// conversation read from the agent's own transcript (main's history worker, only while this view
// is on screen), quiet tool calls folded to one line each, and a composer that types into the
// agent's terminal. The terminal itself stays mounted underneath: Terminal shows it again.
import { useEffect, useMemo, useRef, useState } from "react"
import { useStore } from "../store"
import { ipc } from "../lib/ipc"
import { chatMarkdown } from "../lib/chat-markdown"
import { foldChat, foldLabel, type ChatRow } from "../lib/chat-fold"
import type { ChatItem } from "../lib/remote-chat"
import type { AgentKind } from "../lib/agent-graph"
import { agentInfo } from "../lib/agent-kinds"
import { setSessionView } from "../lib/session-view-store"
import { TerminalManager } from "../terminal/terminal-manager"
import {
  ArrowRight,
  Check,
  FileText,
  MagnifyingGlass,
  PencilSimple,
  TerminalWindow,
  UsersThree,
  Warning,
  XCircle,
} from "./icons"

const POLL_MS = 1200 // while on screen: the worker reads only what's new

type Feed = { items: ChatItem[]; more: boolean } | "none" | null

export function ChatView({
  sessionId,
  kind,
  focused,
}: {
  sessionId: string
  kind: AgentKind
  focused: boolean
}) {
  const [feed, setFeed] = useState<Feed>(null)
  const status = useStore((s) => {
    const byPane = s.agents.rootIds
      .map((id) => s.agents.nodes[id])
      .find((n) => n?.paneId === sessionId)
    return byPane?.status ?? "idle"
  })
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true) // following the newest message (scrolled to the bottom)

  // Poll the conversation while shown (and the window is visible).
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      if (document.visibilityState === "visible") {
        const r = await ipc.chatRead(sessionId).catch(() => null)
        if (!live) return
        setFeed((prev) => {
          if (!r) return prev && prev !== "none" ? prev : "none"
          if (prev && prev !== "none" && sameTail(prev.items, r.items)) return prev
          return { items: r.items, more: r.more }
        })
      }
      if (live) timer = setTimeout(tick, POLL_MS)
    }
    void tick()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [sessionId])

  // Keep the newest message in view while the user hasn't scrolled up.
  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [feed])

  // The keyboard goes to the composer when this pane has it (never to the hidden terminal).
  useEffect(() => {
    if (focused) requestAnimationFrame(() => inputRef.current?.focus())
  }, [focused])

  const rows = useMemo(() => (feed && feed !== "none" ? foldChat(feed.items) : []), [feed])
  const label = agentInfo(kind).label
  const waiting = status === "waiting"

  const send = (text: string) => {
    const msg = text.replace(/\r\n?/g, "\n").trim()
    if (!msg || waiting) return false
    const paste = TerminalManager.bracketedPaste(sessionId) ?? false
    ipc.ptyWrite(sessionId, paste ? `\x1b[200~${msg}\x1b[201~` : msg)
    // Enter on its own, a moment later (a TUI reads a pasted block before its Enter).
    setTimeout(() => ipc.ptyWrite(sessionId, "\r"), 60)
    stick.current = true
    return true
  }

  return (
    <div className="chat-view" data-chat={sessionId}>
      <div
        className="chat-scroll"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        <div className="chat-col">
          {feed === null && <p className="chat-empty">Reading the conversation…</p>}
          {feed === "none" && (
            <p className="chat-empty">
              {label}&apos;s conversation shows here once it has started. You can also use its{" "}
              <button className="link-btn" onClick={() => setSessionView(sessionId, "terminal")}>
                terminal
              </button>
              .
            </p>
          )}
          {feed && feed !== "none" && feed.more && (
            <p className="chat-empty">Older messages are in the terminal&apos;s history.</p>
          )}
          {rows.map((r) => (
            <Row key={r.kind === "tools" ? `t:${r.id}` : r.item.id} row={r} />
          ))}
          {status === "working" && (
            <p className="chat-working">
              <span className="chat-dot" /> {label} is working…
            </p>
          )}
          {waiting && (
            <div className="chat-ask" role="status">
              <Warning size={16} />
              <span>
                <b>{label} is waiting for you.</b> Its question is in its terminal.
              </span>
              <button className="btn primary" onClick={() => setSessionView(sessionId, "terminal")}>
                Answer in the terminal
              </button>
            </div>
          )}
        </div>
      </div>
      <Composer
        inputRef={inputRef}
        label={label}
        disabled={waiting}
        onSend={send}
        onTerminal={() => setSessionView(sessionId, "terminal")}
      />
    </div>
  )
}

/** Same items, same content: a poll that found nothing new keeps the rendered list. Every item
 *  counts (an earlier one changes too: a tool's result, a question's answer). At most a few
 *  hundred items, once a poll: cheap next to a render. */
function sameTail(a: ChatItem[], b: ChatItem[]): boolean {
  if (a.length !== b.length) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

function Row({ row }: { row: ChatRow }) {
  if (row.kind === "tools") return <ToolsRow row={row} />
  return <ItemRow item={row.item} />
}

/** A run of quiet tools (reads, searches) as one line; a click lists them. */
function ToolsRow({ row }: { row: Extract<ChatRow, { kind: "tools" }> }) {
  {
    const [open, setOpen] = useState(false)
    const Icon = /grep|glob|search/i.test(row.name) ? MagnifyingGlass : FileText
    return (
      <div className="chat-tool quiet">
        <button className="chat-tool-line" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <Icon size={15} />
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
          <Check size={14} className="chat-ok" />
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
            <ArrowRight size={15} />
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
          <div className="chat-tool sub">
            <div className="chat-tool-line static">
              <UsersThree size={15} />
              <span className="chat-tool-text">
                Sub-agent: {it.agent.description}{" "}
                <span className="faint">· {it.done ? "done" : "working"}</span>
              </span>
            </div>
          </div>
        )
      const Icon = /edit|write|patch|update/i.test(it.name)
        ? PencilSimple
        : /bash|shell|exec|command/i.test(it.name)
          ? TerminalWindow
          : FileText
      return (
        <div className={`chat-tool${it.error ? " failed" : ""}`}>
          <div className="chat-tool-line static" title={it.result}>
            <Icon size={15} />
            <span className="chat-tool-text">
              {verb(it.name)} <span className="chat-mono">{it.summary}</span>
            </span>
            {it.error ? (
              <XCircle size={14} className="chat-bad" />
            ) : it.done ? (
              <Check size={14} className="chat-ok" />
            ) : (
              <span className="chat-dot" />
            )}
          </div>
        </div>
      )
    }
  }
}

/** A tool's name as a verb (Bash → Ran, Edit → Edited); others as they are. */
function verb(name: string): string {
  if (/^bash$|shell|exec/i.test(name)) return "Ran"
  if (/^edit$|multiedit|patch|update/i.test(name)) return "Edited"
  if (/^write$/i.test(name)) return "Wrote"
  if (/fetch/i.test(name)) return "Fetched"
  return name
}

function Markdown({ text }: { text: string }) {
  const html = useMemo(() => chatMarkdown(text), [text])
  return <div className="chat-assistant md" dangerouslySetInnerHTML={{ __html: html }} />
}

function Composer(props: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  label: string
  disabled: boolean
  onSend: (text: string) => boolean
  onTerminal: () => void
}) {
  const [text, setText] = useState("")
  const submit = () => {
    if (props.onSend(text)) setText("")
  }
  return (
    <form
      className="chat-composer"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="chat-box">
        <textarea
          ref={props.inputRef}
          data-chat-input
          rows={2}
          value={text}
          aria-label={`Message ${props.label}`}
          placeholder={
            props.disabled
              ? `${props.label} is waiting for an answer in its terminal`
              : `Message ${props.label}. Enter sends, Shift+Enter for a new line`
          }
          disabled={props.disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="chat-box-bar">
          <button type="button" className="chat-chip" onClick={props.onTerminal}>
            <TerminalWindow size={13} /> Terminal
          </button>
          <span className="chat-box-spacer" />
          <button
            type="submit"
            className="chat-send"
            aria-label="Send"
            disabled={props.disabled || !text.trim()}
          >
            <ArrowRight size={16} weight="bold" />
          </button>
        </div>
      </div>
    </form>
  )
}
