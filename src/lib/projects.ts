// Projects (docs/plan/active/PR2_PROJECTS_SHELL.md): hexmap's top level, in place of minmux's
// groups. A terminal belongs to the project of its folder: its git root (a worktree hexmap made
// maps back to its project), else the folder itself. Derived on each render, never saved: the
// workspace file stays minmux's. Pure.
import type { AgentKind, AgentNode } from "./agent-graph"
import { allSessionIds } from "./pane-tree"
import { sessionOrigin, LOCAL } from "./origin"
import { pathKey } from "./new-session"
import type { Session, Tab } from "../types"

/** A row's state: an agent waiting on you, working, idle; a plain terminal has none. */
export type RowStatus = "needs" | "working" | "idle"

export interface ProjectSession {
  id: string // the terminal's session id
  tabId: string
  agent?: AgentKind // the agent leading it, if one runs there
  status?: RowStatus // agents only
}

export interface Project {
  key: string // pathKey of its root
  root: string
  name: string
  tabIds: string[]
  sessions: ProjectSession[]
  status: RowStatus // the most urgent of its agents (idle with none)
  counts: Record<RowStatus, number>
}

/** An agent's status as a row shows it. */
export const rowStatus = (n: AgentNode): RowStatus =>
  n.status === "waiting" ? "needs" : n.status === "working" ? "working" : "idle"

/** The folder a terminal's project lives in (null: not a local terminal). */
export function sessionProjectRoot(
  id: string,
  sessions: Record<string, Session>,
  roots: Record<string, string | undefined>, // a terminal's git root (paneGit)
  worktrees: Record<string, string>, // a worktree hexmap made → its project
  home: string,
): string | null {
  const s = sessions[id]
  if (!s || sessionOrigin(s) !== LOCAL) return null
  const root = roots[id]
  if (root) {
    for (const [w, p] of Object.entries(worktrees)) if (pathKey(w) === pathKey(root)) return p
    return root
  }
  return s.cwd || home
}

const name = (root: string) => root.split(/[\\/]/).filter(Boolean).pop() || root

/** The local terminals as projects, in the order their first terminal appears. */
export function projectsOf(o: {
  tabs: Tab[]
  sessions: Record<string, Session>
  roots: Record<string, string | undefined>
  worktrees: Record<string, string>
  home: string
  leads: Record<string, AgentNode> // each pane's lead agent (paneLeads)
}): Project[] {
  const out = new Map<string, Project>()
  for (const tab of o.tabs)
    for (const id of allSessionIds(tab.root)) {
      const root = sessionProjectRoot(id, o.sessions, o.roots, o.worktrees, o.home)
      if (root === null) continue
      const key = pathKey(root)
      let p = out.get(key)
      if (!p) {
        p = {
          key,
          root,
          name: name(root),
          tabIds: [],
          sessions: [],
          status: "idle",
          counts: { needs: 0, working: 0, idle: 0 },
        }
        out.set(key, p)
      }
      if (!p.tabIds.includes(tab.id)) p.tabIds.push(tab.id)
      const lead = o.leads[id]
      const live = lead && lead.status !== "done"
      const status = live ? rowStatus(lead) : undefined
      p.sessions.push({ id, tabId: tab.id, agent: live ? lead.agent : undefined, status })
      if (status) p.counts[status]++
    }
  for (const p of out.values())
    p.status = p.counts.needs ? "needs" : p.counts.working ? "working" : "idle"
  return [...out.values()]
}

/** An agent session's name: its own (/rename or the agent's), the first message it was started
 *  with, its branch (hexmap names a worktree's branch after that message), else the agent. */
export function agentSessionTitle(o: {
  name?: string
  firstMessage?: string
  branch?: string
  label: string
}): string {
  const branch = o.branch && !/^(main|master|develop|trunk)$/.test(o.branch) ? o.branch : ""
  return o.name || o.firstMessage || branch || o.label
}
