// What a headless chat's agent is doing between the items: thinking (with its seconds), working,
// and the reply as it's written, revealed smoothly with a caret. Motion follows the system's
// reduce-motion setting (chat.css).
import { useEffect, useRef, useState } from "react"
import type { ChatPhase } from "../lib/chat-session"
import type { AgentKind } from "../lib/agent-graph"
import { agentColor } from "../lib/agent-kinds"
import { activeTheme, useStore } from "../store"
import { Markdown } from "./chat-cards"

// The spinner: a star growing and shrinking (Claude Code's own), at ~8 frames a second.
const FRAMES = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"]

function Spinner({ kind }: { kind: AgentKind }) {
  const scheme = useStore((s) => activeTheme(s).scheme)
  const [i, setI] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    const t = setInterval(() => setI((n) => (n + 1) % FRAMES.length), 120)
    return () => clearInterval(t)
  }, [])
  return (
    <span className="chat-spinner" aria-hidden style={{ color: agentColor(kind, scheme) }}>
      {FRAMES[i]}
    </span>
  )
}

/** Seconds since `since` (ms), ticking each second while `on`. */
function useSeconds(since: number, on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on, since])
  return on ? Math.max(0, Math.floor((now - since) / 1000)) : 0
}

export function Activity(o: {
  phase: ChatPhase
  thinking: number // when thinking started (ms), 0: not thinking
  writing: boolean // the reply is being written (its text shows instead)
  asking: boolean // a card waits on the user
  label: string
  kind: AgentKind
}) {
  const thinking = o.thinking > 0
  const secs = useSeconds(o.thinking, thinking)
  // (once thinking ends: "Thought for 11s", until the turn's over)
  const [thought, setThought] = useState(0)
  const was = useRef(0)
  useEffect(() => {
    if (o.thinking > 0) was.current = o.thinking
    else if (was.current) {
      setThought(Math.max(1, Math.round((Date.now() - was.current) / 1000)))
      was.current = 0
    }
  }, [o.thinking])
  useEffect(() => {
    if (o.phase !== "working") setThought(0)
  }, [o.phase])
  if (o.phase !== "working" || o.asking) return null
  if (thinking)
    return (
      <p className="chat-activity" role="status">
        <Spinner kind={o.kind} />
        <span className="chat-shimmer">Thinking…</span>
        {secs >= 1 && <span className="faint">{secs}s</span>}
      </p>
    )
  return (
    <>
      {thought > 0 && <p className="chat-thought">Thought for {thought}s</p>}
      {!o.writing && (
        <p className="chat-activity" role="status">
          <Spinner kind={o.kind} />
          <span className="chat-shimmer">{o.label} is working…</span>
        </p>
      )}
    </>
  )
}

/** The reply as it's written: new text revealed over a few frames (deltas come in bursts), a
 *  caret at its end. */
export function StreamedText({ text }: { text: string }) {
  const [shown, setShown] = useState(text.length)
  const target = useRef(text.length)
  target.current = text.length
  useEffect(() => {
    if (shown > text.length) {
      setShown(text.length) // (a new reply: start over)
      return
    }
    if (shown === text.length) return
    const id = requestAnimationFrame(() => {
      const left = target.current - shown
      // (catches up within ~10 frames, never slower than 4 characters a frame)
      setShown((s) => Math.min(target.current, s + Math.max(4, Math.ceil(left / 10))))
    })
    return () => cancelAnimationFrame(id)
  }, [shown, text.length])
  return (
    <div className="chat-streaming">
      <Markdown text={text.slice(0, shown)} />
    </div>
  )
}
