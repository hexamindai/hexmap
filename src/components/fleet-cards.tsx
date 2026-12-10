// The Fleet view's cards and side panel (docs/architecture/features/FLEET_GRAPH.md, "Cards", "Side panel"): what
// each node and the selection show. Placement and motion stay in fleet-view.tsx.
import { HexRings } from "./hex-rings"

/** The kinds of the agents at work in a repo, one per session (for the tile's avatars). */
function repoAgentKinds(r: FleetRepo): AgentKind[] {
  return [
    ...r.prs.flatMap((p) => p.agents),
    ...r.branches.flatMap((b) => b.agents),
    ...r.agents,
  ].map((a) => a.kind)
}
import { ArrowSquareOut, Folder, FolderGit, GitBranch, GitPullRequest } from "./icons"
import { useMemo, useState, type CSSProperties } from "react"
import { rulesInPane, usePolicy, type PaneDecision } from "../lib/policy-store"
import { isChatEntry } from "../lib/entries"
import type { Decision } from "../lib/policy/types"
import "./policies-page.css"
import { useStore, activeTheme } from "../store"
import { sessionColor } from "../lib/session-color"
import { type FleetNode } from "../lib/fleet-layout"
import {
  DETACHED,
  agentsIn,
  type FleetAgent,
  type FleetBranch,
  type FleetPr,
  type FleetRepo,
} from "../lib/fleet-model"
import { cardLook } from "../lib/pr-graph"
import { mcpList, skillList, type ToolList } from "../lib/fleet-toolbox"
import { contextWindow, folderName, shortModel, shownDir } from "../lib/fleet-facts"
import { formatTokens } from "../lib/tokens"
import { AGENT_STATUS_UI } from "../lib/agent-status-ui"
import { agentColor, agentInfo } from "../lib/agent-kinds"
import type { AgentKind } from "../lib/agent-graph"
import { agentIcon } from "./agent-icon"
import { ipc } from "../lib/ipc"
import { openLink } from "../lib/open-link"
import { TerminalManager } from "../terminal/terminal-manager"

export type Selection = { kind: "repo"; key: string } | { kind: "agent"; id: string } | null

/** What a node stands for: its repo and, by kind, its PR, branch, agent or sub-agent. */
export interface NodeInfo {
  repo: FleetRepo
  pr?: FleetPr
  agent?: FleetAgent
  branch?: string
  branchNode?: FleetBranch
  sub?: FleetAgent["subs"][number]
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`

/** What a PR card says under its title, and its tone. */
function prStatus(p: FleetPr): { word: string; cls: string } {
  if (!p.row) return { word: p.state === "draft" ? "draft" : "open", cls: "" }
  const look = cardLook(p.row)
  const word =
    p.row.merge === "conflicts"
      ? "conflicts"
      : p.row.ci === "failure"
        ? "CI failing"
        : p.row.review === "changes"
          ? "changes requested"
          : p.row.ci === "pending"
            ? "CI running"
            : look.approved
              ? "✓ approved"
              : look.draft
                ? "draft"
                : "ready"
  return { word, cls: look.tone ?? (look.approved ? "ok" : "") }
}

const agentName = (a: FleetAgent) => a.name || agentInfo(a.kind).label
const agentDoing = (a: FleetAgent) =>
  a.status === "waiting"
    ? "needs you"
    : a.status === "working"
      ? a.currentTool
        ? `running ${a.currentTool}`
        : "working"
      : AGENT_STATUS_UI[a.status].word

/** The class a status's word takes (no dot: the agent's icon says which agent it is). */
const statusTone = (status: FleetAgent["status"]) =>
  status === "working" ? "ok" : status === "waiting" ? "warn" : status === "done" ? "done" : "dim"

const goToPane = (paneId: string) => {
  useStore.getState().focusSession(paneId)
  requestAnimationFrame(() => TerminalManager.focus(paneId))
}

export function RepoCounts({ repo }: { repo: FleetRepo }) {
  const { working, waiting } = repo.counts
  return (
    <span className="fleet-counts">
      {working > 0 && <span className="ok">● {working} working</span>}
      {waiting > 0 && <span className="warn">● {waiting} need you</span>}
      {!working && !waiting && <span>{plural(repo.counts.agents, "agent")}</span>}
    </span>
  )
}

/** An agent's icon in its own colour (Claude terracotta, Codex blue, OpenCode the text's). */
function AgentMark({ kind, size }: { kind: AgentKind; size: number }) {
  const scheme = useStore((s) => activeTheme(s).scheme)
  const Icon = agentIcon(kind)
  return <Icon size={size} color={agentColor(kind, scheme)} />
}

export function FleetCard(props: {
  node: FleetNode
  info: NodeInfo | undefined
  open: boolean
  selected: boolean
  marked?: boolean // picked from the inventory (it used what was picked)
  onRoot: (key: string) => void
  onAgent: (id: string) => void
}) {
  const { node: n, info, open, selected } = props
  const scheme = useStore((s) => activeTheme(s).scheme)
  if (!info) return null
  const style = { left: n.x - n.w / 2, top: n.y - n.h / 2, width: n.w, height: n.h }
  if (n.kind === "root") {
    const r = info.repo
    const status = r.counts.waiting ? "waiting" : r.counts.working ? "working" : "idle"
    const [owner, name] = r.label.includes("/") ? r.label.split("/", 2) : ["", r.label]
    const kinds = repoAgentKinds(r)
    return (
      <button
        className={`fleet-root${open ? " open" : ""}${selected ? " sel" : ""} ${status}`}
        style={style}
        data-node={n.id}
        aria-label={`${open ? "Close" : "Open"} ${r.label}`}
        aria-expanded={open}
        onClick={() => props.onRoot(r.key)}
      >
        <HexRings status={status} w={n.w} h={n.h} />
        <span className="fleet-root-body">
          <FolderGit size={open ? 20 : 18} className="fleet-root-icon" />
          <span className="fleet-root-name">{name}</span>
          {open ? (
            r.defaultBranch && <span className="fleet-root-branch">{r.defaultBranch}</span>
          ) : (
            <>
              <span className="fleet-root-meta">
                {owner ? `${owner} · ` : ""}
                {r.counts.prs ? plural(r.counts.prs, "pull request") : "no pull request"}
              </span>
              {kinds.length > 0 && (
                <span className="fleet-root-agents">
                  {kinds.slice(0, 4).map((k, i) => (
                    <span key={i} className={`fleet-root-avatar ${k}`}>
                      <AgentMark kind={k} size={13} />
                    </span>
                  ))}
                </span>
              )}
              {r.counts.waiting > 0 && (
                <span className="fleet-root-st warn">
                  {r.counts.waiting} {r.counts.waiting === 1 ? "needs" : "need"} you
                </span>
              )}
              {r.counts.working > 0 && (
                <span className="fleet-root-st ok">{r.counts.working} working</span>
              )}
              {!r.counts.waiting && !r.counts.working && (
                <span className="fleet-root-st">Idle</span>
              )}
            </>
          )}
        </span>
      </button>
    )
  }
  if (n.kind === "pr" && info.pr) {
    const p = info.pr
    const st = prStatus(p)
    return (
      <div
        className={`fleet-card fleet-pr${st.cls === "ok" ? "" : ` ${st.cls}`}${p.state === "draft" ? " draft" : ""}`}
        style={style}
        data-node={n.id}
      >
        <span className="one">
          <span className={`fleet-pr-icon${p.state === "draft" ? " draft" : ""}`}>
            <GitPullRequest size={13} weight="bold" />
          </span>{" "}
          <span className="faint">#{p.number}</span> <b>{p.row?.title ?? ""}</b>
        </span>
        <span className={`one fleet-st ${st.cls}`}>
          {/* (first: a long status word is what the ellipsis cuts) */}
          {p.on && <span className="faint">on #{p.on.number} · </span>}
          {st.word}
        </span>
        <CheckoutLine dirs={p.dirs} agents={[...p.agents, ...p.linked]} />
        <button
          className="fleet-link"
          title={`Open #${p.number}`}
          aria-label={`Open #${p.number}`}
          // (as a PR link clicked in a pane: the dialog, looked up with that pane's gh)
          onClick={() => openLink(p.url, (p.agents[0] ?? p.linked[0])?.paneId)}
        >
          <ArrowSquareOut size={11} />
        </button>
      </div>
    )
  }
  if (n.kind === "branch") {
    const dir =
      info.branchNode &&
      shownDir(info.branchNode.dirs, [...info.branchNode.agents, ...info.branchNode.linked])
    return (
      <div className="fleet-card fleet-branch" style={style} data-node={n.id}>
        <GitBranch size={12} />
        <span className="one">
          {info.branch === DETACHED ? "detached HEAD" : info.branch}{" "}
          <span className="faint">
            · no PR{dir ? ` · ${folderName(dir.dir)}${dir.more ? ` +${dir.more}` : ""}` : ""}
          </span>
        </span>
      </div>
    )
  }
  if (n.kind === "sub" && info.sub) {
    const st = AGENT_STATUS_UI[info.sub.status]
    return (
      <div className="fleet-card fleet-sub" style={style} data-node={n.id}>
        <span className="fleet-kind">
          <AgentMark kind={info.agent?.kind ?? "claude"} size={12} />
        </span>
        <span className="one">
          {info.sub.type} <span className={statusTone(info.sub.status)}>· {st.word}</span>
        </span>
      </div>
    )
  }
  if (n.kind === "agent" && info.agent) {
    const a = info.agent
    const st = AGENT_STATUS_UI[a.status]
    // (its colour in the agents panel: /color, or its renamed name's)
    const hue = sessionColor({ name: a.name, color: a.color, auto: a.nameAuto }, scheme)
    return (
      <button
        className={`fleet-card fleet-agent ${a.status}${selected ? " sel" : ""}${props.marked ? " marked" : ""}${hue ? " tinted" : ""}`}
        style={hue ? ({ ...style, "--row-hue": hue } as CSSProperties) : style}
        data-node={n.id}
        aria-label={`${agentInfo(a.kind).label} agent ${agentName(a)}, ${st.word}`}
        onClick={() => props.onAgent(a.id)}
        onDoubleClick={() => goToPane(a.paneId)}
      >
        <span className="fleet-avatar">
          <AgentMark kind={a.kind} size={16} />
        </span>
        <span className="fleet-agent-body">
          <span className="one">
            <b>{agentName(a)}</b>
            {a.subs.length > 0 && <span className="faint"> · {plural(a.subs.length, "sub")}</span>}
          </span>
          <span className="one faint" title={agentFactsText(a)}>
            {agentInfo(a.kind).label}
            {(a.dir ?? a.cwd) && ` · ${folderName(a.dir ?? a.cwd)}`}
          </span>
          <span className={`fleet-pill ${a.status}`}>
            <span className="fleet-pill-dot" />
            <span className="one">
              {STATUS_WORD[a.status]}
              {a.status === "working" && agentDoing(a) !== st.word ? ` · ${agentDoing(a)}` : ""}
            </span>
          </span>
        </span>
      </button>
    )
  }
  return null
}

/** A PR card's third line: the checkout it's in (its folder's name), `+N` for the others. */
function CheckoutLine({ dirs, agents }: { dirs: string[]; agents: FleetAgent[] }) {
  const d = shownDir(dirs, agents)
  if (!d) return null
  return (
    <span className="one faint fleet-facts-line" title={dirs.join("\n")}>
      <Folder size={11} /> {folderName(d.dir)}
      {d.more ? ` +${d.more}` : ""}
    </span>
  )
}

/** The words a status shows on a card (hexmap's: plain, for everyone). */
const STATUS_WORD: Record<FleetAgent["status"], string> = {
  working: "Working",
  waiting: "Needs you",
  idle: "Idle",
  done: "Done",
}

/** An agent's folder, context and model, for a tooltip (hexmap keeps them off the card). */
function agentFactsText(a: FleetAgent): string {
  return [
    folderName(a.dir ?? a.cwd),
    a.tokens?.context ? `${formatTokens(a.tokens.context)} context` : undefined,
    shortModel(a.kind, a.tokens?.model),
  ]
    .filter(Boolean)
    .join(" · ")
}

export function FleetPanel(props: {
  repos: FleetRepo[]
  open: FleetRepo | null
  sel: Selection
  agentOf: (id: string) => NodeInfo | undefined
  onRepo: (key: string) => void
  onAgent: (id: string) => void
  onAll: () => void
}) {
  const { repos, sel } = props
  const agent = sel?.kind === "agent" ? props.agentOf(sel.id) : undefined
  const repo =
    sel?.kind === "repo"
      ? repos.find((r) => r.key === sel.key)
      : (agent?.repo ?? props.open ?? undefined)

  if (agent?.agent) {
    const a = agent.agent
    const pr = agent.repo.prs.find((p) => p.agents.some((x) => x.id === a.id))
    // (the other PRs and branches it touches in this repo)
    const also = [
      ...agent.repo.prs
        .filter((p) => p.linked.some((x) => x.id === a.id))
        .map((p) => `#${p.number}`),
      ...agent.repo.branches
        .filter((b) => b.linked.some((x) => x.id === a.id))
        .map((b) => (b.name === DETACHED ? "detached HEAD" : b.name)),
    ]
    return (
      <AgentPanel
        a={a}
        repoLabel={agent.repo.label}
        pr={pr}
        also={also}
        onBack={() => props.onRepo(agent.repo.key)}
      />
    )
  }

  if (repo) {
    const agents = agentsIn(repo)
    return (
      <aside className="fleet-panel" aria-label="Repo">
        <button className="fleet-back" onClick={props.onAll}>
          ← all repos
        </button>
        <h2 className="one">{repo.label}</h2>
        <div className="faint">
          {repo.defaultBranch ? `⑂ ${repo.defaultBranch} · ` : ""}
          {plural(repo.counts.prs, "PR")} · {plural(repo.counts.agents, "agent")}
        </div>
        {repo.repo && (
          <button
            className="btn"
            onClick={() => ipc.openExternal(`https://github.com/${repo.repo}`)}
          >
            Open on GitHub ↗
          </button>
        )}
        <h3>Pull requests</h3>
        {repo.prs.length ? (
          repo.prs.map((p) => {
            const st = prStatus(p)
            return (
              <div key={p.url} className="fleet-panel-row">
                <span className="faint">#{p.number}</span>{" "}
                <span className="one">{p.row?.title ?? ""}</span>{" "}
                <span className={`fleet-st ${st.cls}`}>{st.word}</span>
              </div>
            )
          })
        ) : (
          <div className="faint">none open</div>
        )}
        <h3>Agent sessions</h3>
        {agents.map((a) => {
          return (
            <button
              key={a.id}
              className="fleet-panel-row fleet-pick"
              onClick={() => props.onAgent(a.id)}
            >
              <AgentMark kind={a.kind} size={13} /> <span className="one">{agentName(a)}</span>{" "}
              <span className="faint">· {agentDoing(a)}</span>
            </button>
          )
        })}
      </aside>
    )
  }

  return null // (nothing open: the Map shows who needs you instead)
}

const UNUSED_SHOWN = 4 // (a long list of unused ones folds into "+N loaded, unused")

/** A session's MCP servers or skills: used ones (with their count), failed, then unused. */
function ToolSection(props: {
  title: string
  list: ToolList | null | undefined
  unit: string
  unsupported?: boolean
}) {
  const { list } = props
  const used = list?.used.filter((r) => r.uses > 0).length ?? 0
  return (
    <>
      <h3 className="fleet-tools-head">
        {props.title}
        {list && list.total !== undefined && (
          <span className="faint">
            used {used} / {list.total}
          </span>
        )}
      </h3>
      {props.unsupported ? (
        <div className="faint">not supported yet</div>
      ) : !list ? (
        <div className="faint">after its first turn</div>
      ) : !list.used.length && !list.unused.length ? (
        <div className="faint">{list.total === undefined ? "none seen" : "none"}</div>
      ) : (
        <div className="fleet-chips">
          {list.used.map((r) => (
            <span
              key={r.name}
              className={`fleet-chip${r.down || (r.failed && !r.uses) ? " bad" : ""}`}
              title={r.failed ? `${r.failed} failed` : undefined}
            >
              {r.name}
              <span className="faint">
                {" · "}
                {r.down
                  ? "failed to start"
                  : r.uses
                    ? `${r.uses} ${props.unit}${r.uses === 1 ? "" : "s"}`
                    : "failed"}
              </span>
            </span>
          ))}
          {list.unused
            .slice(0, list.unused.length > UNUSED_SHOWN + 1 ? UNUSED_SHOWN : undefined)
            .map((n) => (
              <span key={n} className="fleet-chip unused">
                {n} <span className="faint">· unused</span>
              </span>
            ))}
          {list.unused.length > UNUSED_SHOWN + 1 && (
            <span
              className="fleet-chip unused more"
              title={list.unused.slice(UNUSED_SHOWN).join(", ")}
            >
              +{list.unused.length - UNUSED_SHOWN} loaded, unused
            </span>
          )}
        </div>
      )}
    </>
  )
}

const DID: Record<Decision, string> = { allow: "allowed", ask: "asked", block: "blocked" }
const NONE: PaneDecision[] = []

/** What the policy gate's rules did in this session (docs/plan/done/PR4_POLICY_GATE.md). */
function RulesSection(o: { paneId: string; sessionId: string; kind: AgentKind }) {
  const { paneId, sessionId, kind } = o
  const ds = usePolicy((s) => s.decisions[paneId] ?? NONE)
  const rows = useMemo(() => rulesInPane(ds, sessionId), [ds, sessionId])
  return (
    <>
      <h3 className="fleet-rules-head">
        Rules on this agent
        <button onClick={() => useStore.getState().openView("policies")}>Edit rules</button>
      </h3>
      {!agentInfo(kind).policyGate ? (
        <div className="faint">Not checked for {agentInfo(kind).label} yet.</div>
      ) : rows.length ? (
        rows.map((r) => (
          <div key={r.rule} className="fleet-rule">
            <span className={`pol-pill ${r.decision}`}>
              {r.decision === "block" ? "Block" : r.decision === "ask" ? "Ask" : "Allow"}
            </span>
            <span className="one">{r.rule}</span>
            <span className={`fleet-rule-n ${r.decision}`}>
              {r.count} {DID[r.decision]}
            </span>
          </div>
        ))
      ) : (
        <div className="faint">No rule has decided anything in this session yet.</div>
      )}
    </>
  )
}

/** A part of the context's bar: its colour, by the agent's stable id for it (used parts by
 *  kind of part; unknown ones a shade of the brand). */
const PART_TONE: Record<string, string> = {
  messages: "var(--brand)",
  system_tools: "color-mix(in srgb, var(--brand) 65%, var(--panel))",
  system_prompt: "color-mix(in srgb, var(--text) 45%, var(--panel))",
  memory_files: "color-mix(in srgb, var(--brand) 40%, var(--panel))",
  mcp_tools: "color-mix(in srgb, var(--text) 30%, var(--panel))",
  mcp_instructions: "color-mix(in srgb, var(--text) 22%, var(--panel))",
  skills: "color-mix(in srgb, var(--brand) 25%, var(--panel))",
  custom_agents: "color-mix(in srgb, var(--brand) 50%, var(--text))",
}
const partTone = (id: string | undefined, i: number) =>
  (id && PART_TONE[id]) ??
  `color-mix(in srgb, var(--brand) ${Math.max(20, 70 - i * 12)}%, var(--panel))`

/** The context: used of the window (warn past 75%, full past 90%, never on a guessed window),
 *  by part when the agent said (a chat's `/context`), with its free and reserved space. */
const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

function ContextBar({ a, big }: { a: FleetAgent; big?: boolean }) {
  const window = contextWindow(a.kind, a.tokens)
  const used = a.context?.total ?? a.tokens?.context
  if (!used) return null
  const max = a.context?.max ?? window?.size
  const guess = !a.context && !!window?.guess
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : null
  const tone = pct === null || guess ? "" : pct > 90 ? " bad" : pct > 75 ? " warn" : ""
  const parts = (a.context?.parts ?? []).filter((p) => p.kind === "used")
  const free = a.context?.parts.find((p) => p.kind === "free")?.tokens
  const reserved = (a.context?.parts ?? [])
    .filter((p) => p.kind === "buffer")
    .reduce((n, p) => n + p.tokens, 0)
  return (
    <div className="ap-context">
      <div className="ap-context-head">
        <span className="ap-label">Context</span>
        <span className={tone.trim()}>
          {formatTokens(used)}
          {max ? ` of ${guess ? "~" : ""}${formatTokens(max)} · ${pct}%` : ""}
        </span>
      </div>
      {max && (
        <div
          className={`ap-bar${big ? " big" : ""}${tone}`}
          role="meter"
          aria-label="context used"
          aria-valuenow={pct ?? 0}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          {parts.length && !tone ? (
            parts.map((p, i) => (
              <span
                key={p.id ?? p.name}
                title={`${p.name}: ${formatTokens(p.tokens)}`}
                style={{ width: `${(p.tokens / max) * 100}%`, background: partTone(p.id, i) }}
              />
            ))
          ) : (
            <span className="fill" style={{ width: `${pct}%` }} />
          )}
        </div>
      )}
      {big && parts.length > 0 && max && (
        <div className="ap-legend">
          {parts.map((p, i) => (
            <div key={p.id ?? p.name}>
              <i style={{ background: partTone(p.id, i) }} />
              <span>{p.name}</span>
              <span className="ap-num">{formatTokens(p.tokens)}</span>
            </div>
          ))}
          {reserved > 0 && (
            <div className="faint" title="Kept free for the agent to compact its context">
              <i className="reserved" />
              <span>Reserved</span>
              <span className="ap-num">{formatTokens(reserved)}</span>
            </div>
          )}
          <div className="faint">
            <i className="free" />
            <span>Free</span>
            <span className="ap-num">{formatTokens(free ?? Math.max(0, max - used))}</span>
          </div>
        </div>
      )}
      {big && (a.context?.compactAt || a.context?.biggest) && (
        <div className="faint ap-note">
          {a.context.compactAt ? `Compacts at ~${formatTokens(a.context.compactAt)}.` : ""}
          {a.context.compactAt && a.context.biggest ? " " : ""}
          {a.context.biggest && (
            <>
              Biggest file read: <code>{base(a.context.biggest.path)}</code> (
              {formatTokens(a.context.biggest.tokens)}).
            </>
          )}
        </div>
      )}
      {big && !parts.length && (
        <div className="faint ap-note">
          {a.kind === "claude"
            ? "The breakdown by part comes with Chat sessions."
            : "No breakdown for this agent."}
        </div>
      )}
    </div>
  )
}

/** The agent panel (the canvas's "Project map + agent panel"): Overview (status, context, the
 *  rules on it) and Session (where it works, its context by part, sub-agents, MCP, skills). */
function AgentPanel(o: {
  a: FleetAgent
  repoLabel: string
  pr: FleetPr | undefined
  also: string[]
  onBack: () => void
}) {
  const { a, pr } = o
  const [tab, setTab] = useState<"overview" | "session">("overview")
  const chat = isChatEntry(a.paneId)
  const tone = a.status === "waiting" ? "needs" : a.status === "working" ? "working" : "idle"
  return (
    <aside className="fleet-panel ap" aria-label="Agent">
      <button className="fleet-back" onClick={o.onBack}>
        ← {o.repoLabel}
        {pr ? ` › #${pr.number}` : ""}
      </button>
      <div className="ap-head">
        <span className="ap-avatar">
          <AgentMark kind={a.kind} size={20} />
        </span>
        <div className="ap-title">
          <h2 className="one">{agentName(a)}</h2>
          <div className="ap-sub">
            {agentInfo(a.kind).label} · {chat ? "Chat session" : "Terminal session"}
          </div>
        </div>
      </div>
      <nav className="ap-tabs" aria-label="Agent panel">
        <button aria-pressed={tab === "overview"} onClick={() => setTab("overview")}>
          Overview
        </button>
        <button aria-pressed={tab === "session"} onClick={() => setTab("session")}>
          Session
        </button>
      </nav>
      {tab === "overview" ? (
        <>
          <div className="ap-chips">
            <span className={`ap-status ${tone}`}>
              <i />
              {AGENT_STATUS_UI[a.status].word}
              {a.status !== "idle" && a.currentTool ? ` · ${a.currentTool}` : ""}
            </span>
            {a.branch && <span className="ap-chip mono">{a.branch}</span>}
            {pr && <span className="ap-chip">PR #{pr.number}</span>}
          </div>
          <ContextBar a={a} />
          <button className="btn primary ap-go" onClick={() => goToPane(a.paneId)}>
            Go to {chat ? "the chat" : "the terminal"}
          </button>
          <RulesSection paneId={a.paneId} sessionId={a.sessionId} kind={a.kind} />
        </>
      ) : (
        <>
          <dl className="ap-facts">
            <dt>PR</dt>
            <dd className="one">{pr ? `#${pr.number} ${pr.row?.title ?? ""}` : "none"}</dd>
            {o.also.length > 0 && (
              <>
                <dt>Also</dt>
                <dd className="one">{o.also.join(" · ")}</dd>
              </>
            )}
            <dt>Branch</dt>
            <dd className="one mono">{a.branch ?? "—"}</dd>
            {a.dir && (
              <>
                <dt>Checkout</dt>
                <dd className="one mono" title={a.dir}>
                  {a.dir}
                </dd>
              </>
            )}
            {!!a.more?.length && (
              <>
                <dt>Also in</dt>
                <dd className="one mono" title={a.more.join("\n")}>
                  {a.more.map((d) => folderName(d)).join(" · ")}
                </dd>
              </>
            )}
            {a.cwd && (
              <>
                <dt>Folder</dt>
                <dd className="one mono">{a.cwd}</dd>
              </>
            )}
            {a.tokens?.model && (
              <>
                <dt>Model</dt>
                <dd className="one">{a.tokens.model}</dd>
              </>
            )}
            <dt>Runs as</dt>
            <dd className="one">{chat ? "Chat session (headless)" : "Terminal session (TUI)"}</dd>
          </dl>
          <ContextBar a={a} big />
          <h3>Sub-agents · {a.subs.length}</h3>
          {a.subs.length ? (
            a.subs.map((s) => (
              <div key={s.id} className="ap-sub-row">
                <span className="mono">{s.type}</span>
                <span
                  className={`ap-status small ${s.status === "working" ? "working" : s.status === "waiting" ? "needs" : "idle"}`}
                >
                  <i />
                  {AGENT_STATUS_UI[s.status].word}
                </span>
              </div>
            ))
          ) : (
            <div className="faint">none</div>
          )}
          <ToolSection title="MCP servers" list={a.toolbox && mcpList(a.toolbox)} unit="call" />
          <ToolSection
            title="Skills"
            list={a.toolbox && skillList(a.toolbox)}
            unit="use"
            unsupported={!!a.toolbox && a.toolbox.skills === null}
          />
        </>
      )}
    </aside>
  )
}
