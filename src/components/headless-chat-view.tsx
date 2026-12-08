// A headless chat session (docs/plan/active/PR3_HEADLESS_CHAT.md): the agent runs with no terminal,
// its host in main drives it, and this view draws the conversation, sends messages and answers
// the agent's asks by clicks. No screen reading: the host knows when the agent can take a message.
import { useEffect, useMemo, useRef, useState } from "react"
import { useStore } from "../store"
import { foldChat } from "../lib/chat-fold"
import { agentInfo } from "../lib/agent-kinds"
import { shortModel } from "../lib/fleet-facts"
import type { ChatEntry } from "../lib/folder-entries"
import type { ChatAsk } from "../lib/chat-session"
import { answerChat, closeChat, openChat, sendChat, stopChat, useChats } from "../lib/chat-store"
import { focusChat } from "../terminal/chat-shown"
import { overlayOpen } from "./refocus-terminal"
import { Rows } from "./chat-cards"
import { ChatPane, ChatWaiting } from "./chat-pane"
import { Activity, StreamedText } from "./chat-activity"
import { Composer } from "./chat-view"
import { ChatCircle, ShieldWarning } from "./icons"
import "./chat.css"

export function HeadlessChatView({ entryId, focused }: { entryId: string; focused: boolean }) {
  const entry = useStore((s) => s.objects[entryId]) as ChatEntry | undefined
  const chat = useChats((s) => s.chats[entryId])
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true) // following the newest message (scrolled to the bottom)
  const refill = useRef<((text: string) => void) | null>(null)
  const [note, setNote] = useState("")

  // Shown: its host opens (a new session's is already opening; after a relaunch it resumes now).
  useEffect(() => {
    if (entry?.kind === "chat") openChat(entryId, entry)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per entry, not per field
  }, [entryId])

  const items = chat?.items
  const rows = useMemo(() => (items ? foldChat(items) : []), [items])
  const draft = chat?.draft ?? ""
  const phase = chat?.phase ?? "starting"
  const ask = chat?.ask ?? null
  const kind = entry?.agent ?? "claude"
  const label = agentInfo(kind).label

  // Keep the newest message in view while the user hasn't scrolled up.
  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [rows, draft, ask, phase])

  // The keyboard goes to the composer when this pane has it (and back after an ask).
  useEffect(() => {
    if (!focused || overlayOpen()) return
    requestAnimationFrame(() => {
      const a = document.activeElement
      const here =
        a === document.body || !a || !!a.closest?.(`[data-chat="${CSS.escape(entryId)}"]`)
      if (!overlayOpen() && here) focusChat(entryId)
    })
  }, [focused, ask, phase, entryId])

  if (!entry) return null
  const ready = phase === "idle" || phase === "working"
  const send = (text: string) => {
    const msg = text.replace(/\r\n?/g, "\n").trim()
    if (!msg || !ready || ask) return false
    setNote("")
    stick.current = true
    void sendChat(entryId, msg).then((ok) => {
      if (ok) return
      refill.current?.(text) // (refused: back in the box, as the note says)
      setNote(`${label} couldn't take that message now: it's still in the box.`)
    })
    return true
  }
  // (`fresh`: a new session in its place, when the saved one can't be resumed any more)
  const again = (fresh = false) => {
    setNote("")
    if (fresh) useStore.getState().setChatSession(entryId, undefined)
    void closeChat(entryId).then(() => {
      // (its tab may have closed meanwhile: nothing to open then)
      const e = useStore.getState().objects[entryId]
      if (e?.kind === "chat") openChat(entryId, e)
    })
  }

  return (
    <div
      className="chat-view headless"
      data-chat={entryId}
      tabIndex={-1}
      onKeyDown={(e) => {
        // Esc stops the turn (as in the agent's own terminal)
        if (e.key === "Escape" && phase === "working" && !ask) {
          e.preventDefault()
          stopChat(entryId)
        }
      }}
    >
      <div className="chat-main">
        <div
          className="chat-scroll"
          ref={listRef}
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
          }}
        >
          <div className="chat-col">
            {phase === "starting" && !rows.length && (
              <p className="chat-empty">
                {entry.sessionId ? `Resuming ${label}…` : `Starting ${label}…`}
              </p>
            )}
            {ready && !rows.length && !draft && (
              <p className="chat-empty">
                Ask {label} something below. It works in {entry.cwd}.
              </p>
            )}
            <ChatPane.Provider value={entryId}>
              <ChatWaiting.Provider value={ask?.kind === "permission" ? ask.id : null}>
                <Rows rows={rows} />
              </ChatWaiting.Provider>
            </ChatPane.Provider>
            <Activity
              phase={phase}
              thinking={chat?.thinking ?? 0}
              writing={!!draft}
              asking={!!ask}
              label={label}
              kind={kind}
            />
            {draft && <StreamedText text={draft} />}
            {ask && <AskCard key={ask.id} entryId={entryId} ask={ask} label={label} />}
            {(phase === "ended" || phase === "failed") && (
              <div className={`chat-ended${phase === "failed" ? " failed" : ""}`} role="status">
                <span>
                  {chat?.error ||
                    (phase === "failed" ? `${label} stopped.` : `${label} isn't running.`)}
                </span>
                <button className="chat-ask-btn quiet" onClick={() => again()}>
                  {entry.sessionId || chat?.sessionId ? "Resume" : "Start again"}
                </button>
                {phase === "failed" && entry.sessionId && (
                  <button className="chat-ask-btn quiet" onClick={() => again(true)}>
                    Start a new session
                  </button>
                )}
              </div>
            )}
            {ready && chat?.error && <p className="chat-note error">{chat.error}</p>}
          </div>
        </div>
        {note && (
          <p className="chat-note" role="status">
            {note}
          </p>
        )}
        <Composer
          refill={refill}
          inputRef={inputRef}
          kind={kind}
          label={label}
          model={shortModel(kind, chat?.model)}
          disabled={!ready || !!ask}
          waitingWords={
            ask
              ? `${label} is waiting for your answer above`
              : phase === "starting"
                ? `${label} is starting…`
                : `${label} isn't running`
          }
          chipTitle={`${label} runs headless here: no terminal`}
          onSend={send}
          onStop={phase === "working" && !ask ? () => stopChat(entryId) : undefined}
        />
      </div>
    </div>
  )
}

/** What the agent waits on: a permission (Allow once / Always / Deny) or a question's options. */
function AskCard({ entryId, ask, label }: { entryId: string; ask: ChatAsk; label: string }) {
  if (ask.kind === "permission")
    return (
      <div className="chat-ask" role="group" aria-label={`${label} asks for permission`}>
        <div className="chat-ask-head">
          <ShieldWarning size={16} />
          <span>{ask.title || `${label} wants to use ${ask.tool}`}</span>
        </div>
        {ask.summary && ask.summary !== ask.tool && (
          <code className="chat-ask-cmd">{ask.summary}</code>
        )}
        {ask.rule && (
          <div className="chat-ask-rule">
            Asked by your rule{" "}
            <button onClick={() => useStore.getState().openView("policies")}>{ask.rule}</button>
          </div>
        )}
        <div className="chat-ask-foot">
          <button
            className="chat-ask-btn"
            onClick={() => answerChat(entryId, ask.id, { kind: "allow" })}
          >
            Allow once
          </button>
          {ask.always && (
            <button
              className="chat-ask-btn quiet"
              title={`Don't ask again for this in this session (your Claude settings stay as they are)`}
              onClick={() => answerChat(entryId, ask.id, { kind: "allow", always: true })}
            >
              Always (this session)
            </button>
          )}
          <button
            className="chat-ask-btn deny"
            onClick={() => answerChat(entryId, ask.id, { kind: "deny" })}
          >
            Deny
          </button>
        </div>
      </div>
    )
  return <QuestionCard entryId={entryId} ask={ask} label={label} />
}

function QuestionCard({
  entryId,
  ask,
  label,
}: {
  entryId: string
  ask: Extract<ChatAsk, { kind: "question" }>
  label: string
}) {
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  // One question, one pick: a click answers. Otherwise the picks, then Answer.
  const quick = ask.questions.length === 1 && !ask.questions[0]!.multi
  const submit = (p: Record<string, string[]>) =>
    answerChat(entryId, ask.id, {
      kind: "answers",
      answers: Object.fromEntries(Object.entries(p).map(([q, ls]) => [q, ls.join(", ")])),
    })
  const complete = ask.questions.every((q) => picked[q.question]?.length)
  return (
    <div className="chat-ask question" role="group" aria-label={`${label} asks a question`}>
      {ask.questions.map((q) => (
        <div key={q.question} className="chat-q">
          <div className="chat-ask-head">
            <ChatCircle size={16} />
            <span>
              {q.header ? <span className="chat-q-head">{q.header}: </span> : null}
              {q.question}
            </span>
          </div>
          <div className="chat-q-options">
            {q.options.map((o) => {
              const on = picked[q.question]?.includes(o.label)
              return (
                <button
                  key={o.label}
                  className={`chat-q-option${on ? " on" : ""}`}
                  aria-pressed={on}
                  title={o.description}
                  onClick={() => {
                    if (quick) return submit({ [q.question]: [o.label] })
                    setPicked((p) => {
                      const cur = p[q.question] ?? []
                      const next = q.multi
                        ? on
                          ? cur.filter((l) => l !== o.label)
                          : [...cur, o.label]
                        : [o.label]
                      return { ...p, [q.question]: next }
                    })
                  }}
                >
                  <span className="chat-q-label">{o.label}</span>
                  {o.description && <span className="chat-q-desc">{o.description}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div className="chat-ask-foot">
        {!quick && (
          <button className="chat-ask-btn" disabled={!complete} onClick={() => submit(picked)}>
            Answer
          </button>
        )}
        <button
          className="chat-ask-btn deny"
          onClick={() => answerChat(entryId, ask.id, { kind: "deny" })}
        >
          Skip
        </button>
      </div>
    </div>
  )
}
