// The Approvals page (docs/plan/active/PR6_APPROVALS_ACTIVITY.md; the canvas's "Approvals"): every
// agent waiting on you, whatever the agent and however it runs. The list on the left (waiting,
// then answered today); the selected request on the right, in words and in full, the rule that
// asked, and its answers. Keys: A allow once, S for the session, R always (a rule), D deny, ↑↓.
import { useEffect, useMemo, useState } from "react"
import { useStore, activeTheme } from "../store"
import { ipc } from "../lib/ipc"
import { AGENT_KINDS, agentColor, agentInfo } from "../lib/agent-kinds"
import type { AgentKind } from "../lib/agent-graph"
import type { Approval, ApprovalAnswer } from "../lib/approvals"
import { alwaysRuleFor, answerApproval, useApprovals } from "../lib/approvals-store"
import { actionWords } from "../lib/policy/describe"
import type { DecisionRecord } from "../lib/policy/types"
import type { Dialog } from "../lib/remote-protocol"
import { dialogSummary } from "../lib/tui-dialog"
import { dialogSignature } from "../lib/remote-protocol"
import { agentIcon } from "./agent-icon"
import { openSession } from "./refocus-terminal"
import { useProjects } from "./use-projects"
import { Check, ShieldWarning, XCircle } from "./icons"
import "./policies-page.css"

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p
const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function Avatar({ kind, size }: { kind: AgentKind; size: number }) {
  const scheme = useStore((s) => activeTheme(s).scheme)
  const Icon = agentIcon(kind)
  return (
    <span className="apv-avatar" style={{ width: size, height: size }}>
      <Icon size={Math.round(size * 0.6)} color={agentColor(kind, scheme)} />
    </span>
  )
}

/** Ticks every few seconds while shown (the waiting times). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function ApprovalsPage() {
  const list = useApprovals()
  const now = useNow()
  const { rootOf } = useProjects()
  const [picked, setPicked] = useState<string | null>(null)
  const [answered, setAnswered] = useState<DecisionRecord[]>([])
  const [tick, setTick] = useState(0)
  const sel = list.find((a) => a.id === picked) ?? list[0] ?? null

  // answered today: yours, from the log (again whenever the list changes)
  useEffect(() => {
    let live = true
    // (today is your local day: the log's files are by UTC day)
    const midnight = new Date().setHours(0, 0, 0, 0)
    void ipc.policyActivity(2).then((rs) => {
      if (live) setAnswered(rs.filter((r) => r.by === "you" && r.at >= midnight))
    })
    return () => {
      live = false
    }
  }, [list.length, tick])

  // ↑↓ between requests
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]"))
        return
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
      const i = sel ? list.indexOf(sel) : -1
      const next = list[e.key === "ArrowDown" ? i + 1 : i - 1]
      if (next) {
        e.preventDefault()
        setPicked(next.id)
      }
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }, [list, sel])

  return (
    <div className="pol-page apv-page">
      <header className="pol-head">
        <div className="pol-title">
          <h1>Approvals</h1>
          <p>
            {list.length} waiting · {answered.length} answered today
          </p>
        </div>
      </header>
      <div className="pol-body">
        <section className="apv-list" aria-label="Requests">
          <h2>Waiting</h2>
          {list.length ? (
            list.map((a) => (
              <button
                key={a.id}
                className={`apv-item${sel?.id === a.id ? " on" : ""}`}
                aria-pressed={sel?.id === a.id}
                onClick={() => setPicked(a.id)}
              >
                <Avatar kind={a.agent} size={28} />
                <span className="apv-item-text">
                  <b>{a.kind === "question" ? "Answer a question" : cap(actionWords(a.tool))}</b>
                  <small>
                    {agentInfo(a.agent).label}
                    {rootOf(a.paneId) ? ` · ${base(rootOf(a.paneId)!)}` : ""}
                    {a.via === "chat" ? " · chat" : " · terminal"}
                  </small>
                </span>
                <span className="apv-age">{ago(a.since || now, now)}</span>
              </button>
            ))
          ) : (
            <p className="pol-empty">Nothing waiting on you.</p>
          )}
          {answered.length > 0 && <h2>Answered today</h2>}
          {answered.slice(0, 20).map((r, i) => (
            <div key={i} className="apv-done">
              <Avatar
                kind={r.agent && r.agent in AGENT_KINDS ? (r.agent as AgentKind) : "claude"}
                size={24}
              />
              <span className="apv-item-text">
                <b>{cap(actionWords(r.tool))}</b>
                <small>
                  {r.project ? `${base(r.project)} · ` : ""}
                  {r.answer === "denied" ? "denied" : "allowed"} by you · {ago(r.at, now)} ago
                </small>
              </span>
              {r.answer === "denied" ? (
                <XCircle size={16} className="apv-bad" aria-label="denied" />
              ) : (
                <Check size={16} className="apv-ok" aria-label="allowed" />
              )}
            </div>
          ))}
        </section>
        {sel ? (
          <Selected
            key={sel.id}
            a={sel}
            now={now}
            project={rootOf(sel.paneId)}
            onAnswered={() => setTick((n) => n + 1)}
          />
        ) : (
          <section className="pol-card apv-sel apv-empty">
            <ShieldWarning size={22} />
            <p>
              When an agent waits on you, it shows here, whatever the agent and wherever it runs.
            </p>
          </section>
        )}
      </div>
    </div>
  )
}

function Selected({
  a,
  now,
  project,
  onAnswered,
}: {
  a: Approval
  now: number
  project: string | null
  onAnswered: () => void // (Answered today reads the log again)
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // a terminal's dialog, read off its screen (what it asks, in full) and again every 2 s: an
  // answer is typed only into the dialog shown here (its signature goes with it)
  useEffect(() => {
    if (a.via !== "terminal") return
    let live = true
    const read = () => void ipc.approvalsDialog(a.paneId).then((d) => live && setDialog(d))
    read()
    const t = setInterval(read, 2000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [a.via, a.paneId, a.waitId])
  // (keys only once this request has been on screen a moment: a held or doubled key never
  // answers the next one)
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), 700)
    return () => clearTimeout(t)
  }, [])
  const summary = a.summary ?? (dialog ? dialogSummary(dialog) : undefined)
  const rule = useMemo(() => alwaysRuleFor(a, project, dialog?.body), [a, project, dialog])
  const seen = dialog ? dialogSignature(dialog) : undefined
  const ready = a.via === "chat" || !!seen
  const label = agentInfo(a.agent).label
  const go = async (answer: ApprovalAnswer) => {
    if (busy || !ready || !a.can.includes(answer)) return
    setBusy(true)
    const err = await answerApproval(a, answer, { rule, seen })
    setBusy(false)
    setNote(err)
    onAnswered()
  }
  // A / S / R / D
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || !armed) return
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]"))
        return
      const k = e.key.toLowerCase()
      const answer =
        k === "a" ? "once" : k === "s" ? "session" : k === "r" ? "rule" : k === "d" ? "deny" : null
      if (!answer) return
      e.preventDefault()
      void go(answer)
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  })
  const title =
    a.kind === "question"
      ? `${label} asks you a question`
      : `${label} wants to ${actionWords(a.tool)}`
  return (
    <article className="pol-card apv-sel" aria-label="Selected request">
      <div className="apv-sel-head">
        <Avatar kind={a.agent} size={40} />
        <div className="apv-sel-title">
          <h2>{title}</h2>
          <p>
            {project ? (
              <>
                In <b>{base(project)}</b> ·{" "}
              </>
            ) : null}
            {a.via === "chat" ? "a chat session" : "a terminal session"}
          </p>
        </div>
        <span className="apv-waiting">
          <ShieldWarning size={13} /> Waiting {ago(a.since || now, now)}
        </span>
      </div>
      {a.title && a.title !== title && <p className="apv-said">{a.title}</p>}
      {summary && (
        <section>
          <h3>{a.tool === "Bash" ? "Command" : a.tool ? a.tool : "What"}</h3>
          <code className="apv-code">{summary}</code>
        </section>
      )}
      {dialog && dialog.body.length > 1 && (
        <section>
          <h3>On its screen</h3>
          <pre className="apv-screen">{dialog.body.join("\n")}</pre>
        </section>
      )}
      <section className="apv-why">
        {a.rule ? (
          <>
            Asked by your rule <b>{a.rule}</b>.
          </>
        ) : (
          <>The agent asked on its own (no hexmap rule matched).</>
        )}
      </section>
      {a.can.length ? (
        <>
          <div className="apv-actions">
            <button
              className="pol-primary"
              disabled={busy || !ready}
              onClick={() => void go("once")}
            >
              Allow once <kbd>A</kbd>
            </button>
            {a.can.includes("session") && (
              <button disabled={busy || !ready} onClick={() => void go("session")}>
                For this session <kbd>S</kbd>
              </button>
            )}
            <button
              disabled={busy || !ready || !rule}
              onClick={() => void go("rule")}
              title={
                rule
                  ? undefined
                  : "This request doesn't carry its action in full: allow it once instead"
              }
            >
              Always{rule ? ` in ${rule.projectName}` : ""} <kbd>R</kbd>
            </button>
            <button className="deny" disabled={busy || !ready} onClick={() => void go("deny")}>
              Deny <kbd>D</kbd>
            </button>
          </div>
          {rule && (
            <p className="apv-rule-note">
              Always writes a rule to your policy.yml: allow <b>{rule.tool}</b> when its{" "}
              {rule.field} is exactly <code>{rule.value}</code> in {rule.projectName}, even where a
              rule asks (never where one blocks).
            </p>
          )}
        </>
      ) : (
        <p className="apv-rule-note">
          {a.kind === "question"
            ? "Its options are answered where it asks."
            : `hexmap can't answer ${label}'s dialog yet: answer it in its terminal.`}
        </p>
      )}
      {note && (
        <div className="pol-note" role="alert">
          {note}
        </div>
      )}
      <button className="apv-open" onClick={() => openSession(a.paneId)}>
        Open the {a.via === "chat" ? "chat" : "terminal"}
      </button>
    </article>
  )
}
