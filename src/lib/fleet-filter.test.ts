import { describe, it, expect } from "vitest"
import {
  agoText,
  filterCounts,
  filterRepos,
  repoStatus,
  waitingAgents,
  waitingTool,
} from "./fleet-filter"
import type { FleetAgent, FleetRepo } from "./fleet-model"

const agent = (id: string, status: FleetAgent["status"]): FleetAgent => ({
  id,
  sessionId: id,
  paneId: `p-${id}`,
  kind: "claude",
  status,
  subs: [],
})
const repo = (key: string, agents: FleetAgent[]): FleetRepo => ({
  key,
  label: key,
  prs: [],
  branches: [],
  agents,
  counts: {
    agents: agents.length,
    working: agents.filter((a) => a.status === "working").length,
    waiting: agents.filter((a) => a.status === "waiting").length,
    prs: 0,
  },
  roots: [],
})

const mixed = repo("mixed", [agent("a", "waiting"), agent("b", "working")])
const busy = repo("busy", [agent("c", "working")])
const calm = repo("calm", [agent("d", "idle")])
const all = [mixed, busy, calm]

describe("fleet filter", () => {
  it("gives a project its most urgent status", () => {
    expect(all.map(repoStatus)).toEqual(["waiting", "working", "idle"])
  })
  it("shows a project under every chip one of its agents matches", () => {
    expect(filterRepos(all, "waiting")).toEqual([mixed])
    expect(filterRepos(all, "working")).toEqual([mixed, busy])
    expect(filterRepos(all, "idle")).toEqual([calm])
    expect(filterCounts(all)).toEqual({ waiting: 1, working: 2, idle: 1 })
  })
  it("keeps the same array when nothing is filtered out", () => {
    expect(filterRepos(all, "all")).toBe(all)
    expect(filterRepos([busy], "working")[0]).toBe(busy)
    const one = [busy]
    expect(filterRepos(one, "working")).toBe(one)
  })
  it("lists each waiting agent once, with its first project", () => {
    const shared = agent("a", "waiting")
    const w = waitingAgents([repo("x", [shared]), repo("y", [shared]), calm])
    expect(w.map((x) => [x.agent.id, x.repo.key])).toEqual([["a", "x"]])
  })
  it("reads the tool from an approval's call key, only when the key names it", () => {
    expect(waitingTool("Bash:0123456789abcdef")).toBe("Bash")
    expect(waitingTool("call_9f8e")).toBeUndefined()
    expect(waitingTool(undefined)).toBeUndefined()
    expect(waitingTool("shell", true)).toBe("shell") // (Codex: no key, its tool's name)
  })
  it("says how long ago", () => {
    expect(agoText(20_000)).toBe("just now")
    expect(agoText(4 * 60_000)).toBe("4 min ago")
    expect(agoText(125 * 60_000)).toBe("2 h ago")
  })
})
