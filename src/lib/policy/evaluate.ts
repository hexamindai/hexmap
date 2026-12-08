// The policy engine's decision (docs/plan/active/PR4_POLICY_GATE.md): which rules match a tool
// call, and what they decide. Pure and dependency-free: the terminal hook bundles this file.
import type { Action, Cond, Decision, Rule, RuleResult, Tests, Verdict } from "./types"

/** Where the call happens: its project's root (for `inside: project`), and how to resolve a
 *  path to its real one (the hook passes fs.realpathSync; the page, none). */
export interface Place {
  root?: string // the checkout the session works in (a worktree's own root)
  real?: (p: string) => string
}

const RANK: Record<Decision, number> = { allow: 0, ask: 1, block: 2 }

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v])
const str = (v: unknown): string | null =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : null

/** `*` and `?` wildcards over a tool's name (mcp__billing-api__*). */
export function nameMatches(pattern: string, name: string): boolean {
  if (!/[*?]/.test(pattern)) return pattern === name
  const re = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")
  return new RegExp(`^${re}$`).test(name)
}

// ── paths ───────────────────────────────────────────────────────────────────

/** `a/./b/../c` → `a/c`, `\` → `/`, no trailing slash. */
export function normalize(p: string): string {
  const abs = p.startsWith("/")
  const out: string[] = []
  for (const part of p.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue
    if (part === "..") out.pop()
    else out.push(part)
  }
  return (abs ? "/" : "") + out.join("/")
}

/** A path as the rules see it: `~` expanded, relative to the call's folder, normalised, real. */
export function absPath(p: string, a: Pick<Action, "cwd" | "home">, place?: Place): string {
  let x = p
  if (a.home && (x === "~" || x.startsWith("~/"))) x = a.home + x.slice(1)
  if (!x.startsWith("/") && a.cwd) x = `${a.cwd}/${x}`
  x = normalize(x)
  if (place?.real) {
    try {
      x = place.real(x)
    } catch {
      // (a file that doesn't exist yet: its folder's real path, the name kept)
      const i = x.lastIndexOf("/")
      if (i > 0)
        try {
          x = `${place.real(x.slice(0, i))}${x.slice(i)}`
        } catch {
          /* kept as written */
        }
    }
  }
  return x
}

/** A glob over a path: `**` any folders, `*` within a name. A pattern with no `/` at its start
 *  (and no `~`) matches anywhere (`*.pem` = `**\/*.pem`). */
export function globToRegExp(glob: string, a: Pick<Action, "home">): RegExp {
  let g = glob.replace(/\\/g, "/")
  if (a.home && g.startsWith("~/")) g = a.home + g.slice(1)
  if (!g.startsWith("/") && !g.startsWith("**/")) g = `**/${g}`
  let re = ""
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!
    if (c === "*" && g[i + 1] === "*") {
      // `**/` matches zero or more folders; a trailing `/**`, the folder and anything below
      if (i === g.length - 2 && re.endsWith("/")) {
        re = `${re.slice(0, -1)}(?:/.*)?`
        i += 1
      } else if (g[i + 2] === "/") {
        re += "(?:.*/)?"
        i += 2
      } else {
        re += ".*"
        i += 1
      }
    } else if (c === "*") re += "[^/]*"
    else if (c === "?") re += "[^/]"
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^${re}$`)
}

const inside = (path: string, root: string) => path === root || path.startsWith(`${root}/`)

// ── fields and tests ────────────────────────────────────────────────────────

const PATH_KEYS = ["file_path", "path", "notebook_path"] as const

/** A field's value in a call (undefined: the call has none). */
export function fieldValue(field: string, a: Action): unknown {
  switch (field) {
    case "tool":
      return a.tool
    case "command":
      return typeof a.input.command === "string" ? a.input.command : undefined
    case "url":
      return typeof a.input.url === "string" ? a.input.url : undefined
    case "path": {
      for (const k of PATH_KEYS) if (typeof a.input[k] === "string") return a.input[k]
      return undefined
    }
  }
  if (field.startsWith("input.")) return a.input[field.slice(6)]
  return undefined
}

// Compiled regexes, by source (a bad one never reaches here: the parser checks them).
const reCache = new Map<string, RegExp | null>()
function regex(src: string): RegExp | null {
  let r = reCache.get(src)
  if (r === undefined) {
    try {
      r = new RegExp(src)
    } catch {
      r = null
    }
    if (reCache.size > 500) reCache.clear()
    reCache.set(src, r)
  }
  return r
}

const equal = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)

type Hit = { ok: boolean; hit?: string }

/** A shell command's parts, each matched on its own (with the whole): its lines (`\`
 *  continuations joined), what `;`, `&&`, `||`, `|` and `&` separate, and what `$(…)` and
 *  backticks run. Rough (quotes aren't parsed), never fewer parts than there are. */
export function commandParts(cmd: string): string[] {
  const joined = cmd.replace(/\\\r?\n/g, " ")
  const inner: string[] = []
  for (const m of joined.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) inner.push(m[1] ?? m[2] ?? "")
  return [joined, ...inner]
    .flatMap((x) => x.split(/\r?\n|;|&&|\|\||\|(?!\|)|(?<![<>&])&(?![>&])/))
    .map((x) => x.trim())
    .filter(Boolean)
}

/** One field's tests, all of them; `hit` is what matched, to show. A command is tested whole
 *  and part by part (any of them matching); `only` needs every part to match. */
function runTests(field: string, tests: Tests, a: Action, place?: Place): Hit {
  const raw = fieldValue(field, a)
  if (raw === undefined) return { ok: false }
  const s = str(raw)
  const value = field === "path" && s !== null ? absPath(s, a, place) : s
  const parts = field === "command" && value !== null ? commandParts(value) : null
  const values = value === null ? [] : parts ? [value, ...parts] : [value]
  let hit: string | undefined
  for (const [name, arg] of Object.entries(tests)) {
    const items = list(arg)
    if (name === "only") {
      // every part is one of these (an allowlist): the parts alone, or the value itself
      const each = parts ?? (value === null ? [] : [value])
      const ok =
        each.length > 0 &&
        each.every((p) => items.some((i) => typeof i === "string" && !!regex(i)?.test(p)))
      if (!ok) return { ok: false }
      continue
    }
    let ok = false
    for (const item of items) {
      if (name === "equals") ok = equal(raw, item) || (s !== null && str(item) === s)
      else
        for (const v of values) {
          if (name === "starts_with") ok = str(item) !== null && v.startsWith(str(item)!)
          else if (name === "contains") ok = str(item) !== null && v.includes(str(item)!)
          else if (name === "regex") {
            const m = typeof item === "string" ? regex(item)?.exec(v) : null
            ok = !!m
            if (m) hit = m[0]
          } else if (name === "glob") ok = typeof item === "string" && globToRegExp(item, a).test(v)
          else if (name === "inside") {
            const root =
              item === "project"
                ? place?.root
                : typeof item === "string"
                  ? absPath(item, a, place)
                  : ""
            ok = !!root && inside(v, root)
          }
          if (ok) {
            if (hit === undefined && name !== "regex") hit = str(item) ?? undefined
            break
          }
        }
      if (ok) {
        if (hit === undefined && name === "equals") hit = s ?? undefined
        break
      }
    }
    if (!ok) return { ok: false }
  }
  return { ok: true, hit }
}

/** A condition against a call. */
export function evalCond(c: Cond, a: Action, place?: Place): Hit {
  if ("any" in c) {
    for (const x of c.any) {
      const r = evalCond(x, a, place)
      if (r.ok) return r
    }
    return { ok: false }
  }
  if ("all" in c) {
    let hit: string | undefined
    for (const x of c.all) {
      const r = evalCond(x, a, place)
      if (!r.ok) return { ok: false }
      hit ??= r.hit
    }
    return { ok: true, hit }
  }
  // (`not` about a field the call doesn't have says nothing: no match, so a rule with no
  // `tools` doesn't fire on every other tool)
  if ("not" in c) {
    if ("field" in c.not && fieldValue(c.not.field, a) === undefined) return { ok: false }
    return { ok: !evalCond(c.not, a, place).ok }
  }
  return runTests(c.field, c.tests, a, place)
}

/** One rule against a call, with why it did or didn't match. */
export function checkRule(rule: Rule, a: Action, place?: Place): RuleResult {
  if (rule.enabled === false) return { rule, matched: false, why: "switched off" }
  if (rule.agents && !rule.agents.includes(a.agent))
    return { rule, matched: false, why: `not for ${a.agent}` }
  if (rule.tools && !rule.tools.some((t) => nameMatches(t, a.tool)))
    return { rule, matched: false, why: `not for ${a.tool}` }
  if (!rule.when) return { rule, matched: true, why: "matched" }
  const r = evalCond(rule.when, a, place)
  return r.ok
    ? { rule, matched: true, why: "matched", ...(r.hit !== undefined ? { hit: r.hit } : {}) }
    : { rule, matched: false, why: "no match" }
}

/** Every rule against a call: block beats ask beats allow; the first rule of the winning
 *  outcome decides. No rule matched: no decision (the agent behaves as it normally does). */
export function evaluate(rules: readonly Rule[], a: Action, place?: Place): Verdict {
  const results = rules.map((r) => checkRule(r, a, place))
  let rule: Rule | null = null
  for (const r of results)
    if (r.matched && (!rule || RANK[r.rule.decision] > RANK[rule.decision])) rule = r.rule
  return { decision: rule?.decision ?? null, rule, results }
}
