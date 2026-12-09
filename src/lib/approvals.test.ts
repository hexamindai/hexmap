import { describe, it, expect } from "vitest"
import {
  allApprovals,
  askedBy,
  chatApprovals,
  terminalApprovals,
  type TerminalWait,
} from "./approvals"
import { outcomeOf } from "./activity"
import type { ChatState } from "./chat-session"

const chat = (ask: ChatState["ask"]): ChatState => ({ items: [], draft: "", phase: "working", ask })

describe("approvals", () => {
  it("a chat's permission ask: exact, every answer; a question is answered in the chat", () => {
    const list = chatApprovals(
      {
        "chat-1": chat({
          id: "tu1",
          kind: "permission",
          tool: "Bash",
          summary: "rm -rf dist",
          always: true,
          rule: "Ask before deleting files",
          since: 5,
        }),
        "chat-2": chat({
          id: "q1",
          kind: "question",
          questions: [{ question: "Which db?", multi: false, options: [] }],
          since: 3,
        }),
        "chat-3": chat(null),
      },
      () => "claude",
      {},
    )
    expect(list).toHaveLength(2)
    expect(list[0]).toMatchObject({
      via: "chat",
      waitId: "tu1",
      tool: "Bash",
      summary: "rm -rf dist",
      rule: "Ask before deleting files",
      can: ["once", "session", "rule", "deny"],
    })
    expect(list[1]).toMatchObject({ kind: "question", title: "Which db?", can: [] })
  })

  it("a terminal's dialog: answerable ones take once, rule, deny; the rule that asked, from the pane's decisions", () => {
    const waits: TerminalWait[] = [
      {
        id: "w1",
        paneId: "p1",
        agent: "claude",
        kind: "permission",
        tool: "Bash",
        since: 10_000,
        answerable: true,
      },
      {
        id: "w2",
        paneId: "p2",
        agent: "codex",
        kind: "permission",
        since: 5_000,
        answerable: false,
      },
    ]
    const decisions = {
      p1: [
        {
          sessionId: "s",
          tool: "Bash",
          decision: "ask" as const,
          rule: "Ask before deploying",
          at: 9_500,
        },
      ],
    }
    const [a, b] = allApprovals(terminalApprovals(waits, decisions))
    expect(a!.paneId).toBe("p2") // (the one waiting longest first)
    expect(a!.can).toEqual([])
    expect(b).toMatchObject({ rule: "Ask before deploying", can: ["once", "rule", "deny"] })
  })

  it("askedBy: by the call's id when known, else the latest ask just before", () => {
    const ds = [
      { sessionId: "s", tool: "Bash", decision: "ask" as const, rule: "Old", at: 1_000 },
      { sessionId: "s", tool: "Bash", decision: "block" as const, rule: "B", at: 100_000 },
      {
        sessionId: "s",
        toolUseId: "tu9",
        tool: "Bash",
        decision: "ask" as const,
        rule: "Mine",
        at: 100_500,
      },
    ]
    expect(askedBy(ds, 0, undefined, "tu9")).toBe("Mine")
    expect(askedBy(ds, 101_000)).toBe("Mine")
    expect(askedBy(ds, 101_000, "Edit")).toBeUndefined() // (another tool's ask)
    expect(askedBy(ds, 500_000)).toBeUndefined() // (too long ago to be this one's)
  })

  it("activity outcomes", () => {
    const r = { at: 0, project: null, rule: "R", tool: "Bash" }
    expect(outcomeOf({ ...r, decision: "block" })).toBe("blocked")
    expect(outcomeOf({ ...r, decision: "ask" })).toBe("asked")
    expect(outcomeOf({ ...r, decision: "allow" })).toBe("allowed")
    expect(outcomeOf({ ...r, decision: "ask", by: "you", answer: "denied" })).toBe("you-denied")
    expect(outcomeOf({ ...r, decision: "ask", by: "you", answer: "allowed" })).toBe("you-allowed")
  })
})

describe("Always only for the action in full", () => {
  it("no exact action, no rule (never a whole tool)", async () => {
    const { alwaysRuleFor } = await import("./approvals-store")
    const base = {
      id: "x",
      via: "terminal" as const,
      waitId: "w",
      agent: "claude" as const,
      paneId: "p",
      kind: "permission" as const,
      tool: "Edit",
      since: 0,
      can: [],
    }
    expect(alwaysRuleFor(base, "/w/shop")).toBeNull()
    expect(
      alwaysRuleFor({ ...base, exact: { field: "path", value: "/w/shop/a.ts" } }, "/w/shop"),
    ).toBeNull() // (a terminal's: only with its dialog on screen showing it)
    expect(
      alwaysRuleFor({ ...base, exact: { field: "path", value: "/w/shop/a.ts" } }, "/w/shop", [
        "Edit file",
        "a.ts",
      ]),
    ).toMatchObject({ field: "path", value: "/w/shop/a.ts", projectName: "shop" })
  })
})

describe("exactShown (review round 2)", () => {
  it("the command's start or the path's end on the screen", async () => {
    const { exactShown } = await import("./approvals")
    const body = ["Bash command", "", "  npm run build && \\", "   npm test"]
    expect(exactShown({ field: "command", value: "npm run build && \\\n npm test" }, body)).toBe(
      true,
    )
    expect(exactShown({ field: "command", value: "rm -rf build" }, body)).toBe(false)
    expect(
      exactShown({ field: "path", value: "/w/shop/src/a.ts" }, ["Edit file", "src/a.ts"]),
    ).toBe(true)
    expect(
      exactShown({ field: "path", value: "/w/shop/src/b.ts" }, ["Edit file", "src/a.ts"]),
    ).toBe(false)
  })
})
