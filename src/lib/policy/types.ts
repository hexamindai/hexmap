// The policy language's shapes (docs/plan/done/PR4_POLICY_GATE.md). Plain JSON all the way
// down: a compiled policy is written to a file the terminal hook reads, so nothing here holds a
// RegExp or a function.

export type Decision = "allow" | "ask" | "block"
export const DECISIONS: readonly Decision[] = ["allow", "ask", "block"]

/** Where a rule comes from: the project's file, the user's file, or the preset it extends. */
export type RuleSource = "project" | "user" | "preset"

export const TEST_NAMES = [
  "equals",
  "starts_with",
  "contains",
  "regex",
  "only",
  "glob",
  "inside",
] as const
export type TestName = (typeof TEST_NAMES)[number]

/** One field's tests (all must pass); a list value means any of its items. */
export type Tests = Partial<Record<TestName, unknown>>

/** A condition: a field's tests, or any / all / not of conditions. */
export type Cond =
  { field: string; tests: Tests } | { any: Cond[] } | { all: Cond[] } | { not: Cond }

export interface Rule {
  name: string
  decision: Decision
  tools?: string[] // tool names, `*` wildcards; none = every tool
  agents?: string[] // agent kinds; none = every agent
  projects?: string[] // project folders it's for; none = every project
  override?: true // an allow that wins over asks (never over blocks): "Always" writes these
  when?: Cond
  reason?: string
  enabled?: false // switched off (its switch on the Rules page)
  source: RuleSource
  line?: number // 1-based line of the rule in its file
}

export const PRESETS = ["relaxed", "balanced", "strict", "none"] as const
export type PresetName = (typeof PRESETS)[number]

/** One parsed file. `errors` non-empty: its rules are the ones that parsed. */
export interface PolicyFile {
  extends?: PresetName
  disable?: string[] // preset rules switched off by name (the user's file)
  rules: Rule[]
  errors: { line?: number; message: string }[]
  broken?: true // not a policy at all (bad YAML): the gate keeps the file's last good rules
}

/** What the gate reads: every known project's file, the user's file. Written by main. */
export interface CompiledPolicy {
  version: 1
  user: PolicyFile | null
  // project root → its file (only projects that have one); `trusted`: its allow rules apply
  projects: Record<string, PolicyFile & { trusted: boolean }>
  roots: string[] // every known project root (a session's project, with a file or not)
  // a checkout that belongs to a project: a worktree hexmap made → its project root
  worktrees: Record<string, string>
}

/** The tool call the gate decides on. */
export interface Action {
  agent: string
  tool: string
  input: Record<string, unknown>
  cwd?: string
  home?: string
}

/** Why a rule did or didn't match (the "Test an action" trace). */
export interface RuleResult {
  rule: Rule
  matched: boolean
  why: string // "matched", "not for Bash", "no match", …
  hit?: string // the part of the input that matched, when there's one to show
}

export interface Verdict {
  decision: Decision | null // null: no rule matched, the agent behaves as usual
  rule: Rule | null // the rule that decided
  results: RuleResult[]
}

/** A policy file as the page shows it (main reads and watches it). */
export interface PolicyFileState {
  path: string
  exists: boolean
  text: string // "" when the file doesn't exist
  hash: string | null
  file: PolicyFile
  trusted?: boolean // a project's file: its allow rules apply
  effective?: PolicyFile // a broken file: the last good rules, still in force
}

export interface PolicyState {
  user: PolicyFileState
  projects: Record<string, PolicyFileState> // every known project root (a file or not)
  worktrees: Record<string, string>
}

/** Which file a save writes. */
export type PolicyWhich = { kind: "user" } | { kind: "project"; root: string }

/** One decision, as logged. */
export interface DecisionRecord {
  at: number
  project: string | null
  rule: string // the rule that decided ("" when you answered an ask no rule raised)
  decision: string // what the rule said: allow, ask, block
  tool: string
  session?: string
  agent?: string
  summary?: string // what the call runs or touches (a command, a path; never contents)
  by?: "rule" | "you" // who decided (an answer from hexmap is yours)
  answer?: "allowed" | "denied" // your answer to an ask
}
