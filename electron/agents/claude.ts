// The Claude Code adapter (docs/architecture/features/MULTI_AGENT.md §4.2): how a pane arms `claude`
// (scoped `--settings` hook file, the rc wrapper), how its hook JSON becomes AgentEvents,
// where its tokens come from, and its resume / lead rules. Everything Claude-specific in the
// main process lives here.

import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import type { AgentEvent, TokenUsage } from "../../src/lib/agent-graph"
import { cwdMatchesTranscript } from "../../src/lib/claude-project"
import type { LedgerEntry } from "../agent-sessions"
import { tokenEventsForBatch } from "../agent-tokens"
import { HOOK_WRITER } from "../hook-writer"
import { actionSummary } from "../../src/lib/policy/describe"
import { copyOut } from "../policy/copy-out"
import { newerPolicyIn } from "../policy/policy-host"
import { TranscriptMeta } from "../transcript-meta"
import { TranscriptFold } from "../transcript-fold"
import { addLine as addTokenLine, emptyUsage } from "../transcript-tokens"
import { ClaudeMcpConfig, addClaudeKitLine } from "./claude-toolbox"
import { SubUses, Tickets, addUses, emptyKit, toToolbox, type Kit } from "./toolbox"
import type { AgentAdapter, AgentShell, AgentSpec, SessionRules } from "./types"
import { cdPrefix, workedFolders } from "./worked"

// Events of interest (unchanged from the HTTP transport). Tool events take a matcher.
const EVENTS = [
  "SessionStart",
  "SessionEnd",
  "UserPromptSubmit",
  "Stop",
  "Notification",
  "SubagentStart",
  "SubagentStop",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure", // a call that failed: it's done (remote control's wait tracker)
  "CwdChanged",
  "FileChanged",
  "WorktreeCreate",
  "WorktreeRemove",
]
const TOOL_EVENTS = new Set(["PreToolUse", "PostToolUse", "PostToolUseFailure"])

/** Claude Code hook-settings JSON that drops each event as a file into
 *  `$HEXMAP_AGENT_EVENTS/claude/` via the inline `node -e` writer, plus the policy gate's hook
 *  at `gate` (a host path: given on macOS and Linux only, never for WSL panes). Pure. */
export function buildHookSettings(gate?: string): string {
  // async: don't block the agent's tool loop waiting on the drop; timeout: a hard backstop
  // so a stalled writer (slow/full disk, slow /mnt/c drvfs write) can never hang the agent
  // — the guarantee the old http hook's `timeout: 3` gave (AGENT_OBSERVABILITY §8).
  const hook = {
    type: "command",
    command: "node",
    args: ["-e", HOOK_WRITER, "claude"],
    async: true,
    timeout: 5,
  }
  const hooks: Record<string, unknown[]> = {}
  for (const e of EVENTS)
    hooks[e] = [TOOL_EVENTS.has(e) ? { matcher: "", hooks: [hook] } : { hooks: [hook] }]
  // The policy gate (docs/plan/done/PR4_POLICY_GATE.md): synchronous, since Claude waits for
  // its answer; it fails open on its own, the timeout is a backstop.
  if (gate)
    hooks.PreToolUse!.push({
      matcher: "",
      hooks: [{ type: "command", command: "node", args: [gate], timeout: 5 }],
    })
  return `${JSON.stringify({ hooks }, null, 2)}\n`
}

// tool_input keys that carry a file path, across the file-touching tools.
const FILE_TOOL_KEYS = ["file_path", "path", "notebook_path"] as const

/** One tool call's identity: its name + a hash of what it runs. An approval prompt carries no
 *  call id, but the same input (Codex adds a `description` to it, left out here), so this
 *  matches a PermissionRequest to its PreToolUse / PostToolUse. Bounded, content-free. */
export function toolCallKey(toolName: string, input: Record<string, unknown>): string {
  const { description, ...rest } = input
  void description
  const what = typeof rest.command === "string" ? rest.command : JSON.stringify(rest)
  return `${toolName}:${createHash("sha1")
    .update(what.slice(0, 64 * 1024))
    .digest("hex")
    .slice(0, 16)}`
}

/** Raw hook JSON (+ the pane id parsed from the drop file's name) → the normalised
 *  AgentEvent; null if the payload lacks the minimum (event name + session id). */
export function normalizeHookEvent(raw: unknown, paneId?: string): AgentEvent | null {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Record<string, unknown>
  if (typeof r.hook_event_name !== "string" || typeof r.session_id !== "string") return null
  const ti = (typeof r.tool_input === "object" && r.tool_input ? r.tool_input : {}) as Record<
    string,
    unknown
  >
  const filePath = FILE_TOOL_KEYS.map((k) => ti[k]).find((v) => typeof v === "string") as
    string | undefined
  const str = (v: unknown) => (typeof v === "string" ? v : undefined)
  const toolName = str(r.tool_name)
  return {
    agent: "claude",
    event: r.hook_event_name,
    sessionId: r.session_id,
    paneId: paneId || undefined,
    agentId: str(r.agent_id),
    agentType: str(r.agent_type),
    cwd: str(r.cwd),
    toolName,
    toolKey: toolName && r.tool_input !== undefined ? toolCallKey(toolName, ti) : undefined,
    filePath,
    command:
      r.hook_event_name === "PermissionRequest" && typeof ti.command === "string"
        ? (ti.command as string).slice(0, 8000)
        : undefined,
    message: str(r.message) ?? str(r.last_assistant_message),
    notificationType: str(r.notification_type),
    worktreePath: str(r.worktree_path),
    baseBranch: str(r.base_branch),
    transcriptPath: str(r.transcript_path),
    agentTranscriptPath: str(r.agent_transcript_path),
    source: str(r.source),
    reason: str(r.reason),
    permissionMode: str(r.permission_mode),
    toolUseId: str(r.tool_use_id),
    policy: policyOf(r),
  }
}

/** A PolicyDecision drop (the policy gate hook's): what it decided, by which rule. */
function policyOf(r: Record<string, unknown>): AgentEvent["policy"] {
  if (r.hook_event_name !== "PolicyDecision") return undefined
  const d = r.decision
  if ((d !== "allow" && d !== "ask" && d !== "block") || typeof r.rule !== "string")
    return undefined
  return {
    decision: d,
    rule: r.rule.slice(0, 200),
    source: typeof r.rule_source === "string" ? r.rule_source : undefined,
    project: typeof r.project === "string" ? r.project : undefined,
    summary: actionSummary(r.tool_input) || undefined,
  }
}

// Claude's tools that write files (by name: a read tool's path isn't work there).
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"])

/** Claude's hook JSON → an AgentEvent, plus where a finished edit / `cd <abs> &&` call worked. */
export function normalizeClaudeEvent(raw: unknown, paneId?: string): AgentEvent | null {
  const ev = normalizeHookEvent(raw, paneId)
  if (!ev || ev.event !== "PostToolUse") return ev
  const ti = (raw as { tool_input?: { command?: unknown } }).tool_input
  const worked = EDIT_TOOLS.has(ev.toolName ?? "")
    ? workedFolders([ev.filePath], ev.cwd)
    : ev.toolName === "Bash"
      ? workedFolders(
          [],
          ev.cwd,
          [cdPrefix(ti?.command)].filter((d) => d !== undefined),
        )
      : undefined
  return worked ? { ...ev, worked } : ev
}

// Claude session ids are UUIDs; permission modes are single words. Anything else never
// reaches a command line we type into a shell.
export const SAFE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SAFE_MODE = /^[A-Za-z]{1,32}$/

/** The resume command for an entry (null if its id can't be trusted). */
export function resumeCommand(e: LedgerEntry, allowBypass: boolean): string | null {
  if (!SAFE_ID.test(e.sessionId)) return null
  const mode = e.permissionMode
  const keepMode =
    mode &&
    SAFE_MODE.test(mode) &&
    mode !== "default" &&
    (mode !== "bypassPermissions" || allowBypass)
  return `claude --resume ${e.sessionId}${keepMode ? ` --permission-mode ${mode}` : ""}`
}

/** Claude's lead + resume rules: only `/clear` or a fork replaces a live lead. */
export const claudeSessionRules: SessionRules = {
  resumeCommand,
  cwdFits: cwdMatchesTranscript,
  isSwitch: (ev) => ev.source === "clear" || ev.source === "fork",
}

/** Routes `claude` through our hook settings while hexmap provides them (line arrays). */
export const claudeShell: AgentShell = {
  zsh: [
    "# Route `claude` through hexmap's scoped hook settings so the agents board can",
    "# observe its sessions/sub-agents. Only when hexmap provides the file; the user's",
    "# global ~/.claude config is untouched. (M6 — docs/architecture/features/AGENT_OBSERVABILITY.md)",
    'if [[ -o interactive && -n "${HEXMAP_CLAUDE_SETTINGS-}" ]]; then',
    // `function name`, not `name()`: a user alias of the same name would be expanded inside
    // `name() {` and fail the whole rc with a parse error.
    '  function claude { HEXMAP_AGENT=claude command claude --settings "$HEXMAP_CLAUDE_SETTINGS" "$@" }',
    "fi",
  ],
  bash: [
    "# Route `claude` through hexmap's scoped hook settings (agents board — M6).",
    'if [[ $- == *i* && -n "${HEXMAP_CLAUDE_SETTINGS-}" ]]; then',
    '  function claude { HEXMAP_AGENT=claude command claude --settings "$HEXMAP_CLAUDE_SETTINGS" "$@"; }',
    "fi",
  ],
  env: ["HEXMAP_CLAUDE_SETTINGS"],
  wslenv: ["HEXMAP_CLAUDE_SETTINGS/p"], // /p path-translates it for claude-in-WSL to read
}

/** One read of a transcript: its token totals and its MCP servers and skills. */
type Read = { tokens: TokenUsage; kit: Kit }
const foldRead = (a: Read, line: string): Read => {
  const tokens = addTokenLine(a.tokens, line)
  const kit = addClaudeKitLine(a.kit, line)
  return tokens === a.tokens && kit === a.kit ? a : { tokens, kit }
}

/** Copies the bundled policy gate beside the compiled rules (it reads `policy/compiled.json`
 *  next to itself); its path, or none (no bundle: tests, or Windows, where Claude runs in WSL). */
function installGate(cfgDir: string, bundle?: string): string | undefined {
  if (!bundle || process.platform === "win32") return undefined
  const to = path.join(cfgDir, "policy-gate.cjs")
  // (a newer build's gate reads a newer build's rules: left as it is)
  if (newerPolicyIn(cfgDir)) return fs.existsSync(to) ? to : undefined
  try {
    return copyOut(bundle, to)
  } catch {
    return undefined
  }
}

/** A Claude adapter: `install` writes the scoped hook settings, `env` points panes at them. */
export function createClaudeAdapter(): AgentAdapter {
  let settingsPath: string | null = null
  // Per-transcript totals across batches (tokens, MCP servers and skills: one read).
  const reads = new TranscriptFold<Read>(foldRead, { tokens: emptyUsage, kit: emptyKit })
  // (Windows runs Claude in WSL, whose config isn't the host's: the transcript alone there)
  const mcpConfig = process.platform === "win32" ? null : new ClaudeMcpConfig()
  const subs = new SubUses()
  const tickets = new Tickets()
  return {
    kind: "claude",
    install(cfgDir, files) {
      const p = path.join(cfgDir, "claude-hooks.json")
      fs.writeFileSync(p, buildHookSettings(installGate(cfgDir, files?.policyGate)))
      // Older Windows builds also wrote a WSL variant addressing the drop dir via /mnt/c.
      if (process.platform === "win32")
        fs.rmSync(path.join(cfgDir, "claude-hooks.wsl.json"), { force: true })
      settingsPath = p
    },
    env: (): Record<string, string> =>
      settingsPath ? { HEXMAP_CLAUDE_SETTINGS: settingsPath } : {},
    normalize: normalizeClaudeEvent,
    usage: (batch, resolve) => {
      for (const ev of batch) subs.root(ev.sessionId, ev.cwd)
      return tokenEventsForBatch(reads, batch, resolve, {
        tokens: (r) => r.tokens,
        // (a sub-agent's uses are its session's: its whole transcript, its own entry)
        sub: (r, ev) => ev.agentId && subs.put(ev.sessionId, ev.agentId, r.kit),
        toolbox: async (r, ev) => {
          return toToolbox(
            addUses(r.kit, subs.of(ev.sessionId)),
            await mcpConfig?.servers(subs.root(ev.sessionId, ev.cwd)),
          )
        },
        tickets,
      })
    },
    meta: { file: (ev) => ev.transcriptPath ?? null, reader: () => new TranscriptMeta() },
  }
}

export const claudeSpec: AgentSpec = {
  kind: "claude",
  shell: claudeShell,
  rules: claudeSessionRules,
  create: createClaudeAdapter,
}
