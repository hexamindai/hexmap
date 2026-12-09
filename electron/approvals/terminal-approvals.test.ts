import { describe, it, expect, vi } from "vitest"
import { TerminalApprovals } from "./terminal-approvals"
import { dialogSignature, optionFor, parseDialog } from "../agents/answers"

const screen = [
  "⏺ Bash(rm -rf dist)",
  "────────────────────────────",
  " Bash command",
  "",
  "   rm -rf dist",
  "",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and always allow access to",
  "      /w/app from this project",
  "   3. No",
  "",
  " Esc to cancel · Tab to amend",
]

const SEEN = dialogSignature(parseDialog(screen)!)

const setup = (lines: string[] | null = screen) => {
  const writes: [string, string][] = []
  const lists: unknown[] = []
  const t = new TerminalApprovals({
    screen: async () => lines,
    write: (p, d) => (writes.push([p, d]), true),
    changed: (l) => lists.push(l),
  })
  t.apply([
    { event: "SessionStart", sessionId: "s", paneId: "p1", cwd: "/w/app" },
    { event: "PermissionRequest", sessionId: "s", paneId: "p1", toolName: "Bash", toolKey: "k1" },
  ])
  return { t, writes, lists }
}

describe("TerminalApprovals", () => {
  it("lists a pane's open dialog with its tool and folder", () => {
    const { t, lists } = setup()
    expect(t.list()).toMatchObject([
      { paneId: "p1", agent: "claude", tool: "Bash", cwd: "/w/app", answerable: true },
    ])
    expect(lists).toHaveLength(1)
  })

  it("answers by the option on screen: once = Yes, deny = No; the dialog closes", async () => {
    const { t, writes } = setup()
    const id = t.list()[0]!.id
    const r = await t.answer("p1", id, "deny", SEEN)
    expect(r).toMatchObject({
      ok: true,
      answered: { agent: "claude", tool: "Bash", cwd: "/w/app", summary: "rm -rf dist" },
    })
    expect(writes).toEqual([["p1", "3"]])
    expect(t.list()).toEqual([])
  })

  it("never types into another dialog: stale id, nothing on screen, an agent we can't type for", async () => {
    const { t } = setup()
    expect(await t.answer("p1", "nope", "once", SEEN)).toEqual({ ok: false, reason: "stale" })
    const off = setup(null).t
    expect(await off.answer("p1", off.list()[0]!.id, "once", SEEN)).toEqual({
      ok: false,
      reason: "busy", // (its screen not read: try again)
    })
    const changed = setup(["$ ls"]).t
    expect(await changed.answer("p1", changed.list()[0]!.id, "once", SEEN)).toEqual({
      ok: false,
      reason: "changed",
    })
  })

  it("a key typed at the desktop closes it; a closed pane drops it", () => {
    const { t } = setup()
    t.localInput("p1", "1")
    expect(t.list()).toEqual([])
    const b = setup().t
    b.drop("p1")
    expect(b.list()).toEqual([])
  })

  it("optionFor: Claude's labels; another agent's dialog isn't guessed", () => {
    const d = parseDialog(screen)!
    expect(optionFor("claude", d, "once")).toBe(1)
    expect(optionFor("claude", d, "session")).toBe(2)
    expect(optionFor("claude", d, "deny")).toBe(3)
    expect(optionFor("codex", d, "once")).toBeNull()
    void vi
  })
})

describe("one dialog, two events", () => {
  it("a PermissionRequest and a keyless Notification are one approval; answering closes both", async () => {
    const { t, writes } = setup()
    t.apply([
      {
        event: "Notification",
        sessionId: "s",
        paneId: "p1",
        notificationType: "permission_prompt",
        message: "Claude needs your permission to use Bash",
      },
    ])
    expect(t.list()).toHaveLength(1)
    expect(t.list()[0]).toMatchObject({
      tool: "Bash",
      message: "Claude needs your permission to use Bash",
    })
    await t.answer("p1", t.list()[0]!.id, "once", SEEN)
    expect(writes).toEqual([["p1", "1"]])
    expect(t.list()).toEqual([])
  })
})

describe("review round 1", () => {
  it("never types into a dialog other than the one shown", async () => {
    const { t, writes } = setup()
    const other = dialogSignature({ ...parseDialog(screen)!, body: ["rm -rf build"] })
    expect(await t.answer("p1", t.list()[0]!.id, "once", other)).toEqual({
      ok: false,
      reason: "changed",
    })
    expect(writes).toEqual([])
  })

  it("answering one call's dialog leaves another call's open", async () => {
    const { t } = setup()
    t.apply([
      { event: "PermissionRequest", sessionId: "s", paneId: "p1", toolName: "Bash", toolKey: "k2" },
    ])
    await t.answer("p1", t.list()[0]!.id, "once", SEEN)
    expect(t.list()).toHaveLength(1)
  })

  it("a key at the desktop closes the dialog and its keyless twin", () => {
    const { t } = setup()
    t.apply([
      {
        event: "Notification",
        sessionId: "s",
        paneId: "p1",
        notificationType: "permission_prompt",
        message: "m",
      },
    ])
    t.localInput("p1", "1")
    expect(t.list()).toEqual([])
  })

  it("carries the command in full from the PermissionRequest (Always)", () => {
    const { t } = setup()
    t.apply([
      {
        event: "PermissionRequest",
        sessionId: "s",
        paneId: "p9",
        toolName: "Bash",
        toolKey: "k9",
        command: "npm run build && \\\n npm test",
      },
    ])
    expect(t.list().find((w) => w.paneId === "p9")!.exact).toEqual({
      field: "command",
      value: "npm run build && \\\n npm test",
    })
  })
})
