// The projects (lib/projects) as the sidebar and the tab strip see them: recomputed when the
// tabs, terminals, git roots or agents change, and a terminal's project by its id.
import { useEffect, useMemo } from "react"
import { useShallow } from "zustand/react/shallow"
import { useStore } from "../store"
import { paneLeads } from "../lib/agent-graph"
import { pathKey } from "../lib/new-session"
import { mapWorktrees, useNewSession } from "../lib/new-session-store"
import { bindTitles } from "../lib/session-view-store"
import { chatProjectRoot, projectsOf, sessionProjectRoot, type Project } from "../lib/projects"

export function useProjects(): {
  projects: Project[]
  rootOf: (id: string) => string | null // a terminal's (or a chat's) project folder (null: not local)
  keyOf: (id: string) => string | null
} {
  const tabs = useStore((s) => s.tabs)
  const sessions = useStore((s) => s.sessions)
  const home = useStore((s) => s.home)
  const agents = useStore((s) => s.agents)
  const objects = useStore((s) => s.objects)
  const worktrees = useNewSession((s) => s.worktrees)
  // each terminal's git root, flat (a new object per call would never compare equal)
  const rootsFlat = useStore(
    useShallow((s) => Object.entries(s.paneGit).flatMap(([id, g]) => [id, g.root ?? ""])),
  )
  const roots = useMemo(() => {
    const out: Record<string, string | undefined> = {}
    for (let i = 0; i < rootsFlat.length; i += 2) out[rootsFlat[i]!] = rootsFlat[i + 1] || undefined
    return out
  }, [rootsFlat])
  // (a terminal in one of hexmap's worktrees from an earlier run: shown under its project)
  useEffect(() => {
    void mapWorktrees(Object.values(roots).flatMap((r) => (r ? [r] : [])))
  }, [roots])
  // (a New session title follows the agent session it started, once that's known)
  useEffect(() => bindTitles(paneLeads(agents)), [agents])
  const projects = useMemo(
    () => projectsOf({ tabs, sessions, roots, worktrees, home, leads: paneLeads(agents), objects }),
    [tabs, sessions, roots, worktrees, home, agents, objects],
  )
  const rootOf = (id: string) => {
    const c = objects[id]
    if (c?.kind === "chat") return chatProjectRoot(c, worktrees)
    return sessionProjectRoot(id, sessions, roots, worktrees, home)
  }
  const keyOf = (id: string) => {
    const r = rootOf(id)
    return r === null ? null : pathKey(r)
  }
  return { projects, rootOf, keyOf }
}
