// Approvals in Terminal sessions (docs/plan/active/PR6_APPROVALS_ACTIVITY.md): which pane's agent
// shows a permission dialog right now (WaitTracker, from hook events as they land, every agent),
// and answering one from the desktop's Approvals page. An answer is typed only when its option
// is on screen now, by the agent's own keys (agents/answers.ts); an agent whose dialog we don't
// know is answered in its window. Agent-neutral: agent specifics stay in agents/answers.ts.
import type { AgentEvent, AgentKind } from "../../src/lib/agent-graph"
import type { TerminalWait } from "../../src/lib/approvals"
import { answerKeys, dialogSignature, optionFor, parseDialog, type Dialog } from "../agents/answers"
import { WaitTracker } from "../remote/waits"
import { dialogSummary } from "../../src/lib/tui-dialog"

export interface TerminalApprovalsDeps {
  /** The pane's screen lines (null: not started in the window; undefined: no window). */
  screen(pane: string): Promise<string[] | null | undefined>
  /** Types into the pane's process; false when it can't now. */
  write(pane: string, data: string): boolean
  /** The open dialogs changed. */
  changed(list: TerminalWait[]): void
}

/** What an answer was given to (the log's). */
export interface Answered {
  agent: AgentKind
  tool?: string
  cwd?: string
  summary?: string // the dialog's first line (the command, the file)
}

type Twinish = { agent: string; kind: string; key: string }

export type AnswerResult =
  | { ok: true; answered: Answered }
  | { ok: false; reason: "stale" | "changed" | "unsupported" | "busy" | "error" }

export class TerminalApprovals {
  private readonly waits = new WaitTracker()
  private readonly cwds = new Map<string, string>() // each pane's agent's folder (its events')
  private last = ""

  constructor(private readonly deps: TerminalApprovalsDeps) {}

  /** Hook events as they land (the board's). */
  apply(events: readonly AgentEvent[]): void {
    for (const ev of events)
      if (ev.paneId) {
        this.waits.apply(ev)
        if (ev.cwd) this.cwds.set(ev.paneId, ev.cwd)
      }
    this.tell()
  }

  /** Keys typed into a pane at the desktop: an answer key closes its dialog. */
  localInput(pane: string, data: string): void {
    if (!this.waits.any) return
    const before = this.waits.waits(pane)
    if (!this.waits.localInput(pane, data)) return
    // (the dialog a key closed may have a twin event: the same dialog, still listed otherwise)
    const left = new Set(this.waits.waits(pane).map((w) => w.id))
    for (const gone of before.filter((w) => !left.has(w.id))) this.closeTwins(pane, gone)
    this.tell()
  }

  /** A dialog's twin events (Claude's keyless Notification beside its PermissionRequest): the
   *  same agent and kind, keyless or the same call. Never another call's dialog. */
  private closeTwins(pane: string, w: Twinish) {
    for (const x of this.waits.waits(pane)) if (this.isTwin(x, w)) this.waits.answered(pane, x.id)
  }

  private isTwin(x: Twinish, w: Twinish): boolean {
    return (
      x.agent === w.agent &&
      x.kind === w.kind &&
      (x.key === "?" || w.key === "?" || x.key === w.key)
    )
  }

  /** A pane closed. */
  drop(pane: string): void {
    this.waits.drop(pane)
    this.cwds.delete(pane)
    this.tell()
  }

  /** One approval per pane: the dialog in front (the one its screen shows, the one an answer
   *  goes to), with the tool whichever of its events named it (Claude reports one dialog as a
   *  PermissionRequest and a keyless Notification). */
  list(): TerminalWait[] {
    return this.waits.all().flatMap(([paneId, ws]) => {
      const w = ws[0]
      if (!w) return []
      const twin = ws.find((x) => x !== w && this.isTwin(x, w) && (x.tool || x.exact))
      const tool = w.tool ?? twin?.tool
      const exact = w.exact ?? twin?.exact
      return [
        {
          id: w.id,
          paneId,
          agent: w.agentKind,
          subAgent: w.agent || undefined,
          kind: w.kind,
          ...(tool ? { tool } : {}),
          ...(exact ? { exact } : {}),
          message: w.message ?? ws.find((x) => x.message)?.message,
          since: w.since,
          cwd: this.cwds.get(paneId),
          // (what can be typed for it: none for an agent whose dialog we don't know)
          answerable: answerKeys(w.agentKind, w.kind, 1) !== null,
        },
      ]
    })
  }

  /** The dialog on the pane's screen now (what the page shows in full), or null. */
  async dialog(pane: string): Promise<Dialog | null> {
    const lines = await this.deps.screen(pane)
    return lines ? parseDialog(lines) : null
  }

  /** Answers the pane's front dialog, if it's still `waitId` and its option is on screen. */
  async answer(
    pane: string,
    waitId: string,
    answer: "once" | "session" | "deny",
    seen: string, // the dialog the user was shown (its dialogSignature): typed only into that one
  ): Promise<AnswerResult> {
    const front = () => this.waits.waits(pane)[0]
    const w = front()
    if (!w || w.id !== waitId) return { ok: false, reason: "stale" }
    const lines = await this.deps.screen(pane)
    if (!lines) return { ok: false, reason: "busy" } // (not read in time: try again)
    const d = parseDialog(lines)
    if (!d || d.kind !== "permission" || dialogSignature(d) !== seen)
      return { ok: false, reason: "changed" }
    const n = optionFor(w.agentKind, d, answer)
    const keys = n === null ? null : answerKeys(w.agentKind, w.kind, n)
    if (!keys) return { ok: false, reason: "unsupported" }
    // (answered at the desktop while the screen was read: never type into the next one)
    if (front()?.id !== waitId) return { ok: false, reason: "stale" }
    if (!this.deps.write(pane, keys)) return { ok: false, reason: "error" }
    const tool = w.tool ?? this.twinTool(pane, w)
    this.waits.answered(pane, waitId)
    this.closeTwins(pane, w)
    this.tell()
    const summary = dialogSummary(d)
    return {
      ok: true,
      answered: {
        agent: w.agentKind,
        tool,
        cwd: this.cwds.get(pane),
        ...(summary ? { summary: summary.slice(0, 300) } : {}),
      },
    }
  }

  private twinTool(pane: string, w: Twinish): string | undefined {
    return this.waits.waits(pane).find((x) => this.isTwin(x, w) && x.tool)?.tool
  }

  private tell() {
    const list = this.list()
    const key = JSON.stringify(list)
    if (key === this.last) return
    this.last = key
    this.deps.changed(list)
  }
}
