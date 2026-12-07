import { describe, it, expect } from "vitest"
import { agentSessionTitle, projectsOf, sessionProjectRoot } from "./projects"
import type { AgentNode } from "./agent-graph"
import type { PaneNode, Session, Tab } from "../types"

const leaf = (ids: string[]): PaneNode => ({
  type: "leaf",
  id: `p-${ids[0]}`,
  entryIds: ids,
  activeEntryId: ids[0]!,
})
const tab = (id: string, ids: string[]): Tab =>
  ({ id, title: "", root: leaf(ids), activeEntryId: ids[0]!, activeSessionId: ids[0]! }) as Tab
const term = (id: string, cwd?: string, extra: Partial<Session> = {}): Session =>
  ({
    id,
    title: "",
    command: "zsh",
    args: [],
    status: "idle",
    unread: false,
    cwd,
    ...extra,
  }) as Session
const lead = (agent: "claude" | "codex", status: AgentNode["status"]): AgentNode =>
  ({
    id: "r",
    agent,
    sessionId: "s",
    agentType: "root",
    status,
    recentFiles: [],
    childIds: [],
  }) as AgentNode

describe("sessionProjectRoot", () => {
  const sessions = {
    a: term("a", "/w/shop/src"),
    b: term("b", "/w/notes"),
    c: term("c"),
    r: term("r", undefined, { remote: { hostId: "native:prod" } as Session["remote"] }),
    w: term("w", "/cfg/wt/shop-1/x"),
  }
  const roots = { a: "/w/shop", w: "/cfg/wt/shop-1/x" }
  const wt = { "/cfg/wt/shop-1/x/": "/w/shop" }
  it("the git root; a hexmap worktree's project; else the folder; else home", () => {
    expect(sessionProjectRoot("a", sessions, roots, wt, "/home")).toBe("/w/shop")
    expect(sessionProjectRoot("w", sessions, roots, wt, "/home")).toBe("/w/shop")
    expect(sessionProjectRoot("b", sessions, roots, wt, "/home")).toBe("/w/notes")
    expect(sessionProjectRoot("c", sessions, roots, wt, "/home")).toBe("/home")
  })
  it("an ssh terminal (or none) has no project here", () => {
    expect(sessionProjectRoot("r", sessions, roots, wt, "/home")).toBeNull()
    expect(sessionProjectRoot("gone", sessions, roots, wt, "/home")).toBeNull()
  })
})

describe("projectsOf", () => {
  it("groups terminals by project across tabs, in first-seen order, with the agents' states", () => {
    const tabs = [tab("t1", ["a", "b"]), tab("t2", ["c"])]
    const sessions = { a: term("a", "/w/shop"), b: term("b", "/w/api"), c: term("c", "/w/shop") }
    const roots = { a: "/w/shop", b: "/w/api", c: "/w/shop" }
    const leads = {
      a: lead("claude", "waiting"),
      c: lead("codex", "working"),
      b: lead("claude", "done"),
    }
    const ps = projectsOf({ tabs, sessions, roots, worktrees: {}, home: "/home", leads })
    expect(ps.map((p) => p.name)).toEqual(["shop", "api"])
    const [shop, api] = ps
    expect(shop!.sessions.map((s) => [s.id, s.tabId, s.agent, s.status])).toEqual([
      ["a", "t1", "claude", "needs"],
      ["c", "t2", "codex", "working"],
    ])
    expect(shop!.tabIds).toEqual(["t1", "t2"])
    expect(shop!.status).toBe("needs")
    // an ended agent is a plain terminal again
    expect(api!.sessions[0]).toMatchObject({ id: "b", agent: undefined, status: undefined })
    expect(api!.status).toBe("idle")
  })
})

describe("agentSessionTitle", () => {
  it("its name, the first message, a branch that isn't the default, else the agent", () => {
    expect(agentSessionTitle({ name: "n", firstMessage: "m", branch: "b", label: "Claude" })).toBe(
      "n",
    )
    expect(agentSessionTitle({ firstMessage: "m", branch: "b", label: "Claude" })).toBe("m")
    expect(agentSessionTitle({ branch: "hexmap/fix", label: "Claude" })).toBe("hexmap/fix")
    expect(agentSessionTitle({ branch: "main", label: "Claude" })).toBe("Claude")
  })
})
