import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { gate } from "../policy-gate"
import { PolicyHost, projectPolicyPath } from "./policy-host"
import { buildHookSettings } from "../agents/claude"
import { decide } from "../../src/lib/policy/resolve"

const hookInput = (command: string, cwd: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    hook_event_name: "PreToolUse",
    session_id: "s1",
    tool_use_id: "tu1",
    tool_name: "Bash",
    tool_input: { command },
    cwd,
    ...extra,
  })

let dir: string
let repo: string
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "hexmap-policy-")))
  repo = path.join(dir, "shop")
  fs.mkdirSync(repo)
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("the terminal hook", () => {
  const compiled = (rules: string, trusted = false) =>
    JSON.stringify({
      version: 1,
      user: null,
      projects: {
        "/w/shop": {
          rules: [
            {
              name: "Block force pushes",
              decision: "block",
              tools: ["Bash"],
              when: { field: "command", tests: { regex: "--force" } },
              source: "project",
            },
            {
              name: "Allow tests",
              decision: "allow",
              tools: ["Bash"],
              when: { field: "command", tests: { starts_with: "pnpm test" } },
              source: "project",
            },
          ],
          errors: [],
          trusted,
        },
      },
      roots: ["/w/shop"],
      worktrees: {},
      _: rules,
    })

  it("block → deny, with the rule's name; the decision event for hexmap", () => {
    const r = gate(hookInput("git push --force", "/w/shop"), compiled(""))
    expect(JSON.parse(r.out)).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "hexmap: Block force pushes",
      },
    })
    expect(r.event).toMatchObject({
      hook_event_name: "PolicyDecision",
      session_id: "s1",
      tool_use_id: "tu1",
      decision: "block",
      rule: "Block force pushes",
      project: "/w/shop",
    })
  })

  it("an untrusted project's allow does nothing; trusted, it allows", () => {
    expect(gate(hookInput("pnpm test", "/w/shop"), compiled("")).out).toBe("")
    expect(
      JSON.parse(gate(hookInput("pnpm test", "/w/shop"), compiled("", true)).out).hookSpecificOutput
        .permissionDecision,
    ).toBe("allow")
  })

  it("fails open: no file, a broken file, another version, bad input, another event", () => {
    expect(gate(hookInput("git push --force", "/w/shop"), null).out).toBe("")
    expect(gate(hookInput("git push --force", "/w/shop"), "{nope").out).toBe("")
    expect(gate(hookInput("git push --force", "/w/shop"), JSON.stringify({ version: 9 })).out).toBe(
      "",
    )
    expect(gate("not json", compiled("")).out).toBe("")
    expect(
      gate(
        hookInput("git push --force", "/w/shop", { hook_event_name: "PostToolUse" }),
        compiled(""),
      ).out,
    ).toBe("")
  })

  it("the bundled hook answers as a process in well under the budget", async () => {
    const bundle = path.join(__dirname, "../../out/main/policy-gate.cjs")
    if (!fs.existsSync(bundle)) return // (built by `electron-vite build`)
    fs.copyFileSync(bundle, path.join(dir, "policy-gate.cjs"))
    fs.mkdirSync(path.join(dir, "policy"))
    fs.writeFileSync(path.join(dir, "policy", "compiled.json"), compiled(""))
    const { execFileSync } = await import("node:child_process")
    const t = Date.now()
    const out = execFileSync("node", [path.join(dir, "policy-gate.cjs")], {
      input: hookInput("git push --force origin main", "/w/shop"),
      env: { ...process.env, HEXMAP_AGENT_EVENTS: "" },
    }).toString()
    expect(JSON.parse(out).hookSpecificOutput.permissionDecision).toBe("deny")
    expect(Date.now() - t).toBeLessThan(1000) // (measured separately: see the plan's numbers)
  })
})

describe("PolicyHost", () => {
  it("reads the user's and a project's file, compiles them, and decides with them", () => {
    fs.mkdirSync(path.join(repo, ".hexmap"))
    fs.writeFileSync(
      projectPolicyPath(repo),
      "rules:\n  - {name: No force, decision: block, tools: [Bash], when: {command: {contains: --force}}}\n",
    )
    fs.writeFileSync(path.join(dir, "policy.yml"), "extends: strict\n")
    const states: unknown[] = []
    const h = new PolicyHost(dir, (s) => states.push(s))
    try {
      h.setProjects([repo], {})
      const c = JSON.parse(fs.readFileSync(h.compiledPath, "utf8"))
      expect(c.version).toBe(1)
      expect(c.user.extends).toBe("strict")
      expect(c.projects[repo].rules[0].name).toBe("No force")
      expect(c.roots).toEqual([repo])
      expect(states).toHaveLength(1)
      const bash = (command: string) => ({
        agent: "claude",
        tool: "Bash",
        input: { command },
        cwd: `${repo}/src`,
      })
      expect(decide(h.compiled(), bash("git push --force")).rule!.name).toBe("No force")
      expect(decide(h.compiled(), bash("python x.py")).decision).toBe("ask") // strict
      expect(h.state().projects[repo]!.trusted).toBe(false)
    } finally {
      h.dispose()
    }
  })

  it("trust is by hash: a changed file is untrusted again; a save from hexmap keeps it", () => {
    fs.mkdirSync(path.join(repo, ".hexmap"))
    fs.writeFileSync(projectPolicyPath(repo), "rules: []\n")
    const h = new PolicyHost(dir, () => {})
    try {
      h.setProjects([repo], {})
      const hash = h.state().projects[repo]!.hash!
      expect(h.setTrust(repo, "not-the-hash")).toBe(false)
      expect(h.setTrust(repo, hash)).toBe(true)
      expect(h.state().projects[repo]!.trusted).toBe(true)
      expect(h.save({ kind: "project", root: repo }, "rules: []\n# mine\n")).toBeNull()
      expect(h.state().projects[repo]!.trusted).toBe(true)
      fs.writeFileSync(projectPolicyPath(repo), "rules: []\n# someone else's\n")
      h.reload()
      expect(h.state().projects[repo]!.trusted).toBe(false)
      expect(h.save({ kind: "project", root: "/not/known" }, "")).toMatch(/isn't open/)
    } finally {
      h.dispose()
    }
  })

  it("logs decisions and counts them per project and rule over 7 days", async () => {
    const h = new PolicyHost(dir, () => {})
    try {
      const now = Date.parse("2026-12-08T12:00:00Z")
      await h.record([
        { at: now, project: repo, rule: "A", decision: "block", tool: "Bash" },
        { at: now, project: repo, rule: "A", decision: "block", tool: "Bash" },
        { at: now, project: null, rule: "B", decision: "ask", tool: "Bash" },
      ])
      await h.record([
        { at: now - 8 * 86_400_000, project: repo, rule: "A", decision: "block", tool: "Bash" },
      ])
      expect(await h.counts(7, now)).toEqual({ [repo]: { A: 2 }, "": { B: 1 } })
    } finally {
      h.dispose()
    }
  })
})

describe("Claude's hook settings", () => {
  it("the gate is a synchronous PreToolUse command beside the async observer", () => {
    const s = JSON.parse(buildHookSettings("/cfg/policy-gate.cjs"))
    const pre = s.hooks.PreToolUse as { hooks: { async?: boolean; args: string[] }[] }[]
    expect(pre).toHaveLength(2)
    expect(pre[1]!.hooks[0]).toEqual({
      type: "command",
      command: "node",
      args: ["/cfg/policy-gate.cjs"],
      timeout: 5,
    })
    expect(pre[0]!.hooks[0]!.async).toBe(true)
    expect(JSON.parse(buildHookSettings()).hooks.PreToolUse).toHaveLength(1)
  })
})
