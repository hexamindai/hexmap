// The Map page's filter chips (docs/architecture/DESIGN.md, "Map"): which project tiles show, and
// how many each chip would show. A project's status is its most urgent agent's. Pure.
import { fleetAgentsOf, type FleetAgent, type FleetRepo } from "./fleet-model"

export type MapFilter = "all" | "waiting" | "working" | "idle"
export type RepoStatus = Exclude<MapFilter, "all">

/** A project's tile status: needs you over working over idle. */
export const repoStatus = (r: FleetRepo): RepoStatus =>
  r.counts.waiting ? "waiting" : r.counts.working ? "working" : "idle"

/** Whether a chip shows a project: one agent needing you / working is enough; idle = neither. */
export function repoMatches(r: FleetRepo, f: MapFilter): boolean {
  if (f === "all") return true
  if (f === "waiting") return r.counts.waiting > 0
  if (f === "working") return r.counts.working > 0
  return !r.counts.waiting && !r.counts.working
}

/** The projects a chip shows (the same array for "all", and when none is filtered out). */
export function filterRepos(repos: FleetRepo[], f: MapFilter): FleetRepo[] {
  if (f === "all") return repos
  const out = repos.filter((r) => repoMatches(r, f))
  return out.length === repos.length ? repos : out
}

/** How many projects each chip shows. */
export function filterCounts(repos: FleetRepo[]): Record<RepoStatus, number> {
  const c = { waiting: 0, working: 0, idle: 0 }
  for (const r of repos)
    for (const f of ["waiting", "working", "idle"] as const) if (repoMatches(r, f)) c[f]++
  return c
}

/** The agents waiting on the user, each once, with the project it's in (the first one). */
export function waitingAgents(repos: FleetRepo[]): { agent: FleetAgent; repo: FleetRepo }[] {
  const out: { agent: FleetAgent; repo: FleetRepo }[] = []
  const seen = new Set<string>()
  for (const r of repos)
    for (const a of fleetAgentsOf([r]))
      if (a.status === "waiting" && !seen.has(a.id)) {
        seen.add(a.id)
        out.push({ agent: a, repo: r })
      }
  return out
}

/** The tool an approval waits on, from its call key: `Bash:<hash>` (Claude), or the bare tool
 *  name an agent gives no key for (Codex); OpenCode's keys are call ids, never names. */
export function waitingTool(key: string | undefined, bareIsName = false): string | undefined {
  const named = key?.match(/^([A-Za-z_][\w.-]*):[0-9a-f]{8,}$/)?.[1]
  if (named) return named
  return bareIsName && key && /^[A-Za-z_][\w.-]*$/.test(key) ? key : undefined
}

/** "just now", "4 min ago", "2 h ago" for a moment `ms` before now. */
export function agoText(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000)
  if (min < 1) return "just now"
  if (min < 60) return `${min} min ago`
  return `${Math.floor(min / 60)} h ago`
}
