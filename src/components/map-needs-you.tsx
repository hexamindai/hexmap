// The Map page's right column (docs/architecture/DESIGN.md, "Map"): the agents waiting on the
// user, one card each, with what they want and a way into their session. An approval hexmap can
// answer (docs/plan/active/PR6_APPROVALS_ACTIVITY.md) gets Allow / Deny right here.
import { useEffect, useRef, useState } from "react"
import { useStore, activeTheme } from "../store"
import { titleFor, useSessionView } from "../lib/session-view-store"
import { agentSessionTitle } from "../lib/projects"
import { agentColor, agentInfo } from "../lib/agent-kinds"
import { agoText, waitingTool } from "../lib/fleet-filter"
import type { FleetAgent, FleetRepo } from "../lib/fleet-model"
import type { AgentKind } from "../lib/agent-graph"
import { agentIcon } from "./agent-icon"
import { openSession } from "./refocus-terminal"
import { CheckCircle } from "./icons"
import { answerApproval, useApprovals } from "../lib/approvals-store"

/** An agent's icon on a round chip (the design's avatar). */
export function MapAvatar({ kind, size = 24 }: { kind: AgentKind; size?: number }) {
  const scheme = useStore((s) => activeTheme(s).scheme)
  const Icon = agentIcon(kind)
  return (
    <span className={`map-avatar ${kind}`} style={{ width: size, height: size }}>
      <Icon size={Math.round(size * 0.62)} color={agentColor(kind, scheme)} />
    </span>
  )
}

/** When each waiting agent was first seen waiting (here: the agent graph keeps no time). */
function useWaitingSince(ids: string[]): Map<string, number> {
  const since = useRef(new Map<string, number>())
  const now = Date.now()
  for (const id of ids) if (!since.current.has(id)) since.current.set(id, now)
  for (const id of since.current.keys()) if (!ids.includes(id)) since.current.delete(id)
  return since.current
}

/** Re-render every half minute while there's a time to keep fresh. */
function useTick(on: boolean): void {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!on) return
    const t = window.setInterval(() => setTick((n) => n + 1), 30_000)
    return () => window.clearInterval(t)
  }, [on])
}

export function NeedsYou({ waiting }: { waiting: { agent: FleetAgent; repo: FleetRepo }[] }) {
  const since = useWaitingSince(waiting.map((w) => w.agent.id))
  useTick(waiting.length > 0)
  return (
    <aside className="map-needs" aria-label="Needs you">
      <div className="map-needs-head">
        <h2>Needs you</h2>
        {waiting.length > 0 && <span className="map-needs-count">{waiting.length}</span>}
      </div>
      {waiting.length ? (
        waiting.map(({ agent, repo }) => (
          <NeedsCard
            key={agent.id}
            agent={agent}
            repo={repo}
            ago={agoText(Date.now() - (since.get(agent.id) ?? Date.now()))}
          />
        ))
      ) : (
        <div className="map-needs-empty">
          <CheckCircle size={20} />
          <b>Nothing needs you right now</b>
          <span>Agents that ask for your approval or an answer show up here.</span>
        </div>
      )}
    </aside>
  )
}

function NeedsCard({ agent: a, repo, ago }: { agent: FleetAgent; repo: FleetRepo; ago: string }) {
  const node = useStore((s) => s.agents.nodes[a.id])
  const firstMessage = useSessionView((s) => titleFor(s.titles, a.paneId, a.kind, node?.sessionId))
  const label = agentInfo(a.kind).label
  const title = agentSessionTitle({ name: a.name, firstMessage, branch: a.branch, label })
  const project = repo.label.split("/").pop() ?? repo.label
  // (an approval: the tool it's for; else a question, in the agent's own words)
  const tool = waitingTool(node?.waitingFor, a.kind !== "opencode")
  const asked = node?.notified?.message
  const wants = node?.waitingFor
    ? (node.notified?.type === "permission_prompt" && asked) || `Wants to use ${tool ?? "a tool"}`
    : asked || node?.lastMessage || "Waiting for your answer"
  // (its approval, when hexmap can answer it: Allow once / Deny on the card)
  // (a chat's only: a terminal's is answered where its dialog shows, in full, on Approvals)
  const approval = useApprovals().find(
    (x) => x.via === "chat" && x.paneId === a.paneId && x.can.includes("once"),
  )
  const [note, setNote] = useState<string | null>(null)
  const answer = (how: "once" | "deny") =>
    approval && void answerApproval(approval, how).then(setNote)
  return (
    <article className="map-need">
      <div className="map-need-who">
        <MapAvatar kind={a.kind} />
        <div className="map-need-names">
          <div className="map-need-title">{title}</div>
          <div className="map-need-meta">
            {label} · {project} · {ago}
          </div>
        </div>
      </div>
      <div className="map-need-wants">{wants}</div>
      {approval?.summary && <code className="map-need-cmd">{approval.summary}</code>}
      {approval && (
        <div className="map-need-actions">
          <button className="map-need-allow" onClick={() => answer("once")}>
            Allow
          </button>
          <button className="map-need-deny" onClick={() => answer("deny")}>
            Deny
          </button>
        </div>
      )}
      {note && <div className="map-need-note">{note}</div>}
      <button className="map-need-open" onClick={() => openSession(a.paneId)}>
        Open session
      </button>
    </article>
  )
}
