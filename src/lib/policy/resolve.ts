// Which rules apply to a tool call, from the compiled policy (docs/plan/done/PR4_POLICY_GATE.md).
// Pure and dependency-free: the terminal hook bundles this file.
import { evaluate, normalize, type Place } from "./evaluate"
import { PRESET_RULES, stricter } from "./presets"
import { AGENT_KINDS } from "../agent-kinds"
import type { AgentKind } from "../agent-graph"
import type { Action, CompiledPolicy, Cond, PolicyFile, PresetName, Rule, Verdict } from "./types"

export const COMPILED_VERSION = 1

/** A folder as the rules compare it: normalised, its real path when there's one. */
function realOf(p: string, real?: (p: string) => string): string {
  const n = normalize(p)
  try {
    return real ? real(n) : n
  } catch {
    return n
  }
}

/** A tool that only asks the user (a question, leaving plan mode): never the gate's to answer,
 *  or an allow would skip its card. Each agent's own list (agent-kinds). */
const asksUser = (agent: string, tool: string): boolean =>
  !!AGENT_KINDS[agent as AgentKind]?.asksUser?.includes(tool)

const under = (p: string, root: string) => p === root || p.startsWith(`${root}/`)

/** The checkout a folder is in (the longest known root or worktree holding it) and the project
 *  it belongs to; none when hexmap knows no project there. */
export function placeOf(
  c: Pick<CompiledPolicy, "roots" | "worktrees">,
  cwd: string,
  real?: (p: string) => string,
): { root: string; project: string } | null {
  const fix = (p: string) => {
    const n = normalize(p)
    try {
      return real ? real(n) : n
    } catch {
      return n
    }
  }
  const at = fix(cwd)
  let best: { root: string; project: string } | null = null
  const consider = (root: string, project: string) => {
    const r = fix(root)
    if (under(at, r) && (!best || r.length > best.root.length)) best = { root: r, project }
  }
  for (const r of c.roots) consider(r, r)
  for (const [w, p] of Object.entries(c.worktrees)) consider(w, p)
  return best
}

/** Whether a project file's rule waits for the user's trust: an allow (it would approve on the
 *  file's word) or a regex (one can be made to stall the gate, and so switch every rule off). */
export function needsTrust(r: Rule): boolean {
  const regexes = (c: Cond | undefined): boolean =>
    !!c &&
    ("any" in c
      ? c.any.some(regexes)
      : "all" in c
        ? c.all.some(regexes)
        : "not" in c
          ? regexes(c.not)
          : "regex" in c.tests || "only" in c.tests)
  return r.decision === "allow" || regexes(r.when)
}

/** The rules in force for one project: its file's (allow rules only once trusted), the
 *  user's, then the stricter of their starting points, minus the preset rules switched off. */
export function rulesFor(
  user: PolicyFile | null,
  project: (PolicyFile & { trusted: boolean }) | null,
): Rule[] {
  const preset: PresetName = stricter(
    user?.extends ?? "balanced",
    project?.extends ?? user?.extends ?? "balanced",
  )
  const off = new Set(user?.disable ?? [])
  const own = (project?.rules ?? []).filter((r) => project?.trusted || !needsTrust(r))
  // (a rule of the same name in the user's file, or a project file they trust, replaces the
  // preset's; an untrusted project file can't take a preset rule away by naming it)
  const named = new Set(
    [...(project?.trusted ? project.rules : []), ...(user?.rules ?? [])].map((r) => r.name),
  )
  return [
    ...own,
    ...(user?.rules ?? []),
    ...PRESET_RULES[preset].filter((r) => !off.has(r.name) && !named.has(r.name)),
  ]
}

/** The gate's answer for one call (the terminal hook and the chat host). An unknown compiled
 *  version, or no folder: no decision. */
export function decide(
  c: CompiledPolicy,
  a: Action,
  real?: (p: string) => string,
): Verdict & { project: string | null } {
  if (c?.version !== COMPILED_VERSION || asksUser(a.agent, a.tool))
    return { decision: null, rule: null, results: [], project: null }
  const at = a.cwd ? placeOf(c, a.cwd, real) : null
  // (a folder in no known project: the session's own folder is its project, so `inside:
  // project` means it and an edit there isn't "outside")
  const place: Place = {
    root: at?.root ?? (a.cwd ? realOf(a.cwd, real) : undefined),
    project: at?.project,
    real,
  }
  const rules = rulesFor(c.user, at ? (c.projects[at.project] ?? null) : null)
  return { ...evaluate(rules, a, place), project: at?.project ?? null }
}
