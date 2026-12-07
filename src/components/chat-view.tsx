// An agent session as a chat (docs/architecture/DESIGN.md, "Session: Chat and Terminal"): the
// conversation read from the agent's own transcript (main's history worker, only while this view
// is on screen), quiet tool calls folded to one line each, and a composer that types into the
// agent's terminal. The terminal itself stays mounted underneath: Terminal shows it again.
import { useEffect, useMemo, useRef, useState } from "react"
import { useStore } from "../store"
import { ipc } from "../lib/ipc"
import { chatMarkdown } from "../lib/chat-markdown"
import { foldChat, foldLabel, type ChatRow } from "../lib/chat-fold"
import { agentReady, dialogAtBottom, dialogIsText } from "../lib/tui-dialog"
import type { ChatItem } from "../lib/remote-chat"
import { paneLeads, type AgentKind } from "../lib/agent-graph"
import {
  AGENT_SCREENS,
  agentInfo,
  asksSomething,
  toolKind,
  type ToolKind,
} from "../lib/agent-kinds"
import { setSessionView } from "../lib/session-view-store"
import { overlayOpen } from "./refocus-terminal"
import { TerminalManager } from "../terminal/terminal-manager"
import { focusChat } from "../terminal/chat-shown"
import {
  ArrowRight,
  Check,
  FileText,
  MagnifyingGlass,
  MinusCircle,
  PencilSimple,
  TerminalWindow,
  UsersThree,
  Warning,
  XCircle,
} from "./icons"

/** The agent may not be the one reading input any more (its shell is, or can't be told apart). */
const agentGone = (id: string): boolean => {
  if (TerminalManager.shellAtPrompt(id)) return true
  if (TerminalManager.shellIntegrated(id)) return false
  return screenState(id) !== "ready"
}

/** What the agent's terminal shows at its bottom: a dialog, plainly its prompt / work, or neither. */
const screenState = (id: string): "dialog" | "ready" | "unknown" => {
  const lines = TerminalManager.screenLines(id)
  if (!lines) return "unknown"
  if (dialogAtBottom(lines)) return "dialog"
  return agentReady(lines) ? "ready" : "unknown"
}

const POLL_MS = 1200 // while on screen: the worker reads only what's new
const RELEASE_MS = 30_000 // a chat gone this long: the worker drops its reader
const releases = new Map<string, ReturnType<typeof setTimeout>>()

type Feed =
  { key: string; rev: number; kind: AgentKind; items: ChatItem[]; more: boolean } | "none" | null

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
  const known = useRef<{ key: string; rev: number } | undefined>(undefined) // what the worker sent last
  // (the pane's lead session, as the sidebar and the pane's icon read it)
  const status = useStore((s) => paneLeads(s.agents)[sessionId]?.status ?? "idle")
  // A question or permission (not Claude's idle reminder): only then the composer waits.
  const asking = useStore((s) => {
    const lead = paneLeads(s.agents)[sessionId]
    return !!lead && asksSomething(lead)
  })
  // …or a dialog its terminal shows that no hook told of (a trust prompt, a picker, a question
  // a hook came late for): read from the screen on each poll, and again at Send.
  const [screen, setScreen] = useState<"dialog" | "ready" | "unknown">("unknown")
  // (the hooks say when an agent starts asking, not always when it stops: an Esc, an approval;
  // its own footer on screen, "? for shortcuts" or "esc to interrupt", settles a stale one)
  const waiting = screen === "dialog" || (asking && screen !== "ready")
  const [note, setNote] = useState("")
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true) // following the newest message (scrolled to the bottom)

  // Poll the conversation while shown (and the window is visible).
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      if (document.visibilityState === "visible") {
        setScreen(screenState(sessionId))
        const r = await ipc.chatRead(sessionId, known.current).catch(() => "error" as const)
        if (!live) return
        // (a slow or failed read isn't "no conversation": keep what's shown, or "Reading…")
        if (r === "error" || (r && "unavailable" in r)) {
          // nothing
        } else if (!r) {
          known.current = undefined
          // (the same agent's conversation stays while its lead can't be read; another agent's not)
          setFeed((prev) => (prev && prev !== "none" && prev.kind === kind ? prev : "none"))
        } else if (!("unchanged" in r)) {
          known.current = { key: r.key, rev: r.rev }
          // A new lead (/clear, another agent) replaces the old conversation, even while empty;
          // the same lead's empty transcript (not written yet) shows the hint.
          setFeed(
            r.items.length
              ? { key: r.key, rev: r.rev, kind, items: r.items, more: r.more }
              : "none",
          )
        }
      }
      if (live) timer = setTimeout(tick, POLL_MS)
    }
    void tick()
    clearTimeout(releases.get(sessionId)) // shown again: keep its reader
    return () => {
      live = false
      clearTimeout(timer)
      // The worker lets go of this pane's reader, after a grace: a quick Chat → Terminal → Chat
      // (or a surface switch) doesn't read a long transcript from the start again.
      releases.set(
        sessionId,
        setTimeout(() => {
          releases.delete(sessionId)
          ipc.chatRelease(sessionId)
        }, RELEASE_MS),
      )
    }
  }, [sessionId, kind])

  // Keep the newest message in view while the user hasn't scrolled up.
  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [feed])

  // The keyboard goes to the chat when this pane has it (never to the hidden terminal): on focus,
  // and when a wait starts or ends (the composer is disabled while the agent asks; the chat
  // holds the keys then, and the composer takes them back after). Only from nowhere or from
  // inside this chat: never from a field the user is typing in elsewhere.
  useEffect(() => {
    if (!focused || overlayOpen()) return
    requestAnimationFrame(() => {
      const a = document.activeElement
      const here =
        a === document.body || !a || !!a.closest?.(`[data-chat="${CSS.escape(sessionId)}"]`)
      if (!overlayOpen() && here) focusChat(sessionId)
    })
  }, [focused, waiting, sessionId])

  const rows = useMemo(() => (feed && feed !== "none" ? foldChat(feed.items) : []), [feed])
  const label = agentInfo(kind).label

  const send = (text: string) => {
    const msg = text
      .replace(/\r\n?/g, "\n")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "") // (no ESC, ^C, paste ends)
      .trim()
    if (!msg || waiting) return false
    // (the screen right now, not the last poll's: a dialog that came up since gets nothing, and
    // the hooks' "asking" holds unless the screen plainly shows the agent free)
    const fresh = screenState(sessionId)
    if (fresh === "dialog" || (asking && fresh !== "ready")) {
      setScreen(fresh)
      return false
    }
    // The shell is at its own prompt (the agent has exited): the text would run as a command.
    // Without hexmap's integration (fish, a failed one) that's unknown: the screen must plainly
    // show the agent then (its own footer), or nothing is typed.
    if (agentGone(sessionId)) {
      setNote(`${label} isn't running in this terminal any more: nothing was sent.`)
      return false
    }
    setNote("")
    // (a leading "!" switches Claude, Codex and OpenCode to running a shell command: a space
    // in front keeps it the message it reads as)
    const text2 = msg.startsWith(AGENT_SCREENS.shellPrefix) ? ` ${msg}` : msg
    const paste = TerminalManager.bracketedPaste(sessionId) ?? false
    // (not pasted: each newline would be an Enter, so the message goes as one line)
    ipc.ptyWrite(
      sessionId,
      paste ? `\x1b[200~${text2}\x1b[201~` : text2.replace(/\n+/g, " ").replace(/\t/g, "  "),
    )
    // Enter on its own, a moment later (a TUI reads a pasted block before its Enter). Checked
    // again then for one thing: a dialog that replaced the input box meanwhile (every agent draws
    // its dialogs in place of its input box) would take that Enter as its answer. Our own text
    // still on screen says the input box is there: what looks like a dialog is the message.
    setTimeout(() => {
      // (the agent quit meanwhile: an Enter would run the text in the shell; issue #1's case)
      if (TerminalManager.shellAtPrompt(sessionId)) {
        setNote(`Not sent: ${label} exited. Your text is at the shell prompt.`)
        return
      }
      const d = dialogAtBottom(TerminalManager.screenLines(sessionId) ?? [])
      if (d && !dialogIsText(d, text2)) {
        setScreen("dialog")
        setNote(
          `Not sent: ${label} started asking something. Your text is in its input; answer first.`,
        )
        return
      }
      ipc.ptyWrite(sessionId, "\r")
    }, 60)
    stick.current = true
    return true
  }

  return (
    // (tabIndex: it takes the keyboard itself while the composer is disabled, the agent waiting)
    <div className="chat-view" data-chat={sessionId} tabIndex={-1}>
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
      {note && (
        <p className="chat-note" role="status">
          {note}
        </p>
      )}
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

function Row({ row }: { row: ChatRow }) {
  if (row.kind === "tools") return <ToolsRow row={row} />
  return <ItemRow item={row.item} />
}

/** A run of quiet tools (reads, searches) as one line; a click lists them. */
function ToolsRow({ row }: { row: Extract<ChatRow, { kind: "tools" }> }) {
  {
    const [open, setOpen] = useState(false)
    const Icon = toolKind(row.name) === "search" ? MagnifyingGlass : FileText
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
          {row.items.every((t) => t.done || t.stopped) ? (
            <Check size={14} className="chat-ok" />
          ) : (
            <span className="chat-dot" />
          )}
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
      const kind = toolKind(it.name)
      const Icon = kind === "edit" ? PencilSimple : kind === "shell" ? TerminalWindow : FileText
      return (
        <div className={`chat-tool${it.error ? " failed" : ""}`}>
          <div className="chat-tool-line static" title={it.result}>
            <Icon size={15} />
            <span className="chat-tool-text">
              {verb(it.name)} <span className="chat-mono">{it.summary}</span>
            </span>
            {it.error ? (
              <XCircle size={14} className="chat-bad" />
            ) : it.stopped ? (
              <MinusCircle size={14} className="faint" aria-label="stopped" />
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

function Markdown({ text }: { text: string }) {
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
