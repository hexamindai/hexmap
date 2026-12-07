import { describe, expect, it } from "vitest"
import { toolOutcome } from "./chat-outcome"

const tool = (o: object) => ({ id: "t", kind: "tool" as const, name: "Bash", summary: "x", ...o })

describe("toolOutcome", () => {
  it("is undefined while the tool runs", () => {
    expect(toolOutcome(tool({}))).toBeUndefined()
  })

  it("a plain finished tool: a check", () => {
    expect(toolOutcome(tool({ done: 1, result: "ok" }))).toEqual({ tone: "ok" })
  })

  it("only a command's output gives a test verdict (a file read can say 3 failed)", () => {
    expect(toolOutcome(tool({ name: "Read", done: 1, result: "3 failed in CI" }))).toEqual({
      tone: "ok",
    })
  })

  it("reads a test run's summary from the result", () => {
    const vitest = " Test Files  2 passed (2)\n      Tests  27 passed (27)"
    expect(toolOutcome(tool({ done: 1, result: vitest }))).toEqual({
      tone: "ok",
      text: "27 passed",
    })
    expect(toolOutcome(tool({ done: 1, result: "3 failed, 24 passed in 1.2s" }))).toEqual({
      tone: "bad",
      text: "3 failed",
    })
    expect(toolOutcome(tool({ done: 1, result: "0 failed, 4 passed" }))?.text).toBe("4 passed")
  })

  it("a failed command: its exit code when said", () => {
    expect(toolOutcome(tool({ error: true, result: "Exit code 2\nboom" }))).toEqual({
      tone: "bad",
      text: "exit 2",
    })
    expect(toolOutcome(tool({ error: true, result: "nope" }))).toEqual({ tone: "bad" })
  })

  it("stopped and sub-agents", () => {
    expect(toolOutcome(tool({ stopped: true, error: true }))?.text).toBe("stopped")
    const agent = { type: "Explore", description: "look" }
    expect(toolOutcome(tool({ agent }))).toBeUndefined()
    expect(toolOutcome(tool({ agent, done: 1, result: "found 2" }))).toEqual({
      tone: "dim",
      text: "done",
    })
  })
})
