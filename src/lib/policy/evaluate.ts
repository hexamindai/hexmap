// The policy engine's decision (docs/plan/done/PR4_POLICY_GATE.md): which rules match a tool
// call, and what they decide. Pure and dependency-free: the terminal hook bundles this file.
import type { Action, Cond, Rule, RuleResult, Tests, Verdict } from "./types"

/** Where the call happens: its project's root (for `inside: project`), and how to resolve a
 *  path to its real one (the hook passes fs.realpathSync; the page, none). */
export interface Place {
  root?: string // the checkout the session works in (a worktree's own root)
  project?: string // the project it belongs to (a worktree's: its main checkout), for `projects:`
  real?: (p: string) => string
}

/** Block beats an override allow (the user's "Always"), which beats ask, which beats allow. */
const rank = (r: Rule): number =>
  r.decision === "block" ? 3 : r.decision === "allow" ? (r.override ? 2 : 0) : 1

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v])
const str = (v: unknown): string | null =>
  typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : null

/** `*` and `?` wildcards over a tool's name (mcp__billing-api__*). */
export function nameMatches(pattern: string, name: string): boolean {
  if (!/[*?]/.test(pattern)) return pattern === name
  return wildMatch(tokens(pattern, false), name)
}

// ── wildcards, matched without a regex ──────────────────────────────────────
// A glob from a file anyone can commit must never stall the gate, and a regex built from one
// backtracks (`*a*a*a…b`). These match in one pass: the pattern positions reachable after each
// character, O(pattern × text).

type Tok =
  | { k: "lit"; c: string }
  | { k: "one" } // ? : one character (not `/` in a path)
  | { k: "star" } // * : any run (not across `/` in a path)
  | { k: "any" } // ** : any run, `/` too
  | { k: "dirs" } // **/ : nothing, or any run that ends with `/`

function tokens(pattern: string, path: boolean): Tok[] {
  const out: Tok[] = []
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!
    if (c === "*" && path && pattern[i + 1] === "*") {
      if (pattern[i + 2] === "/") {
        out.push({ k: "dirs" })
        i += 2
      } else {
        out.push({ k: "any" })
        i += 1
      }
    } else if (c === "*") {
      if (out[out.length - 1]?.k !== "star") out.push(path ? { k: "star" } : { k: "any" })
    } else if (c === "?") out.push({ k: "one" })
    else out.push({ k: "lit", c })
  }
  return out
}

function wildMatch(toks: Tok[], text: string): boolean {
  const n = toks.length
  // (its cost is pattern × text: past this bound it says no rather than hold up the gate)
  if (n * text.length > 4_000_000) return false
  // Each position: AT (1) the start of its token, or IN (2) the middle of a `**/` run, which
  // ends only on a `/` (so `**/` is whole folders, never part of a name).
  const AT = 1
  const IN = 2
  let cur = new Uint8Array(n + 1)
  const close = (set: Uint8Array) => {
    // (the wildcards that can match nothing let the next position in; `**/` only where it
    // starts, not mid-run)
    for (let j = 0; j < n; j++) {
      const k = toks[j]!.k
      if (set[j]! & AT && (k === "star" || k === "any" || k === "dirs")) set[j + 1]! |= AT
    }
  }
  cur[0] = AT
  close(cur)
  for (const c of text) {
    const next = new Uint8Array(n + 1)
    let alive = false
    for (let j = 0; j < n; j++) {
      if (!cur[j]) continue
      const t = toks[j]!
      const at = (cur[j]! & AT) !== 0
      if (t.k === "lit") {
        if (at && t.c === c) next[j + 1]! |= AT
      } else if (t.k === "one") {
        if (at && c !== "/") next[j + 1]! |= AT
      } else if (t.k === "star") {
        if (at && c !== "/") next[j]! |= AT
      } else if (t.k === "any") {
        if (at) next[j]! |= AT
      } else {
        next[j]! |= IN // dirs: inside the run…
        if (c === "/") next[j + 1]! |= AT // …which ends with this `/`
      }
    }
    close(next)
    for (let j = 0; j <= n; j++) if (next[j]) alive = true
    if (!alive) return false
    cur = next
  }
  return (cur[n]! & AT) !== 0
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
      // (a file, or folders, that don't exist yet: the nearest folder that does, made real,
      // with the rest kept as written)
      for (let i = x.lastIndexOf("/"); i > 0; i = x.lastIndexOf("/", i - 1)) {
        try {
          x = `${place.real(x.slice(0, i))}${x.slice(i)}`
          break
        } catch {
          /* one folder up */
        }
      }
    }
  }
  return x
}

/** A glob over a path: `**` any folders, `*` within a name. A pattern with no `/` at its start
 *  (and no `~`) matches anywhere (`*.pem` = `**\/*.pem`); a trailing `/**` matches the folder
 *  itself too. No regex: see wildMatch. */
export function globMatches(glob: string, path: string, a: Pick<Action, "home">): boolean {
  let g = glob.replace(/\\/g, "/")
  if (a.home && (g === "~" || g.startsWith("~/"))) g = a.home + g.slice(1)
  if (!g.startsWith("/") && !g.startsWith("**/")) g = `**/${g}`
  if (g.endsWith("/**") && wildMatch(tokens(g.slice(0, -3), true), path)) return true
  return wildMatch(tokens(g, true), path)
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
 *  continuations joined), what `;`, `&&`, `||`, `|` and `&` separate, and what `$(…)`, `<(…)`,
 *  `>(…)` and backticks run. Rough (quotes aren't parsed), never fewer parts than there are. */
export function commandParts(cmd: string): string[] {
  const joined = cmd.replace(/\\\r?\n/g, " ")
  // every parenthesised body, nested ones too (`$(a $(b))`, `( c )`), and backticks'
  const inner: string[] = []
  const open: number[] = []
  for (let i = 0; i < joined.length; i++) {
    if (joined[i] === "(") open.push(i + 1)
    else if (joined[i] === ")" && open.length) inner.push(joined.slice(open.pop()!, i))
  }
  for (const m of joined.matchAll(/`([^`]*)`/g)) inner.push(m[1] ?? "")
  return [joined, ...inner]
    .flatMap((x) => x.split(/\r?\n|;|&&|\|\||\|(?!\|)|(?<![<>&])&(?![>&])|[$<>]?\(|\)/))
    .map((x) => x.trim())
    .filter((x, i, all) => x && all.indexOf(x) === i)
}

/** Shell syntax an allow never covers (it's only for plain commands; a guardrail can't follow
 *  every way the shell hides or redirects one): a command run inside another (`$(…)`, `<(…)`,
 *  backticks, `eval`, `exec`, `sh -c`) and a redirection to or from a file (`>`, `>>`, `<`,
 *  `&>`; `2>&1` is fine). */
const NOT_PLAIN = /[$<>]\(|`|\b(eval|exec)\s|\b(ba|z|da|k)?sh\s+-c\b|&>|>(?!&)|<(?!\()/

/** One field's tests, all of them; `hit` is what matched, to show.
 *
 *  `every` says how a value with several forms matches. A command has its parts; a path, as
 *  written and as its real path. A block or ask rule matches when any form does (a separator,
 *  a newline or a symlink hides nothing). An allow rule matches only when every form does (one
 *  allowed part never lets the rest through). `not` turns one into the other. */
function runTests(
  field: string,
  tests: Tests,
  a: Action,
  place: Place | undefined,
  every: boolean,
): Hit {
  const raw = fieldValue(field, a)
  if (raw === undefined) return { ok: false }
  const s = str(raw)
  let forms: string[] = []
  let parts: string[] | null = null
  if (s !== null)
    if (field === "path") {
      const real = absPath(s, a, place)
      const written = absPath(s, a)
      forms = every || real === written ? [real] : [written, real]
    } else if (field === "command") {
      // (an allow never covers redirections and subshells, unless it names this very command)
      const exact = Object.keys(tests).length === 1 && list(tests.equals).some((i) => str(i) === s)
      if (every && NOT_PLAIN.test(s) && !exact) return { ok: false }
      parts = commandParts(s)
      forms = every ? (parts.length ? parts : [s]) : [s, ...parts]
    } else forms = [s]
  let hit: string | undefined
  for (const [name, arg] of Object.entries(tests)) {
    const items = list(arg)
    if (name === "only") {
      // every part is one of these (an allowlist): the parts alone, or the value itself
      const each = parts ?? forms
      const ok =
        each.length > 0 &&
        each.every((p) => items.some((i) => typeof i === "string" && !!regex(i)?.test(p)))
      if (!ok) return { ok: false }
      continue
    }
    if (name === "equals") {
      const it = items.find((i) =>
        field === "path" && typeof i === "string"
          ? forms.length > 0 &&
            (every
              ? forms.every((f) => f === absPath(i, a, place))
              : forms.includes(absPath(i, a, place)) || forms.includes(absPath(i, a)))
          : equal(raw, i) || (s !== null && str(i) === s),
      )
      if (it === undefined) return { ok: false }
      hit ??= s ?? undefined
      continue
    }
    /** One form against this test's items: what matched, or null. */
    const test = (v: string): string | null => {
      for (const item of items) {
        if (name === "regex") {
          const m = typeof item === "string" ? regex(item)?.exec(v) : null
          if (m) return m[0]
          continue
        }
        const t = str(item)
        if (t === null) continue
        if (name === "starts_with" ? v.startsWith(t) : name === "contains" ? v.includes(t) : false)
          return t
        if (name === "glob" && typeof item === "string" && globMatches(item, v, a)) return t
        if (name === "inside") {
          const root = item === "project" ? place?.root : absPath(t, a, place)
          if (root && inside(v, root)) return t
        }
      }
      return null
    }
    const found = forms.map(test)
    const ok =
      forms.length > 0 && (every ? found.every((x) => x !== null) : found.some((x) => x !== null))
    if (!ok) return { ok: false }
    hit ??= found.find((x) => x !== null) ?? undefined
  }
  return { ok: true, hit }
}

/** Whether a condition is about any field the call has (one that isn't says nothing). */
function about(c: Cond, a: Action): boolean {
  if ("any" in c) return c.any.some((x) => about(x, a))
  if ("all" in c) return c.all.some((x) => about(x, a))
  if ("not" in c) return about(c.not, a)
  return fieldValue(c.field, a) !== undefined
}

/** A condition against a call (`every`: see runTests). */
export function evalCond(c: Cond, a: Action, place?: Place, every = false): Hit {
  if ("any" in c) {
    for (const x of c.any) {
      const r = evalCond(x, a, place, every)
      if (r.ok) return r
    }
    return { ok: false }
  }
  if ("all" in c) {
    let hit: string | undefined
    for (const x of c.all) {
      const r = evalCond(x, a, place, every)
      if (!r.ok) return { ok: false }
      hit ??= r.hit
    }
    return { ok: true, hit }
  }
  // (`not` about fields the call doesn't have says nothing: no match, so a rule with no `tools`
  // doesn't fire on every other tool)
  if ("not" in c) {
    if (!about(c.not, a)) return { ok: false }
    return { ok: !evalCond(c.not, a, place, !every).ok }
  }
  return runTests(c.field, c.tests, a, place, every)
}

/** One rule against a call, with why it did or didn't match. */
export function checkRule(rule: Rule, a: Action, place?: Place): RuleResult {
  if (rule.enabled === false) return { rule, matched: false, why: "switched off" }
  if (rule.agents && !rule.agents.includes(a.agent))
    return { rule, matched: false, why: `not for ${a.agent}` }
  if (rule.projects) {
    const here = place?.project ?? place?.root
    const p = here ? normalize(here) : ""
    if (!p || !rule.projects.some((x) => normalize(absPath(x, a)) === p))
      return { rule, matched: false, why: "not for this project" }
  }
  if (rule.tools && !rule.tools.some((t) => nameMatches(t, a.tool)))
    return { rule, matched: false, why: `not for ${a.tool}` }
  if (!rule.when) return { rule, matched: true, why: "matched" }
  // (an allow holds only when every form of what it looks at does: see runTests)
  const r = evalCond(rule.when, a, place, rule.decision === "allow")
  return r.ok
    ? { rule, matched: true, why: "matched", ...(r.hit !== undefined ? { hit: r.hit } : {}) }
    : { rule, matched: false, why: "no match" }
}

/** Every rule against a call: block beats ask beats allow; the first rule of the winning
 *  outcome decides. No rule matched: no decision (the agent behaves as it normally does). */
export function evaluate(rules: readonly Rule[], a: Action, place?: Place): Verdict {
  const results = rules.map((r) => checkRule(r, a, place))
  let rule: Rule | null = null
  for (const r of results) if (r.matched && (!rule || rank(r.rule) > rank(rule))) rule = r.rule
  return { decision: rule?.decision ?? null, rule, results }
}
