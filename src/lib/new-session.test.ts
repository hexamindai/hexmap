import { describe, expect, it } from "vitest"
import { branchFromText, knownProjects, launchLine } from "./new-session"

describe("knownProjects", () => {
  it("lists each repo once, by name, the focused terminal's first", () => {
    const git = { a: { root: "/w/zeta" }, b: { root: "/w/alpha" }, c: { root: "/w/zeta" }, d: {} }
    expect(knownProjects(git)).toEqual(["/w/alpha", "/w/zeta"])
    expect(knownProjects(git, "c")).toEqual(["/w/zeta", "/w/alpha"])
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
  it("no message: just the agent", () => {
    expect(launchLine({ kind: "claude" }, "  ")).toBe("claude")
  })
})
