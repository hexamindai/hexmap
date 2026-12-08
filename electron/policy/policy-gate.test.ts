import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { gate } from "../agents/claude-policy-gate"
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
              when: { field: "command", tests: { contains: "--force" } },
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
      expect(h.save({ kind: "project", root: repo }, "rules: []\n# mine\n", hash)).toBeNull()
      expect(h.state().projects[repo]!.trusted).toBe(true)
      fs.writeFileSync(projectPolicyPath(repo), "rules: []\n# someone else's\n")
      h.reload()
      expect(h.state().projects[repo]!.trusted).toBe(false)
      expect(h.save({ kind: "project", root: "/not/known" }, "", null)).toMatch(/isn't open/)
      // (changed on disk since the page read it: refused, never written over)
      const seen = h.state().projects[repo]!.hash
      fs.writeFileSync(projectPolicyPath(repo), "rules: []\n# pulled\n")
      expect(h.save({ kind: "project", root: repo }, "rules: []\n# stale\n", seen)).toMatch(
        /changed on disk/,
      )
      expect(fs.readFileSync(projectPolicyPath(repo), "utf8")).toBe("rules: []\n# pulled\n")
    } finally {
      h.dispose()
    }
  })

  it("a file broken by a typo keeps its last good rules (the page shows the mistake)", () => {
    fs.writeFileSync(path.join(dir, "policy.yml"), "extends: strict\n")
    const h = new PolicyHost(dir, () => {})
    try {
      expect(h.compiled().user!.extends).toBe("strict")
      fs.writeFileSync(path.join(dir, "policy.yml"), "extends: strict\n  bad: [\n")
      h.reload()
      expect(h.state().user.file.errors.length).toBeGreaterThan(0)
      expect(h.compiled().user!.extends).toBe("strict")
    } finally {
      h.dispose()
    }
    // …across a restart too
    const h2 = new PolicyHost(dir, () => {})
    try {
      expect(h2.compiled().user!.extends).toBe("strict")
    } finally {
      h2.dispose()
    }
  })

  it("a launch starts from the last run's projects, before the renderer reports any", () => {
    fs.mkdirSync(path.join(repo, ".hexmap"))
    fs.writeFileSync(projectPolicyPath(repo), "rules:\n  - {name: No force, decision: block}\n")
    const h = new PolicyHost(dir, () => {})
    h.setProjects([repo], { "/wt/shop-1": repo })
    h.dispose()
    const h2 = new PolicyHost(dir, () => {})
    try {
      const c = JSON.parse(fs.readFileSync(h2.compiledPath, "utf8"))
      expect(c.roots).toEqual([repo])
      expect(c.worktrees).toEqual({ "/wt/shop-1": repo })
      expect(c.projects[repo].rules[0].name).toBe("No force")
    } finally {
      h2.dispose()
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

describe("GateClient", () => {
  it("a call past its budget gets no decision and the next one a fresh worker", async () => {
    const { GateClient } = await import("./gate-client")
    const w = path.join(dir, "worker.cjs")
    // (decides "block" for any command but "hang", which never answers)
    fs.writeFileSync(
      w,
      `const { parentPort } = require("node:worker_threads")
       parentPort.on("message", (m) => {
         if (m.type !== "decide") return
         if (m.action.input.command === "hang") for (;;) {}
         parentPort.postMessage({ id: m.id, verdict: { decision: "block", rule: "R" } })
       })`,
    )
    const g = new GateClient(w, 300)
    try {
      const call = (command: string) =>
        g.decide({ agent: "claude", tool: "Bash", input: { command } })
      expect(await call("ls")).toBeNull() // no rules yet
      g.setRules({ version: 1, user: null, projects: {}, roots: [], worktrees: {} })
      expect(await call("ls")).toEqual({ decision: "block", rule: "R" })
      const t = Date.now()
      expect(await call("hang")).toBeNull()
      expect(Date.now() - t).toBeLessThan(2000)
      expect(await call("ls")).toEqual({ decision: "block", rule: "R" })
    } finally {
      g.dispose()
    }
  })
})

describe("the built chat gate worker", () => {
  it("decides with the compiled rules", async () => {
    const bundle = path.join(__dirname, "../../out/main/policy-worker.cjs")
    if (!fs.existsSync(bundle)) return // (built by `electron-vite build`)
    const { GateClient } = await import("./gate-client")
    const g = new GateClient(bundle)
    try {
      g.setRules({ version: 1, user: null, projects: {}, roots: ["/w/shop"], worktrees: {} })
      const v = await g.decide({
        agent: "claude",
        tool: "Bash",
        input: { command: "git push --force" },
        cwd: "/w/shop",
      })
      expect(v).toMatchObject({ decision: "block", rule: "Block force pushes", source: "preset" })
    } finally {
      g.dispose()
    }
  })
})

describe("round 2", () => {
  it("the renderer's first, empty worktree map doesn't drop the last run's", () => {
    const h = new PolicyHost(dir, () => {})
    h.setProjects([repo], { "/wt/shop-1": repo })
    h.dispose()
    const h2 = new PolicyHost(dir, () => {})
    try {
      h2.setProjects([repo], {})
      expect(h2.compiled().worktrees).toEqual({ "/wt/shop-1": repo })
    } finally {
      h2.dispose()
    }
  })

  it("a newer build's compiled rules are never overwritten", () => {
    fs.mkdirSync(path.join(dir, "policy"))
    fs.writeFileSync(path.join(dir, "policy", "compiled.json"), '{"version":2}')
    const h = new PolicyHost(dir, () => {})
    try {
      h.setProjects([repo], {})
      expect(fs.readFileSync(path.join(dir, "policy", "compiled.json"), "utf8")).toBe(
        '{"version":2}',
      )
    } finally {
      h.dispose()
    }
  })

  it("the gate never answers a question or leaving plan mode (their cards must show)", () => {
    const c = JSON.stringify({
      version: 1,
      user: { rules: [{ name: "Allow all", decision: "allow", source: "user" }], errors: [] },
      projects: {},
      roots: [],
      worktrees: {},
    })
    const ask = (tool: string) =>
      gate(
        JSON.stringify({
          hook_event_name: "PreToolUse",
          tool_name: tool,
          tool_input: {},
          cwd: "/w",
        }),
        c,
      ).out
    expect(ask("AskUserQuestion")).toBe("")
    expect(ask("ExitPlanMode")).toBe("")
    expect(ask("Bash")).toContain('"allow"')
  })
})

describe("post-redesign round 2: files hexmap won't read", () => {
  it("a symlink to a device, a folder, a huge file: reported, never read", () => {
    fs.mkdirSync(path.join(repo, ".hexmap"))
    fs.symlinkSync("/dev/zero", projectPolicyPath(repo))
    const h = new PolicyHost(dir, () => {})
    try {
      h.setProjects([repo], {})
      const s = h.state().projects[repo]!
      expect(s.file.errors[0]!.message).toMatch(/isn't a regular file/)
      expect(h.compiled().projects[repo]!.rules).toEqual([])
      fs.rmSync(projectPolicyPath(repo))
      fs.writeFileSync(projectPolicyPath(repo), "#".repeat(600 * 1024))
      h.reload()
      expect(h.state().projects[repo]!.file.errors[0]!.message).toMatch(/over 512 KB/)
    } finally {
      h.dispose()
    }
  })
})

describe("final round: a file hexmap can't read", () => {
  it("is never written over by a save", () => {
    fs.writeFileSync(path.join(dir, "policy.yml"), "#".repeat(600 * 1024))
    const h = new PolicyHost(dir, () => {})
    try {
      const base = h.state().user.hash
      expect(h.save({ kind: "user" }, "disable: [x]\n", base)).toMatch(/won't write over it/)
      expect(fs.statSync(path.join(dir, "policy.yml")).size).toBe(600 * 1024)
    } finally {
      h.dispose()
    }
  })
})
