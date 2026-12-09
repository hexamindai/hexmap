import { describe, it, expect } from "vitest"
import { setExtends, setPresetRuleOff, setRuleEnabled, withAlwaysRule, withNewRule } from "./edit"
import { parsePolicy } from "./language"
import { categoryOf, describeRule, ruleRows } from "./describe"
import { PRESET_RULES } from "./presets"

const FILE = `# my rules
version: 1
rules:
  - name: Block force pushes # keep this comment
    decision: block
    tools: [Bash]
    when:
      command: { regex: 'git\\s+push.*--force' }
`

describe("edits keep the file's comments", () => {
  it("extends: set, changed, added to an empty file", () => {
    const t = setExtends(FILE, "strict")
    expect(t).toContain("# keep this comment")
    expect(parsePolicy(t, "user").extends).toBe("strict")
    expect(parsePolicy(setExtends(t, "relaxed"), "user").extends).toBe("relaxed")
    expect(setExtends("", "balanced")).toBe("extends: balanced\n")
  })

  it("a rule switched off and on", () => {
    const off = setRuleEnabled(FILE, "Block force pushes", false)
    expect(parsePolicy(off, "user").rules[0]!.enabled).toBe(false)
    expect(off).toContain("# my rules")
    const on = setRuleEnabled(off, "Block force pushes", true)
    expect(on).not.toContain("enabled")
    expect(() => setRuleEnabled(FILE, "nope", false)).toThrow(/No rule named/)
  })

  it("a preset rule switched off from the user's file", () => {
    const t = setPresetRuleOff("", "Ask before deleting files", true)
    expect(parsePolicy(t, "user").disable).toEqual(["Ask before deleting files"])
    expect(setPresetRuleOff(t, "Ask before deleting files", false)).toBe("")
  })

  it("a broken file isn't edited", () => {
    expect(() => setExtends("rules: [", "strict")).toThrow(/mistakes/)
  })

  it("Add rule: a valid template at the end, its line, a name not taken", () => {
    const a = withNewRule(FILE)
    const f = parsePolicy(a.text, "project")
    expect(f.errors).toEqual([])
    expect(f.rules.map((r) => r.name)).toEqual(["Block force pushes", "A new rule"])
    expect(a.text.split("\n")[a.line - 1]).toContain("name: A new rule")
    expect(parsePolicy(withNewRule(a.text).text, "project").rules[2]!.name).toBe("A new rule 2")
    expect(parsePolicy(withNewRule("").text, "project").rules).toHaveLength(1)
  })
})

describe("the Rules page's rows", () => {
  it("project, user, then preset rules; what's not in force is marked", () => {
    const project = {
      ...parsePolicy(
        "rules:\n  - {name: Allow tests, decision: allow, tools: [Bash], when: {command: {starts_with: pnpm test}}}\n  - {name: Off one, decision: block, enabled: false}\n",
        "project",
      ),
      trusted: false,
    }
    const user = parsePolicy(
      "extends: relaxed\ndisable: [Block commands run as administrator]\n",
      "user",
    )
    const { rows, preset } = ruleRows(user, project)
    expect(preset).toBe("relaxed")
    expect(rows.map((r) => [r.rule.name, r.off ?? "on"])).toEqual([
      ["Allow tests", "needs trust"],
      ["Off one", "switched off"],
      ...PRESET_RULES.relaxed.map((r) => [
        r.name,
        r.name === "Block commands run as administrator" ? "switched off" : "on",
      ]),
    ])
  })

  it("groups and one-line conditions", () => {
    const [secrets, force, , , deletes, , , outside] = PRESET_RULES.balanced
    expect(categoryOf(secrets!)).toBe("Secrets")
    expect(categoryOf(force!)).toBe("Git")
    expect(categoryOf(deletes!)).toBe("Commands")
    expect(categoryOf(outside!)).toBe("Files")
    expect(describeRule(outside!)).toBe(
      "Edit, MultiEdit, Write, NotebookEdit · not path inside project",
    )
  })
})

describe("round 2: disable as one name", () => {
  it("keeps the name already there", () => {
    const t = setPresetRuleOff(
      "disable: Ask before installing packages\n",
      "Block force pushes",
      true,
    )
    expect(parsePolicy(t, "user").disable).toEqual([
      "Ask before installing packages",
      "Block force pushes",
    ])
  })
})

describe("Add rule's line", () => {
  it("is the new rule's, not one whose name starts the same", () => {
    const t = "rules:\n  - name: A new rule 2\n    decision: ask\n"
    const r = withNewRule(t)
    expect(r.text.split("\n")[r.line - 1]).toMatch(/name: A new rule$/)
  })
})

describe("Always, from an approval", () => {
  it("adds an override allow for the exact command in one project", () => {
    const r = withAlwaysRule("rules: []\n", {
      tool: "Bash",
      field: "command",
      value: "rm -rf dist",
      project: "/w/shop",
      projectName: "shop",
    })
    expect(r.name).toBe("Always rm -rf dist in shop")
    const f = parsePolicy(r.text, "user")
    expect(f.errors).toEqual([])
    expect(f.rules[0]).toMatchObject({
      decision: "allow",
      override: true,
      tools: ["Bash"],
      projects: ["/w/shop"],
    })
    expect(
      withAlwaysRule(r.text, {
        tool: "Bash",
        field: "command",
        value: "rm -rf dist",
        project: "/w/shop",
        projectName: "shop",
      }).name,
    ).toBe("Always rm -rf dist in shop (2)")
  })
})

describe("Always for a command with a redirection (review round 2)", () => {
  it("matches that very command, never a near one", async () => {
    const { evaluate } = await import("./evaluate")
    const o = { tool: "Bash", field: "command" as const, project: "/w/shop", projectName: "shop" }
    for (const value of ["ls src 2>/dev/null", "cat a > b", "echo $(date)"]) {
      const rules = parsePolicy(withAlwaysRule("", { ...o, value }).text, "user").rules
      const act = (command: string) => ({
        agent: "claude" as const,
        tool: "Bash",
        input: { command },
        cwd: "/w/shop",
      })
      expect(evaluate(rules, act(value), { root: "/w/shop" }).decision).toBe("allow")
      expect(evaluate(rules, act(`${value}; rm -rf ~`), { root: "/w/shop" }).decision).toBeNull()
    }
  })
})
