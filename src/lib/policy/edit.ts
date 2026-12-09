// Small edits to a policy file's text that keep its comments and layout (the Rules page's
// starting point and switches write the file the rule lives in). Pure.
import { isMap, isScalar, isSeq, parseDocument, type Document } from "yaml"
import type { PresetName } from "./types"

/** A file to edit: an empty or missing one starts as a map. */
function doc(text: string): Document {
  const d = parseDocument(text)
  if (d.errors.length) throw new Error("The file has mistakes: fix them in policy.yml first.")
  if (d.contents === null || (isScalar(d.contents) && d.contents.value === null))
    d.contents = d.createNode({}) as never
  if (!isMap(d.contents)) throw new Error("The file isn't a map of keys.")
  return d
}

const out = (d: Document) => {
  const s = d.toString()
  return s.trim() === "{}" ? "" : s
}

/** `extends: <preset>` set (added at the top when missing). */
export function setExtends(text: string, preset: PresetName): string {
  const d = doc(text)
  d.set("extends", preset)
  return out(d)
}

/** A rule of the file switched on or off by name (`enabled: false`; on: the key goes). */
export function setRuleEnabled(text: string, name: string, on: boolean): string {
  const d = doc(text)
  const rules = d.get("rules", true)
  if (!isSeq(rules)) throw new Error(`No rule named "${name}" in this file.`)
  const rule = rules.items.find((r) => isMap(r) && String(r.get("name") ?? "").trim() === name)
  if (!isMap(rule)) throw new Error(`No rule named "${name}" in this file.`)
  if (on) rule.delete("enabled")
  else rule.set("enabled", false)
  return out(d)
}

/** A preset's rule switched off (or on again) in the user's file, by name under `disable`. */
export function setPresetRuleOff(text: string, name: string, off: boolean): string {
  const d = doc(text)
  const cur = d.get("disable")
  const list: string[] =
    typeof cur === "string"
      ? [cur]
      : Array.isArray(cur)
        ? cur
        : isSeq(cur)
          ? (cur.toJSON() as string[])
          : []
  const next = off ? [...new Set([...list, name])] : list.filter((x) => x !== name)
  if (next.length) d.set("disable", d.createNode(next, { flow: false }))
  else d.delete("disable")
  return out(d)
}

/** "Always" from an approval: an allow that wins over asks, for one project, matching this
 *  exact action (a command, or a path) — added to the user's file. The rule's name back too. */
export function withAlwaysRule(
  text: string,
  o: {
    tool: string
    field: "command" | "path" | null
    value: string
    project: string
    projectName: string
  },
): { text: string; name: string } {
  const d = doc(text || "version: 1\n")
  let rules = d.get("rules", true)
  if (!isSeq(rules)) {
    rules = d.createNode([])
    d.set("rules", rules)
  }
  const short = o.value.length > 48 ? `${o.value.slice(0, 47)}…` : o.value
  const base = o.field
    ? `Always ${short} in ${o.projectName}`
    : `Always ${o.tool} in ${o.projectName}`
  const taken = new Set(
    (isSeq(rules) ? rules.items : []).map((r) => (isMap(r) ? r.get("name") : null)),
  )
  let name = base
  for (let i = 2; taken.has(name); i++) name = `${base} (${i})`
  const rule: Record<string, unknown> = {
    name,
    decision: "allow",
    override: true,
    tools: [o.tool],
    projects: [o.project],
  }
  if (o.field) rule.when = { [o.field]: { equals: o.value } }
  const node = d.createNode(rule)
  for (const k of ["tools", "projects"]) {
    const x = node.get(k, true)
    if (isSeq(x)) x.flow = true
  }
  ;(rules as { add(x: unknown): void }).add(node)
  return { text: out(d), name }
}

/** A new rule's template, added at the end of the file's rules (the page's "Add rule"), and
 *  the line it starts on. */
export function withNewRule(text: string, name = "A new rule"): { text: string; line: number } {
  const d = doc(text || "version: 1\n")
  let rules = d.get("rules", true)
  if (!isSeq(rules)) {
    rules = d.createNode([])
    d.set("rules", rules)
  }
  const taken = new Set(
    (isSeq(rules) ? rules.items : []).map((r) => (isMap(r) ? r.get("name") : null)),
  )
  let n = name
  for (let i = 2; taken.has(n); i++) n = `${name} ${i}`
  const rule = d.createNode({
    name: n,
    decision: "ask",
    tools: ["Bash"],
    when: { command: { regex: "something" } },
  })
  const tools = rule.get("tools", true)
  if (isSeq(tools)) tools.flow = true
  const cmd = (rule.getIn(["when", "command"], true) ?? null) as { flow?: boolean } | null
  if (cmd) cmd.flow = true
  ;(rules as { add(x: unknown): void }).add(rule)
  const t = out(d)
  const line = t.split("\n").findIndex((l) => /^\s*-?\s*name:\s*(.*?)\s*$/.exec(l)?.[1] === n) + 1
  return { text: t, line }
}
