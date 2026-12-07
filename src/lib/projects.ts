// Projects (docs/plan/active/PR2_PROJECTS_SHELL.md): hexmap's top level, in place of minmux's
// groups. A terminal belongs to the project of its folder: its git root (a worktree hexmap made
// maps back to its project), else the folder itself. Derived on each render, never saved: the
// workspace file stays minmux's. Pure.
import type { AgentKind, AgentNode } from "./agent-graph"
import { allEntryIds, allSessionIds } from "./pane-tree"
import { placeOf, type ChatEntry, type ObjectEntry } from "./folder-entries"
import { sessionOrigin, LOCAL } from "./origin"
import { pathKey } from "./new-session"
import type { Session, Tab } from "../types"

/** A row's state: an agent waiting on you, working, idle; a plain terminal has none. */
export type RowStatus = "needs" | "working" | "idle"

export interface ProjectSession {
  id: string // the terminal's session id (a folder tab's: its folder entry's id; a chat's: its entry id)
  folder?: string // a tab with no terminal: the folder (or file's folder) it shows
  chat?: true // a headless chat session (no terminal)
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

/** The project a headless chat session belongs to: the one it was started in, else its folder
 *  (a worktree hexmap made maps back to its project). */
export function chatProjectRoot(
  entry: Pick<ChatEntry, "cwd" | "project">,
  worktrees: Record<string, string>,
): string {
  if (entry.project) return entry.project
  for (const [w, p] of Object.entries(worktrees)) if (pathKey(w) === pathKey(entry.cwd)) return p
  return entry.cwd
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
  objects?: Record<string, ObjectEntry> // folder and file entries (a tab with no terminal)
}): Project[] {
  const out = new Map<string, Project>()
  const add = (root: string) => {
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
    return p
  }
  const folderTabs: { tab: Tab; id: string; path: string }[] = []
  for (const tab of o.tabs) {
    // Headless chat sessions: agent rows of their project, their status from their events.
    const chats = allEntryIds(tab.root).flatMap((e) => {
      const c = o.objects?.[e]
      return c?.kind === "chat" ? [{ id: e, c }] : []
    })
    for (const { id, c } of chats) {
      const p = add(chatProjectRoot(c, o.worktrees))
      if (!p.tabIds.includes(tab.id)) p.tabIds.push(tab.id)
      const lead = o.leads[id]
      const status = lead && lead.status !== "done" ? rowStatus(lead) : "idle"
      p.sessions.push({ id, tabId: tab.id, agent: c.agent, status, chat: true })
      p.counts[status]++
    }
    if (!allSessionIds(tab.root).length) {
      if (chats.length) continue // (its chats stand for it)
      // (a tab of folders only, as a restore may give: listed under the project it's in)
      const id = allEntryIds(tab.root).find(
        (e) => o.objects?.[e] && o.objects[e]!.kind !== "chat" && !o.objects[e]!.wsl,
      )
      if (id) folderTabs.push({ tab, id, path: placeOf(o.objects![id]!).path })
      continue
    }
    for (const id of allSessionIds(tab.root)) {
      const root = sessionProjectRoot(id, o.sessions, o.roots, o.worktrees, o.home)
      if (root === null) continue
      const p = add(root)
      if (!p.tabIds.includes(tab.id)) p.tabIds.push(tab.id)
      const lead = o.leads[id]
      const live = lead && lead.status !== "done"
      const status = live ? rowStatus(lead) : undefined
      p.sessions.push({ id, tabId: tab.id, agent: live ? lead.agent : undefined, status })
      if (status) p.counts[status]++
    }
  }
  for (const f of folderTabs) {
    const k = pathKey(f.path)
    const home = [...out.values()].find((p) => k === p.key || k.startsWith(`${p.key}/`))
    const p = home ?? add(f.path)
    if (!p.tabIds.includes(f.tab.id)) p.tabIds.push(f.tab.id)
    p.sessions.push({ id: f.id, tabId: f.tab.id, folder: f.path })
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
