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
import { useMemo, type CSSProperties } from "react"
import { rulesInPane, usePolicy, type PaneDecision } from "../lib/policy-store"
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
    const window = contextWindow(a.kind, a.tokens)
    const ctx = a.tokens && window ? Math.round((a.tokens.context / window.size) * 100) : null
    return (
      <aside className="fleet-panel" aria-label="Agent">
        <button className="fleet-back" onClick={() => props.onRepo(agent.repo.key)}>
          ← {agent.repo.label}
          {pr ? ` › #${pr.number}` : ""}
        </button>
        <h2 className="one">{agentName(a)}</h2>
        <div className="fleet-panel-row">
          <span className="fleet-kind">
            <AgentMark kind={a.kind} size={13} />
          </span>
          {agentInfo(a.kind).label} · <span className={statusTone(a.status)}>{agentDoing(a)}</span>
        </div>
        <button className="btn primary" onClick={() => goToPane(a.paneId)}>
          Go to pane
        </button>
        <dl className="fleet-facts">
          <dt>PR</dt>
          <dd className="one">{pr ? `#${pr.number} ${pr.row?.title ?? ""}` : "none"}</dd>
          {also.length > 0 && (
            <>
              <dt>also</dt>
              <dd className="one">{also.join(" · ")}</dd>
            </>
          )}
          <dt>branch</dt>
          <dd className="one">{a.branch ?? "—"}</dd>
          {a.dir && (
            <>
              <dt>checkout</dt>
              <dd className="one" title={a.dir}>
                {a.dir}
              </dd>
            </>
          )}
          {!!a.more?.length && (
            <>
              <dt>also in</dt>
              <dd className="one" title={a.more.join("\n")}>
                {a.more.map((d) => folderName(d)).join(" · ")}
              </dd>
            </>
          )}
          {a.cwd && (
            <>
              <dt>cwd</dt>
              <dd className="one">{a.cwd}</dd>
            </>
          )}
          {a.tokens?.model && (
            <>
              <dt>model</dt>
              <dd className="one">{a.tokens.model}</dd>
            </>
          )}
        </dl>
        {!!a.tokens?.context && (
          <div className="fleet-context">
            <div className="fleet-context-head">
              <span className="faint">context</span>
              <span>
                {formatTokens(a.tokens.context)}
                {window ? ` / ${window.guess ? "~" : ""}${formatTokens(window.size)}` : ""}
              </span>
            </div>
            {ctx !== null && (
              <div
                className="fleet-meter"
                role="meter"
                aria-label="context used"
                aria-valuenow={Math.min(100, ctx)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span
                  style={{ width: `${Math.min(100, ctx)}%` }}
                  // (a guessed window may be too small: no alarm on a guess)
                  className={window?.guess ? "" : ctx > 90 ? "bad" : ctx > 75 ? "warn" : ""}
                />
              </div>
            )}
          </div>
        )}
        <RulesSection paneId={a.paneId} sessionId={a.sessionId} kind={a.kind} />
        <h3>Sub-agents · {a.subs.length}</h3>
        {a.subs.length ? (
          a.subs.map((s) => (
            <div key={s.id} className="fleet-panel-row">
              {s.type}{" "}
              <span className={statusTone(s.status)}>· {AGENT_STATUS_UI[s.status].word}</span>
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
      </aside>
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

/** What the policy gate's rules did in this session (docs/plan/active/PR4_POLICY_GATE.md). */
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
