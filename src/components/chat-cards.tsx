// The chat's cards (docs/architecture/DESIGN.md, "Session: Chat and Terminal"): a conversation's
// items as the chat views draw them, quiet tool calls folded to one line. Shared by the
// terminal session's chat (chat-view) and the headless one (headless-chat-view).
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useStore } from "../store"
import { ChatPane, ChatWaiting } from "./chat-pane"
import { usePolicy } from "../lib/policy-store"
import { ipc } from "../lib/ipc"
import { chatMarkdown } from "../lib/chat-markdown"
import { foldLabel, type ChatRow } from "../lib/chat-fold"
import type { ChatItem } from "../lib/remote-chat"
import { toolKind, type ToolKind } from "../lib/agent-kinds"
import { toolOutcome, type Outcome } from "../lib/chat-outcome"
import {
  CaretUp,
  ChatCircle,
  Check,
  FileCode,
  FileText,
  Globe,
  Lock,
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

/** A conversation shows its latest rows, this many more for each "Show earlier". */
export const ROWS_PAGE = 60

/** Rows as the chat draws them: calls in a row make one timeline, with text and messages between. */
// (a circle per call joined by a line: the canvas's "Session: Chat")
// A long conversation keeps its page small: the latest ROWS_PAGE rows, following new ones, and
// "Show earlier" for the rest. Away from the bottom (scrolled up, or earlier rows shown) the
// window holds at its first row, so nothing being read moves; back at the bottom, it follows.
// `head` shows over the first row once nothing is hidden. Keyed by its conversation.
export function Rows({ rows: all, head }: { rows: ChatRow[]; head?: ReactNode }) {
  // (held: the first row's items, and how many rows showed; null: following the latest)
  const [hold, setHold] = useState<{ ids: string[]; count: number } | null>(null)
  const mark = useRef<HTMLSpanElement>(null)
  // (the scroller and the distance to its bottom, before showing more: kept after)
  const anchor = useRef<{ el: Element; fromBottom: number } | null>(null)
  useLayoutEffect(() => {
    const a = anchor.current
    if (!a) return
    a.el.scrollTop = a.el.scrollHeight - a.fromBottom
    anchor.current = null
  }, [hold])
  // Held: from the row holding its first item (a fold regroups rows, never items); that item
  // gone from the feed (a terminal chat's tail): as many rows as showed.
  const at = hold ? all.findIndex((r) => idsOf(r).some((id) => hold.ids.includes(id))) : -1
  const start = !hold
    ? Math.max(0, all.length - ROWS_PAGE)
    : at >= 0
      ? at
      : Math.max(0, all.length - hold.count)
  const rows = start ? all.slice(start) : all
  const now = useRef({ ids: [] as string[], count: 0 })
  now.current = { ids: rows[0] ? idsOf(rows[0]) : [], count: rows.length }
  const sliding = !hold && all.length > ROWS_PAGE
  useEffect(() => {
    const el = mark.current?.closest(".chat-scroll")
    if (!el) return
    const check = () => {
      const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      if (!bottom && sliding) setHold({ ...now.current })
      else if (bottom && hold) setHold(null)
    }
    check() // (already up when it starts sliding, or when held: no scroll event says so)
    el.addEventListener("scroll", check, { passive: true })
    return () => el.removeEventListener("scroll", check)
  }, [sliding, hold])
  const out: ReactNode[] = [<span key="mark" ref={mark} hidden />]
  if (start)
    out.push(
      <button
        key="earlier"
        className="chat-earlier"
        onClick={() => {
          const el = mark.current?.closest(".chat-scroll")
          if (el) anchor.current = { el, fromBottom: el.scrollHeight - el.scrollTop }
          const to = Math.max(0, start - ROWS_PAGE)
          setHold({ ids: idsOf(all[to]!), count: all.length - to })
        }}
      >
        <CaretUp size={14} /> Show earlier
      </button>,
    )
  else if (head) out.push(<div key="head">{head}</div>)
  // (a timeline cut by the window keeps the key of its run's first step: no remount as it slides)
  let runStart = start
  while (runStart > 0 && isStep(all[runStart - 1]!) && isStep(all[start]!)) runStart--
  let steps: ChatRow[] = []
  let firstGroup = true
  const flush = () => {
    if (!steps.length) return
    const lead = firstGroup && steps[0] === rows[0] ? all[runStart]! : steps[0]!
    firstGroup = false
    out.push(
      <div key={`s:${keyOf(lead)}`} className="chat-steps">
        {steps.map((r) => (
          <Row key={keyOf(r)} row={r} />
        ))}
      </div>,
    )
    steps = []
  }
  for (const r of rows) {
    if (isStep(r)) steps.push(r)
    else {
      flush()
      out.push(<Row key={keyOf(r)} row={r} />)
    }
  }
  flush()
  return <>{out}</>
}

const idsOf = (r: ChatRow) => (r.kind === "tools" ? r.items.map((t) => t.id) : [r.item.id])
const keyOf = (r: ChatRow) => (r.kind === "tools" ? `t:${r.id}` : r.item.id)
const isStep = (r: ChatRow) =>
  r.kind === "tools" || r.item.kind === "tool" || r.item.kind === "question"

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

/** A step's right side: the outcome's words, or its mark (✓, ✕); nothing while it runs (its
 *  circle spins). */
function OutcomeMark({ o }: { o: Outcome | undefined }) {
  if (!o) return null
  if (o.text) return <span className={`chat-outcome ${o.tone}`}>{o.text}</span>
  if (o.tone === "bad") return <XCircle size={14} className="chat-bad" aria-label="failed" />
  if (o.tone === "dim") return <MinusCircle size={14} className="faint" aria-label="stopped" />
  return <Check size={14} className="chat-ok" aria-label="done" />
}

type Tone = "" | "running" | "failed" | "blocked" | "waiting"

/** One step of the timeline: its circle (a spinner while it runs), its name and what it
 *  touches, its outcome. */
function Step(o: {
  icon: typeof FileText
  tone: Tone
  name: string
  summary: ReactNode
  right?: ReactNode
  title?: string
  onClick?: () => void
  expanded?: boolean
}) {
  const Icon = o.tone === "blocked" ? Lock : o.icon
  const inner = (
    <>
      <span className="chat-step-dot" aria-hidden>
        <Icon size={14} />
      </span>
      <span className="chat-step-name">{o.name}</span>
      <span className="chat-step-what">{o.summary}</span>
      {o.right}
    </>
  )
  return o.onClick ? (
    <button
      className={`chat-step ${o.tone}`}
      title={o.title}
      onClick={o.onClick}
      aria-expanded={o.expanded}
    >
      {inner}
    </button>
  ) : (
    <div className={`chat-step ${o.tone}`} title={o.title}>
      {inner}
    </div>
  )
}

/** Seconds a running call has run, from 2 s on (ticks only while it runs). */
function useRunning(since: number | undefined, running: boolean): string {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running || !since) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [running, since])
  if (!running || !since) return ""
  const s = Math.floor((now - since) / 1000)
  return s >= 2 ? `${s}s` : ""
}

/** A run of quiet tools (reads, searches) as one step; a click lists them. */
function ToolsRow({ row }: { row: Extract<ChatRow, { kind: "tools" }> }) {
  const [open, setOpen] = useState(false)
  const running = !row.items.every((t) => t.done || t.stopped || t.result !== undefined)
  return (
    <>
      <Step
        icon={TOOL_ICON[toolKind(row.name)]}
        tone={running ? "running" : ""}
        name={row.name}
        summary={
          <>
            {row.items
              .map((t) => t.summary.split(/[\\/]/).pop())
              .slice(0, 4)
              .join(", ")}
            {row.items.length > 4 ? "…" : ""}
          </>
        }
        right={<span className="chat-outcome dim">{foldLabel(row.name, row.items.length)}</span>}
        onClick={() => setOpen((v) => !v)}
        expanded={open}
      />
      {open && (
        <ul className="chat-step-list">
          {row.items.map((t) => (
            <li key={t.id}>{t.summary}</li>
          ))}
        </ul>
      )}
    </>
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
        <Step
          icon={ChatCircle}
          tone=""
          name="Asked"
          summary={
            <>
              {it.questions.map((q) => q.question).join(" · ")}
              {it.answer && <span className="faint"> — {it.answer}</span>}
            </>
          }
        />
      )
    case "tool":
      return <ToolRow item={it} />
  }
}

function ToolRow({ item: it }: { item: Extract<ChatItem, { kind: "tool" }> }) {
  const blockedBy = useBlockedBy(it.callId ?? it.id)
  const waiting = useContext(ChatWaiting) === (it.callId ?? it.id)
  const o = toolOutcome(it)
  const running = !o && !blockedBy && !waiting
  const secs = useRunning(it.at, running)
  const tone: Tone = blockedBy
    ? "blocked"
    : waiting
      ? "waiting"
      : running
        ? "running"
        : it.error && !it.stopped
          ? "failed"
          : ""
  return (
    <Step
      icon={it.agent ? Robot : TOOL_ICON[toolKind(it.name)]}
      tone={tone}
      name={it.agent ? "Agent" : it.name}
      summary={it.agent ? it.agent.description : it.summary}
      title={it.result}
      right={
        blockedBy ? (
          <span className="chat-outcome bad">
            Blocked by{" "}
            <button onClick={() => useStore.getState().openView("policies")}>{blockedBy}</button>
          </span>
        ) : waiting ? (
          <span className="chat-outcome wait">Waiting for you</span>
        ) : running ? (
          secs && <span className="chat-outcome dim">{secs}</span>
        ) : (
          <OutcomeMark o={o} />
        )
      }
    />
  )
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
