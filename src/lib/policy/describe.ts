// Rules in words, for the Rules page (the canvas's "Policies"): each rule's group, its condition
// on one line, who it applies to. Pure.
import { PRESET_RULES, stricter } from "./presets"
import { needsTrust } from "./resolve"
import type { Cond, PolicyFile, PresetName, Rule } from "./types"

export type Category = "Secrets" | "Commands" | "Git" | "Files" | "Network and tools" | "Other"
export const CATEGORIES: readonly Category[] = [
  "Secrets",
  "Commands",
  "Git",
  "Files",
  "Network and tools",
  "Other",
]

const FILE_TOOLS = new Set(["Read", "Edit", "Write", "MultiEdit", "NotebookEdit", "Grep", "Glob"])

function mentions(c: Cond | undefined, re: RegExp): boolean {
  if (!c) return false
  if ("any" in c) return c.any.some((x) => mentions(x, re))
  if ("all" in c) return c.all.some((x) => mentions(x, re))
  if ("not" in c) return mentions(c.not, re)
  return re.test(JSON.stringify(c.tests))
}

/** The group a rule is listed under. */
export function categoryOf(r: Rule): Category {
  if (/secret|credential|\.env\b/i.test(r.name) || mentions(r.when, /\\\\?\.env|\.pem|ssh/))
    return "Secrets"
  const tools = r.tools ?? []
  if (tools.some((t) => t.startsWith("mcp__") || t === "WebFetch" || t === "WebSearch"))
    return "Network and tools"
  if (tools.includes("Bash")) return mentions(r.when, /\bgit\b/) ? "Git" : "Commands"
  if (tools.length && tools.every((t) => FILE_TOOLS.has(t))) return "Files"
  return "Other"
}

const show = (v: unknown): string =>
  Array.isArray(v) ? v.map(show).join(", ") : typeof v === "string" ? v : JSON.stringify(v)

/** A condition on one line: `command regex git\s+push…`, `not path inside project`. */
export function describeCond(c: Cond): string {
  if ("any" in c) return c.any.map(describeCond).join(" or ")
  if ("all" in c) return c.all.map(describeCond).join(" and ")
  if ("not" in c) return `not ${describeCond(c.not)}`
  return Object.entries(c.tests)
    .map(([t, v]) => `${c.field} ${t} ${show(v)}`)
    .join(" and ")
}

/** Tools · condition, as the canvas's second line under a rule's name. */
export function describeRule(r: Rule): string {
  const tools = r.tools?.length ? r.tools.join(", ") : "Any tool"
  return r.when ? `${tools} · ${describeCond(r.when)}` : tools
}

/** Who a rule applies to. */
export const appliesTo = (r: Rule, label: (agent: string) => string): string =>
  r.agents?.length ? r.agents.map(label).join(", ") : "All agents"

/** One row of the Rules page: every rule, the ones not in force too (and why not). */
export interface RuleRow {
  rule: Rule
  on: boolean // in force
  off?: "switched off" | "needs trust" // why not
}

/** The Rules page's list for one project: its file's rules, the user's, then the preset's, in
 *  the order the gate reads them (the same as `rulesFor`, with what that leaves out marked). */
export function ruleRows(
  user: PolicyFile | null,
  project: (PolicyFile & { trusted: boolean }) | null,
): { rows: RuleRow[]; preset: PresetName } {
  const preset = stricter(
    user?.extends ?? "balanced",
    project?.extends ?? user?.extends ?? "balanced",
  )
  const off = new Set(user?.disable ?? [])
  const rows: RuleRow[] = []
  const add = (rule: Rule, why?: RuleRow["off"]) =>
    rows.push(why ? { rule, on: false, off: why } : { rule, on: true })
  for (const r of project?.rules ?? [])
    add(
      r,
      r.enabled === false
        ? "switched off"
        : !project?.trusted && needsTrust(r)
          ? "needs trust"
          : undefined,
    )
  for (const r of user?.rules ?? []) add(r, r.enabled === false ? "switched off" : undefined)
  const named = new Set(
    [...(project?.trusted ? project.rules : []), ...(user?.rules ?? [])].map((r) => r.name),
  )
  for (const r of PRESET_RULES[preset])
    if (!named.has(r.name)) add(r, off.has(r.name) ? "switched off" : undefined)
  return { rows, preset }
}
