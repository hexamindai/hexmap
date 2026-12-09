// The policy file's language (docs/plan/done/PR4_POLICY_GATE.md, "The language"): YAML text →
// rules, with every mistake reported on its line. A rule with a mistake is left out; the rest
// still apply. Pure (main compiles with it; the page shows its errors).
import { LineCounter, isMap, isScalar, isSeq, parseDocument, type Node } from "yaml"
import {
  DECISIONS,
  PRESETS,
  TEST_NAMES,
  type Cond,
  type Decision,
  type PolicyFile,
  type PresetName,
  type Rule,
  type RuleSource,
  type Tests,
} from "./types"

const FIELDS = ["command", "path", "url", "tool"]
const MAX_VALUE = 1024
/** A regex that can backtrack for ever: an unbounded repeat (`+`, `*`, `{n,}`) of a group that
 *  itself holds a repeat or an alternation, at any depth (`(a+)+`, `((a+))+`, `(\w|\d)+`,
 *  `(a|aa)*`). The gate runs in the agent's way, so these are refused, whoever wrote them. */
export function canBacktrackForever(src: string): boolean {
  const stack: { risky: boolean }[] = [{ risky: false }]
  let last: { risky: boolean } | null = null // the group just closed (null: anything else)
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!
    const top = stack[stack.length - 1]!
    if (c === "\\") {
      i++
      last = null
    } else if (c === "[") {
      for (i++; i < src.length && src[i] !== "]"; i++) if (src[i] === "\\") i++
      last = null
    } else if (c === "(") {
      stack.push({ risky: false })
      if (src[i + 1] === "?") {
        // (?: (?= (?! (?<= (?<! (?<name>: a group's kind, not a repeat
        i++
        if (src[i + 1] === "<" && src[i + 2] !== "=" && src[i + 2] !== "!")
          while (i < src.length && src[i] !== ">") i++
        else i++
      }
      last = null
    } else if (c === ")") {
      const g = stack.length > 1 ? stack.pop()! : { risky: false }
      if (g.risky) stack[stack.length - 1]!.risky = true
      last = g
    } else if (c === "|") {
      top.risky = true
      last = null
    } else if (c === "*" || c === "+" || c === "?" || c === "{") {
      let unbounded = c === "*" || c === "+"
      if (c === "{") {
        const m = /^\{(\d*)(,(\d*))?\}/.exec(src.slice(i))
        if (!m) {
          last = null
          continue
        }
        // (open-ended, or a bound past 3: `(.|.){40}` backtracks for ever as well)
        unbounded = (m[2] !== undefined && m[3] === "") || Number(m[3] || m[1]) > 3
        i += m[0].length - 1
      }
      if (unbounded && last?.risky) return true
      top.risky = true
      if (src[i + 1] === "?" || src[i + 1] === "+") i++ // lazy / possessive
      last = null
    } else last = null
  }
  return false
}
const RULE_KEYS = [
  "name",
  "decision",
  "tools",
  "agents",
  "projects",
  "when",
  "reason",
  "enabled",
  "override",
]
const TOP_KEYS = ["version", "extends", "disable", "rules"]

class Bad extends Error {
  constructor(
    message: string,
    readonly node?: Node | null,
  ) {
    super(message)
  }
}

const js = (n: unknown): unknown =>
  n && typeof n === "object" && "toJSON" in n ? (n as { toJSON(): unknown }).toJSON() : n

/** A key → value list of a YAML map node (its keys as strings). */
function entries(n: Node | null | undefined, what: string): [string, Node | null, Node][] {
  if (!isMap(n)) throw new Bad(`${what} should be a map (key: value)`, n)
  return n.items.map((p) => {
    const k = isScalar(p.key) ? String(p.key.value) : String(js(p.key))
    return [k, (p.value as Node | null) ?? null, (p.key as Node) ?? n]
  })
}

function strings(n: Node | null, what: string): string[] {
  const v = js(n)
  const xs = Array.isArray(v) ? v : [v]
  if (!xs.length || xs.some((x) => typeof x !== "string" || !x))
    throw new Bad(`${what} should be a name or a list of names`, n)
  return xs as string[]
}

function testsOf(field: string, n: Node | null): Tests {
  const out: Tests = {}
  for (const [k, v] of entries(n, `"${field}"`)) {
    if (!(TEST_NAMES as readonly string[]).includes(k))
      throw new Bad(`"${k}" isn't a test (${TEST_NAMES.join(", ")})`, v ?? n)
    const val = js(v)
    const items = Array.isArray(val) ? val : [val]
    if (!items.length || items.some((x) => x === null || x === undefined))
      throw new Bad(`"${k}" needs a value`, v ?? n)
    if (k === "regex" || k === "only")
      for (const x of items) {
        if (typeof x !== "string") throw new Bad(`"${k}" takes text (a regex)`, v)
        try {
          new RegExp(x)
        } catch (e) {
          throw new Bad(`bad regex ${JSON.stringify(x)}: ${(e as Error).message}`, v)
        }
        if (canBacktrackForever(x))
          throw new Bad(
            `regex ${JSON.stringify(x)} repeats a group that repeats itself, which can take forever: write it without the outer repeat`,
            v,
          )
      }
    // (a value longer than this only slows the gate down: a file anyone commits can't)
    if (items.some((x) => typeof x === "string" && x.length > MAX_VALUE))
      throw new Bad(`"${k}" takes values up to ${MAX_VALUE} characters`, v)
    if ((k === "glob" || k === "inside") && items.some((x) => typeof x !== "string"))
      throw new Bad(`"${k}" takes a path or a list of paths`, v)
    out[k as keyof Tests] = val
  }
  if (!Object.keys(out).length) throw new Bad(`"${field}" needs a test`, n)
  return out
}

/** A `when:` map (several keys: all of them) or a list item of any / all. */
function condOf(n: Node | null): Cond {
  const parts: Cond[] = []
  for (const [k, v] of entries(n, "a condition")) {
    if (k === "any" || k === "all") {
      if (!isSeq(v) || !v.items.length) throw new Bad(`"${k}" takes a list of conditions`, v ?? n)
      const xs = v.items.map((x) => condOf(x as Node))
      parts.push(k === "any" ? { any: xs } : { all: xs })
    } else if (k === "not") parts.push({ not: condOf(v) })
    else if (FIELDS.includes(k) || (k.startsWith("input.") && k.length > 6))
      parts.push({ field: k, tests: testsOf(k, v) })
    else
      throw new Bad(
        `"${k}" isn't something a rule can look at (${FIELDS.join(", ")}, input.<argument>, any, all, not)`,
        v ?? n,
      )
  }
  if (!parts.length) throw new Bad("an empty condition", n)
  return parts.length === 1 ? parts[0]! : { all: parts }
}

function ruleOf(
  n: Node,
  source: RuleSource,
  line: (n: Node | null | undefined) => number | undefined,
): Rule {
  const r: Partial<Rule> = { source, line: line(n) }
  for (const [k, v, key] of entries(n, "a rule")) {
    if (!RULE_KEYS.includes(k))
      throw new Bad(`"${k}" isn't a rule key (${RULE_KEYS.join(", ")})`, key)
    const val = js(v)
    if (k === "name") {
      if (typeof val !== "string" || !val.trim()) throw new Bad(`"name" should be text`, v ?? key)
      r.name = val.trim()
    } else if (k === "decision") {
      if (!DECISIONS.includes(val as Decision))
        throw new Bad(`"decision" is allow, ask or block`, v ?? key)
      r.decision = val as Decision
    } else if (k === "tools") r.tools = strings(v, `"tools"`)
    else if (k === "agents") r.agents = strings(v, `"agents"`)
    else if (k === "when") r.when = condOf(v)
    else if (k === "reason") {
      if (typeof val !== "string") throw new Bad(`"reason" should be text`, v ?? key)
      r.reason = val
    } else if (k === "enabled") {
      if (typeof val !== "boolean") throw new Bad(`"enabled" is true or false`, v ?? key)
      if (!val) r.enabled = false
    } else if (k === "projects") r.projects = strings(v, `"projects"`)
    else if (k === "override") {
      if (typeof val !== "boolean") throw new Bad(`"override" is true or false`, v ?? key)
      if (val) r.override = true
    }
  }
  if (r.override && source === "project")
    throw new Bad(
      `"override" only works in your own policy.yml (a project's file can't outrank your asks)`,
      n,
    )
  if (r.override && r.decision !== "allow")
    throw new Bad(`"override" only goes with "decision: allow" (an allow that wins over asks)`, n)
  if (!r.name) throw new Bad(`a rule needs a "name"`, n)
  if (!r.decision) throw new Bad(`"${r.name}" needs a "decision" (allow, ask or block)`, n)
  return r as Rule
}

/** A policy file's text → its rules and every mistake found (empty text: no rules). */
export function parsePolicy(text: string, source: RuleSource): PolicyFile {
  const lc = new LineCounter()
  const doc = parseDocument(text, { lineCounter: lc, prettyErrors: false, uniqueKeys: true })
  const line = (n: Node | null | undefined) => (n?.range ? lc.linePos(n.range[0]).line : undefined)
  const out: PolicyFile = { rules: [], errors: [] }
  const fail = (e: unknown, at?: Node | null) => {
    const b = e instanceof Bad ? e : null
    out.errors.push({ line: line(b?.node ?? at), message: (e as Error).message })
  }
  for (const e of doc.errors)
    out.errors.push({ line: e.linePos?.[0]?.line, message: e.message.split("\n")[0]! })
  if (doc.errors.length) return { ...out, broken: true }
  if (doc.contents === null || (isScalar(doc.contents) && doc.contents.value === null)) return out
  let top: [string, Node | null, Node][]
  try {
    top = entries(doc.contents as Node, "The file")
  } catch (e) {
    fail(e, doc.contents as Node)
    return { ...out, broken: true }
  }
  for (const [k, v, key] of top) {
    try {
      if (!TOP_KEYS.includes(k))
        throw new Bad(`"${k}" isn't a top-level key (${TOP_KEYS.join(", ")})`, key)
      const val = js(v)
      if (k === "version" && val !== 1) throw new Bad(`"version" is 1`, v ?? key)
      if (k === "extends") {
        if (!PRESETS.includes(val as PresetName))
          throw new Bad(`"extends" is ${PRESETS.join(", ")}`, v ?? key)
        out.extends = val as PresetName
      }
      if (k === "disable") {
        // (only your own file switches the starting point's rules off)
        if (source === "project")
          throw new Bad(`"disable" only works in your own policy.yml, not a project's`, key)
        out.disable = strings(v, `"disable"`)
      }
      if (k === "rules") {
        if (val === null) continue
        if (!isSeq(v))
          throw new Bad(`"rules" should be a list (each rule starts with "- ")`, v ?? key)
        const names = new Set<string>()
        for (const item of v.items) {
          try {
            const r = ruleOf(item as Node, source, line)
            if (names.has(r.name)) throw new Bad(`two rules are named "${r.name}"`, item as Node)
            names.add(r.name)
            out.rules.push(r)
          } catch (e) {
            fail(e, item as Node)
          }
        }
      }
    } catch (e) {
      fail(e, v ?? key)
    }
  }
  return out
}
