// The Activity page (docs/plan/active/PR6_APPROVALS_ACTIVITY.md; the canvas's "Activity"): what was
// decided over the last 30 days, and by whom: a rule (allowed, asked, blocked) or you (allowed or
// denied an ask). Day by day, filtered by project, agent and outcome; exported as JSON. Commands
// and paths only, never contents (the log's own rule).
import { useEffect, useMemo, useState } from "react"
import { useStore, activeTheme } from "../store"
import { ipc } from "../lib/ipc"
import { agentColor, agentInfo, AGENT_KINDS } from "../lib/agent-kinds"
import type { AgentKind } from "../lib/agent-graph"
import type { DecisionRecord } from "../lib/policy/types"
import { actionWords } from "../lib/policy/describe"
import { agentIcon } from "./agent-icon"
import { OUTCOMES, outcomeOf, type Outcome } from "../lib/activity"
import "./policies-page.css"

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p
const dayOf = (t: number) => new Date(t).toDateString()
// (a path inside its project, shown from the project's folder)
const shortPath = (s: string, project: string | null) =>
  project && s.startsWith(`${project}/`) ? s.slice(project.length + 1) : s
const time = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** A logged agent's kind: one this build doesn't know (a newer build's log) reads as Claude's. */
const kindOf = (a: string | undefined): AgentKind =>
  a && a in AGENT_KINDS ? (a as AgentKind) : "claude"

function Mark({ kind }: { kind: AgentKind }) {
  const scheme = useStore((s) => activeTheme(s).scheme)
  const Icon = agentIcon(kind)
  return (
    <span className="apv-avatar" style={{ width: 22, height: 22 }}>
      <Icon size={13} color={agentColor(kind, scheme)} />
    </span>
  )
}

export function ActivityPage() {
  const [rows, setRows] = useState<DecisionRecord[] | null>(null)
  const [project, setProject] = useState("")
  const [agent, setAgent] = useState("")
  const [shown, setShown] = useState<Set<Outcome>>(() => new Set(OUTCOMES.map((x) => x.o)))

  useEffect(() => {
    let live = true
    const load = () => void ipc.policyActivity(30).then((r) => live && setRows(r))
    load()
    const t = setInterval(load, 10_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [])

  const projects = useMemo(
    () => [...new Set((rows ?? []).map((r) => r.project).filter((p): p is string => !!p))],
    [rows],
  )
  const agents = useMemo(
    () => [...new Set((rows ?? []).map((r) => r.agent).filter((a): a is string => !!a))],
    [rows],
  )
  const kept = useMemo(
    () =>
      (rows ?? []).filter(
        (r) =>
          (!project || r.project === project) &&
          (!agent || r.agent === agent) &&
          shown.has(outcomeOf(r)),
      ),
    [rows, project, agent, shown],
  )
  const days = useMemo(() => {
    const out: { day: string; rows: DecisionRecord[] }[] = []
    for (const r of kept) {
      const d = dayOf(r.at)
      if (out[out.length - 1]?.day !== d) out.push({ day: d, rows: [] })
      out[out.length - 1]!.rows.push(r)
    }
    return out
  }, [kept])
  const counts = useMemo(() => {
    const c: Record<Outcome, number> = {
      blocked: 0,
      asked: 0,
      allowed: 0,
      "you-allowed": 0,
      "you-denied": 0,
    }
    for (const r of rows ?? [])
      if ((!project || r.project === project) && (!agent || r.agent === agent)) c[outcomeOf(r)]++
    return c
  }, [rows, project, agent])

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(kept, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `hexmap-activity-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const today = dayOf(Date.now())
  return (
    <div className="pol-page act-page">
      <header className="pol-head">
        <div className="pol-title">
          <h1>Activity</h1>
          <p>What the rules and you decided over the last 30 days. Commands and paths only.</p>
        </div>
        <button className="act-export" onClick={exportJson} disabled={!kept.length}>
          Export
        </button>
      </header>
      <div className="act-filters">
        <select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p} value={p}>
              {base(p)}
            </option>
          ))}
        </select>
        <select aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value)}>
          <option value="">All agents</option>
          {agents.map((a) => (
            <option key={a} value={a}>
              {AGENT_KINDS[a as AgentKind]?.label ?? a}
            </option>
          ))}
        </select>
        <div className="act-chips" role="group" aria-label="Outcome">
          {OUTCOMES.map(({ o, label }) => (
            <button
              key={o}
              className={`act-chip ${o}`}
              aria-pressed={shown.has(o)}
              onClick={() =>
                setShown((s) => {
                  const n = new Set(s)
                  if (n.has(o)) n.delete(o)
                  else n.add(o)
                  return n
                })
              }
            >
              {label} <span>{counts[o]}</span>
            </button>
          ))}
        </div>
      </div>
      {rows === null ? null : !kept.length ? (
        <p className="pol-empty">
          {rows.length
            ? "Nothing with these filters."
            : "Nothing decided yet: the rules log here as agents work."}
        </p>
      ) : (
        days.map((d) => (
          <section key={d.day} className="pol-card act-day" aria-label={d.day}>
            <h2>{d.day === today ? "Today" : d.day}</h2>
            {d.rows.map((r, i) => {
              const o = outcomeOf(r)
              return (
                <div key={i} className="act-row">
                  <span className="act-time">{time(r.at)}</span>
                  <Mark kind={kindOf(r.agent)} />
                  <span className="act-what">
                    <span>
                      {r.agent && !(r.agent in AGENT_KINDS)
                        ? r.agent
                        : agentInfo(kindOf(r.agent)).label}{" "}
                      wanted to {actionWords(r.tool)}
                      {r.project ? <span className="faint"> · {base(r.project)}</span> : null}
                    </span>
                    {r.summary && <code title={r.summary}>{shortPath(r.summary, r.project)}</code>}
                  </span>
                  <span
                    className={`pol-pill ${o === "blocked" || o === "you-denied" ? "block" : o === "asked" ? "ask" : "allow"}`}
                  >
                    {OUTCOMES.find((x) => x.o === o)!.label.split(" ")[0]}
                  </span>
                  <span className="act-by">
                    {r.by === "you"
                      ? r.rule
                        ? `you, asked by ${r.rule}`
                        : "you"
                      : r.rule
                        ? cap(r.rule)
                        : "a rule"}
                  </span>
                </div>
              )
            })}
          </section>
        ))
      )}
    </div>
  )
}
