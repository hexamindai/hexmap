import { describe, expect, it } from "vitest"
import { branchFromText, knownProjects, launchLine } from "./new-session"

describe("knownProjects", () => {
  it("lists each repo once, by name, the focused terminal's first", () => {
    const git = { a: { root: "/w/zeta" }, b: { root: "/w/alpha" }, c: { root: "/w/zeta" }, d: {} }
    expect(knownProjects(git)).toEqual(["/w/alpha", "/w/zeta"])
    expect(knownProjects(git, "c")).toEqual(["/w/zeta", "/w/alpha"])
  })
  it("a session's worktree counts as its project, never as a project of its own", () => {
    const wt = "/u/.config/hexmap/worktrees/shop-1a2b3c/hexmap-fix"
    const old = "/u/.config/hexmap-dev/worktrees/shop-1a2b3c/hexmap-older"
    const git = { a: { root: "/w/shop" }, b: { root: wt }, c: { root: old } }
    const dirs = "/u/.config/hexmap/worktrees"
    expect(knownProjects(git, "b", undefined, { [wt]: "/w/shop" }, dirs)).toEqual([
      "/w/shop",
      "/u/.config/hexmap-dev/worktrees/shop-1a2b3c/hexmap-older", // another profile's: a project
    ])
    expect(knownProjects({ a: git.a, b: git.b }, "b", undefined, {}, dirs)).toEqual(["/w/shop"]) // an earlier run's: left out
    // git's spelling (forward slashes, a trailing one) still matches main's
    const win = "C:\\u\\hexmap\\worktrees\\shop-1a2b3c\\hexmap-fix"
    const g2 = { b: { root: "C:/u/hexmap/worktrees/shop-1a2b3c/hexmap-fix/" } }
    expect(knownProjects(g2, "b", undefined, { [win]: "C:\\w\\shop" })).toEqual(["C:\\w\\shop"])
  })
  it("leaves out terminals on other filesystems (ssh, WSL)", () => {
    const git = { a: { root: "/w/zeta" }, w: { root: "/home/u/linux" } }
    expect(knownProjects(git, "w", (id) => id !== "w")).toEqual(["/w/zeta"])
  })
})

describe("branchFromText", () => {
  it("slugs the first words of the message", () => {
    expect(branchFromText("Tighten address validation on the checkout form!", 1)).toBe(
      "hexmap/tighten-address-validation-on-the",
    )
  })
  it("falls back to a numbered session", () => {
    expect(branchFromText("  ", 3)).toBe("hexmap/session-3")
    expect(branchFromText("🚀🚀", 4)).toBe("hexmap/session-4")
  })
})

describe("launchLine", () => {
  it("passes the first message to Claude and Codex, quoted", () => {
    expect(launchLine({ kind: "claude" }, "fix it's bug")).toBe(`claude 'fix it'\\''s bug'`)
    expect(launchLine({ kind: "codex" }, "go")).toBe("codex 'go'")
  })
  it("starts OpenCode alone (its first message is typed once it's up)", () => {
    expect(launchLine({ kind: "opencode" }, "hello")).toBe("opencode")
  })
  it("a message typed at a prompt: one line, no tabs or newlines", () => {
    expect(launchLine({ kind: "claude" }, "fix:\n\tif x\n\t\treturn")).toBe(
      "claude 'fix: if x return'",
    )
  })
  it("a shell that isn't POSIX: the agent alone (the user types the message)", () => {
    expect(launchLine({ kind: "claude" }, "make a > b", false)).toBe("claude")
  })
  it("a message starting with a dash is still the prompt", () => {
    expect(launchLine({ kind: "claude" }, "- fix the lint")).toBe("claude -- '- fix the lint'")
  })
  it("no message: just the agent", () => {
    expect(launchLine({ kind: "claude" }, "  ")).toBe("claude")
  })
})
