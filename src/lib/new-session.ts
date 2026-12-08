// The New session dialog's pure parts: which projects to offer, the branch a session gets, and
// the line typed into the new terminal to start the agent (docs/architecture/DESIGN.md, "New session").
import { AGENT_KINDS, launchCommand, type InstalledAgent } from "./agent-kinds"
import { posixQuote } from "./shell-quote"
import type { PaneGitInfo } from "./pane-git"

// `local(id)`: the terminal runs on this computer's filesystem (not ssh or WSL: their paths
// mean nothing to its git and shells).
/** The projects to offer, by name, the focused terminal's first. */
export function knownProjects(
  paneGit: Record<string, Pick<PaneGitInfo, "root">>,
  focused?: string,
  local: (id: string) => boolean = () => true,
  worktrees: Record<string, string> = {}, // a worktree hexmap made → its project
  worktreesDir?: string, // where hexmap makes them (main's configDir): one there is never a project
): string[] {
  // A session's own worktree is its project's (known: mapped; from an earlier run: left out).
  const known = new Map(Object.entries(worktrees).map(([w, p]) => [pathKey(w), p]))
  const base = worktreesDir ? `${pathKey(worktreesDir)}/` : null
  const project = (root: string) =>
    known.get(pathKey(root)) ?? (base && pathKey(root).startsWith(base) ? null : root)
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

// (typed at a prompt: a tab would complete, a newline would submit)
/** The first message as one line of plain text. */
export const promptText = (message: string): string =>
  message
    .replace(/\t/g, "  ")
    .replace(/\s*[\r\n]+\s*/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .trim()

// (the message in a POSIX shell only: cmd, PowerShell and fish quote otherwise)
/** What to type in the new terminal to start the agent. */
export function launchLine(agent: InstalledAgent, message: string, posix = true): string {
  const cmd = launchCommand(agent)
  const msg = promptText(message)
  if (!msg || !posix || !takesPrompt(agent)) return cmd
  // (a message starting with "-" is still the prompt, not an option: `--` ends the options)
  return `${cmd} ${msg.startsWith("-") ? "-- " : ""}${posixQuote(msg)}`
}

/** What to type to resume agent session `sessionId` (null: not an id that's safe to type). */
export function resumeLine(agent: InstalledAgent, sessionId: string): string | null {
  if (!/^[\w-]{1,128}$/.test(sessionId)) return null
  return `${launchCommand(agent)} ${AGENT_KINDS[agent.kind].resumeWith} ${sessionId}`
}

/** A path as a key: forward slashes, no trailing one (git's and Node's spellings meet). */
export const pathKey = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "")

// (`~` and relative ones under home: the shell would expand them, a spawn's cwd doesn't)
/** A typed folder as an absolute path. */
export function absoluteFolder(p: string, home: string): string {
  const h = home.replace(/[\\/]+$/, "")
  if (p === "~") return h
  if (p.startsWith("~/") || p.startsWith("~\\")) return `${h}/${p.slice(2)}`
  if (/^([a-zA-Z]:)?[\\/]/.test(p)) return p
  return `${h}/${p}`
}
