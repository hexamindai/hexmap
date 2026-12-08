// Main's side of the chat gate's worker (gate-worker.ts): one worker thread, the compiled rules
// sent on each change, a time budget per call. Past the budget the call gets no decision (the
// agent behaves as usual) and the worker is replaced: a backtracking regex can't stall main.
import { Worker } from "node:worker_threads"
import type { GateVerdict } from "../chat/chat-host"
import type { Action, CompiledPolicy } from "../../src/lib/policy/types"

const BUDGET_MS = 2000

export class GateClient {
  private worker: Worker | null = null
  private next = 1
  private waiting = new Map<number, (v: GateVerdict | null) => void>()
  private rules: CompiledPolicy | null = null

  constructor(
    private readonly file: string | (() => string), // the built worker (made ready on first use)
    private readonly budgetMs = BUDGET_MS,
  ) {}

  private spawn(): Worker {
    const w = new Worker(typeof this.file === "string" ? this.file : this.file())
    w.on("message", (m: { id: number; verdict: GateVerdict | null }) => {
      const done = this.waiting.get(m.id)
      this.waiting.delete(m.id)
      done?.(m.verdict)
    })
    const gone = () => {
      if (this.worker !== w) return
      this.worker = null
      this.failAll()
    }
    w.on("error", gone)
    w.on("exit", gone)
    if (this.rules) w.postMessage({ type: "rules", compiled: this.rules })
    w.unref()
    return w
  }

  private failAll() {
    for (const done of this.waiting.values()) done(null)
    this.waiting.clear()
  }

  /** The rules to decide with (main's compiled policy, on each change). */
  setRules(c: CompiledPolicy) {
    this.rules = c
    this.worker?.postMessage({ type: "rules", compiled: c })
  }

  /** A tool call's decision, or null: no rule matched, or none came in time. */
  decide(action: Action): Promise<GateVerdict | null> {
    if (!this.rules) return Promise.resolve(null)
    let w: Worker
    try {
      w = this.worker ??= this.spawn()
    } catch {
      return Promise.resolve(null)
    }
    const id = this.next++
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!this.waiting.has(id)) return
        this.waiting.delete(id)
        resolve(null)
        // (stuck on a rule: a fresh worker for the next call; the others waiting fail open)
        if (this.worker === w) {
          this.worker = null
          this.failAll()
          void w.terminate()
        }
      }, this.budgetMs)
      this.waiting.set(id, (v) => {
        clearTimeout(timer)
        resolve(v)
      })
      w.postMessage({ type: "decide", id, action })
    })
  }

  dispose() {
    this.failAll()
    void this.worker?.terminate()
    this.worker = null
  }
}
