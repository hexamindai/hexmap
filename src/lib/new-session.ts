// The New session dialog's pure parts: which projects to offer, the branch a session gets, and
// the line typed into the new terminal to start the agent (docs/architecture/DESIGN.md, "New session").
import { AGENT_KINDS, launchCommand, type InstalledAgent } from "./agent-kinds"
import { posixQuote } from "./shell-quote"
import type { PaneGitInfo } from "./pane-git"

/** The projects to offer: every repo a local terminal is in (by name), the focused one first.
 *  `local(id)` says a terminal runs on this computer's own filesystem (not ssh, not WSL: their
 *  paths mean nothing to this computer's git and shells). */
export function knownProjects(
  paneGit: Record<string, Pick<PaneGitInfo, "root">>,
  focused?: string,
  local: (id: string) => boolean = () => true,
  worktrees: Record<string, string> = {}, // a worktree hexmap made → its project
): string[] {
  // A session's own worktree is its project's (known: mapped; from an earlier run: left out).
  const project = (root: string) => worktrees[root] ?? (isHexmapWorktree(root) ? null : root)
  const rootOf = (id: string) => {
    const r = paneGit[id]?.root
    return r && local(id) ? project(r) : null
  }
  const roots = [...new Set(Object.keys(paneGit).flatMap((id) => rootOf(id) ?? []))]
  const name = (p: string) => p.split(/[\\/]/).pop()!.toLowerCase()
  roots.sort((a, b) => name(a).localeCompare(name(b)))
  const first = focused && rootOf(focused)
  return first ? [first, ...roots.filter((r) => r !== first)] : roots
}

/** A folder in hexmap's worktrees dir (`…/worktrees/<repo>-<hash6>/<branch>`, electron/worktree). */
export const isHexmapWorktree = (p: string) =>
  /[\\/]hexmap[^\\/]*[\\/]worktrees[\\/][^\\/]+-[0-9a-f]{6}[\\/][^\\/]+[\\/]?$/.test(p)

/** A branch name from a session's first words: `hexmap/<slug>`, or `hexmap/session-<n>`. */
export function branchFromText(text: string, fallback: number): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .slice(0, 5)
    .join("-")
    .slice(0, 48)
    .replace(/-+$/, "")
  return `hexmap/${slug || `session-${fallback}`}`
}

/** Agents that take the first message as an argument (agent-kinds `promptArg`). */
export const takesPrompt = (a: InstalledAgent) => !!AGENT_KINDS[a.kind].promptArg

/** What to type in the new terminal: the agent, and its first message quoted (POSIX shells). */
export function launchLine(agent: InstalledAgent, message: string): string {
  const cmd = launchCommand(agent)
  const msg = message.trim()
  return msg && takesPrompt(agent) ? `${cmd} ${posixQuote(msg)}` : cmd
}

/** A typed folder as an absolute path: `~` and anything relative are under home (the shell
 *  would expand them; a spawn's cwd doesn't). */
export function absoluteFolder(p: string, home: string): string {
  const h = home.replace(/[\\/]+$/, "")
  if (p === "~") return h
  if (p.startsWith("~/") || p.startsWith("~\\")) return `${h}/${p.slice(2)}`
  if (/^([a-zA-Z]:)?[\\/]/.test(p)) return p
  return `${h}/${p}`
}
