import { describe, expect, it } from "vitest"
import { asksSomething } from "./agent-kinds"

describe("asksSomething", () => {
  it("Claude's idle reminder and auth_success ask nothing", () => {
    expect(asksSomething({ status: "waiting", notified: { type: "idle_prompt" } })).toBe(false)
    expect(asksSomething({ status: "waiting", notified: { type: "auth_success" } })).toBe(false)
    expect(
      asksSomething({
        status: "waiting",
        notified: { message: "Claude is waiting for your input" },
      }),
    ).toBe(false)
  })
  it("a permission prompt or an approval asks", () => {
    expect(asksSomething({ status: "waiting", notified: { type: "permission_prompt" } })).toBe(true)
    expect(asksSomething({ status: "waiting", waitingFor: "k1" })).toBe(true)
    expect(asksSomething({ status: "waiting" })).toBe(true) // unknown: the safe side
  })
  it("a question tool in flight asks, though the agent reads working", () => {
    expect(asksSomething({ status: "working", currentTool: "AskUserQuestion" })).toBe(true)
    expect(asksSomething({ status: "working", currentTool: "request_user_input" })).toBe(true)
    expect(asksSomething({ status: "working", currentTool: "ExitPlanMode" })).toBe(true) // plan approval
    expect(asksSomething({ status: "working", currentTool: "Bash" })).toBe(false)
  })
  it("not waiting: nothing to ask", () => {
    expect(asksSomething({ status: "working", waitingFor: "k1" })).toBe(false)
  })
})
