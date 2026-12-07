// What a tool card shows on its right (the chat view's "27 passed", "exit 1", "done"): read from
// what the transcript gave, never guessed. Pure.
import type { ChatItem } from "./remote-chat"
import { toolKind } from "./agent-kinds"

type Tool = Extract<ChatItem, { kind: "tool" }>

export interface Outcome {
  tone: "ok" | "bad" | "dim"
  text?: string // none: the tone's mark alone (✓, ✕)
}

/** The last match of `re` in `text` (a run's summary comes after its per-file lines). */
const last = (text: string, re: RegExp) => [...text.matchAll(re)].pop()

/** A shell result's test summary ("27 passed", "2 failed"), when it has one. */
function testSummary(result: string): Outcome | undefined {
  const failed = last(result, /\b(\d+) (?:failed|failing)\b/gi)
  if (failed && Number(failed[1]) > 0) return { tone: "bad", text: `${failed[1]} failed` }
  const passed = last(result, /\b(\d+) (?:passed|passing)\b/gi)
  return passed ? { tone: "ok", text: `${passed[1]} passed` } : undefined
}

/** A tool call's outcome; undefined while it runs. */
export function toolOutcome(t: Tool): Outcome | undefined {
  const shell = toolKind(t.name) === "shell"
  if (t.stopped) return { tone: "dim", text: "stopped" }
  if (t.agent) {
    if (t.error) return { tone: "bad", text: "failed" }
    return t.done || t.result !== undefined ? { tone: "dim", text: "done" } : undefined
  }
  if (t.error) {
    const exit = t.result?.match(/exit code:? (\d+)/i)
    if (exit) return { tone: "bad", text: `exit ${exit[1]}` }
    const tests = t.result && shell ? testSummary(t.result) : undefined
    return tests?.tone === "bad" ? tests : { tone: "bad" }
  }
  if (!t.done && t.result === undefined) return undefined
  // (a test verdict from a command's output only: a file read can say "3 failed" too)
  return (t.result && shell && testSummary(t.result)) || { tone: "ok" }
}
