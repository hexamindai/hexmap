// What the UI says and types for each coding agent: names, commands, worktree layouts.
// The renderer side of the agent registry (main's is electron/agents); pure data.

import type { AgentKind } from "./agent-graph"
import { posixQuote } from "./shell-quote"

export interface AgentKindInfo {
  label: string // "Claude"
  command: string // what starts it in a shell (and the binary the new-tab menu looks for)
  installPaths?: string[] // where else it may be installed, off PATH (relative to home)
  resumePicker: string // opens the agent's own session picker
  resumePickerLabel?: string // its button, when that isn't a picker of its own ("Pick a session…")
  resumeWith: string // what goes before a session id to resume it (`claude --resume <id>`)
  headless?: true // can run as a headless chat session (lib/chat-session; main's driver)
  policyGate?: true // hexmap's policy rules are checked before its tool calls
  asksUser?: string[] // its tools that only ask the user: never the gate's to answer
  worktreeMarkers: string[] // path parts of worktrees the agent lays out inside a repo
  windows?: false // not integrated on Windows (nor its WSL panes) yet
  confirmsOnPrompt?: true // its session starts (and so a resume confirms) with the first message
  promptArg?: true // takes a first message as its command's argument (`claude 'fix it'`)
  hookApproval?: true // hexmap's hooks need the user's approval in the agent (Codex)
  history?: true // the Sessions tab lists its sessions (a reader in electron/agents/history-index)
  color?: { dark: string; light: string } // its icon's colour (none: the text colour)
  // Its context window when it doesn't report one: the usual size, and the large one a context
  // past the usual must be in (a guess, shown as one)
  window?: { usual: number; large: number }
  modelPrefix?: string // its model ids' vendor prefix, dropped when shown short
  subagentType?: string // the type it runs a sub-agent call as when the call names none
}

export const AGENT_KINDS: Record<AgentKind, AgentKindInfo> = {
  claude: {
    policyGate: true,
    asksUser: ["AskUserQuestion", "ExitPlanMode"],
    label: "Claude",
    command: "claude",
    promptArg: true,
    // The old local installer: a shell alias to this file, not a PATH entry.
    installPaths: [".claude/local/claude"],
    resumePicker: "claude --resume",
    resumeWith: "--resume",
    headless: true,
    worktreeMarkers: ["/.claude/worktrees/"],
    window: { usual: 200_000, large: 1_000_000 },
    modelPrefix: "claude-",
    subagentType: "general-purpose",
    history: true,
    color: { dark: "#d97757", light: "#c15f3c" }, // terracotta
  },
  codex: {
    label: "Codex",
    command: "codex",
    promptArg: true,
    resumePicker: "codex resume",
    resumeWith: "resume",
    worktreeMarkers: [],
    windows: false, // hook quoting there is unverified (MULTI_AGENT.md S1-e)
    confirmsOnPrompt: true, // SessionStart fires with the first prompt (S1-f)
    hookApproval: true, // its hooks run once the user trusts them (/hooks)
    history: true,
    color: { dark: "#6aa2f8", light: "#2f6bd0" },
  },
  opencode: {
    label: "OpenCode",
    command: "opencode",
    resumePicker: "opencode",
    resumeWith: "--session",
    resumePickerLabel: "Open OpenCode (/sessions)", // no CLI picker: /sessions in the TUI
    // At latest: its plugin starts a resumed session at once, else with its first prompt.
    confirmsOnPrompt: true,
    worktreeMarkers: [],
    windows: false, // its plugin's file: URL and WSL forwarding are unverified there
    history: true,
  },
}

/** Agents hexmap integrates today (settings switches, the empty board's hint), in order. */
export const AVAILABLE_AGENTS: AgentKind[] = ["claude", "codex", "opencode"]

/** The agents integrated on this platform (`process.platform`-style; "" = not known yet, so
 *  only the agents integrated everywhere). */
export const agentsOn = (platform: string): AgentKind[] =>
  AVAILABLE_AGENTS.filter(
    (k) => (platform !== "win32" && platform !== "") || AGENT_KINDS[k].windows !== false,
  )

/** An agent's icon colour for this scheme (undefined: the text colour). */
export const agentColor = (kind: AgentKind, scheme: "dark" | "light"): string | undefined =>
  AGENT_KINDS[kind].color?.[scheme]

/** An agent found on this machine; `path` only when it's off PATH (type that instead). */
export interface InstalledAgent {
  kind: AgentKind
  path?: string
}

/** What the new-tab menu types to start an installed agent (an odd path quoted, POSIX-style). */
export const launchCommand = (a: InstalledAgent): string =>
  !a.path ? AGENT_KINDS[a.kind].command : /^[\w./+-]+$/.test(a.path) ? a.path : posixQuote(a.path)

/** The UI info for an agent (absent = Claude). */
export const agentInfo = (kind?: AgentKind): AgentKindInfo => AGENT_KINDS[kind ?? "claude"]

/** What a tool call does, by the name each agent gives it (the chat view folds and words them). */
export type ToolKind = "read" | "search" | "edit" | "shell" | "fetch" | "other"

// Claude's names (PascalCase), Codex's and OpenCode's (lowercase / snake_case).
const TOOL_KINDS: Record<string, ToolKind> = {
  Read: "read",
  LS: "read",
  NotebookRead: "read",
  read: "read",
  view: "read",
  list: "read",
  Grep: "search",
  Glob: "search",
  grep: "search",
  glob: "search",
  Edit: "edit",
  MultiEdit: "edit",
  Write: "edit",
  NotebookEdit: "edit",
  edit: "edit",
  write: "edit",
  patch: "edit",
  apply_patch: "edit",
  Bash: "shell",
  bash: "shell",
  shell: "shell",
  exec_command: "shell",
  WebFetch: "fetch",
  WebSearch: "fetch",
  webfetch: "fetch",
}

export const toolKind = (name: string): ToolKind => TOOL_KINDS[name] ?? "other"

/** The agent a new session starts with: the first in AGENT_KINDS that's installed here. */
export const defaultAgent = (installed: { kind: AgentKind }[]): AgentKind | undefined =>
  (Object.keys(AGENT_KINDS) as AgentKind[]).find((k) => installed.some((a) => a.kind === k))

// Claude's idle reminder ("waiting for your input") and auth_success ask nothing: the agent is
// at its prompt. The same rules as electron/agents/dialogs.ts (isIdleNotification / isQuiet…).
const IDLE_NOTICE = /waiting for your input/i

/** Tools whose call shows a question with options (Claude, Codex, OpenCode). */
export const QUESTION_TOOLS = new Set(["AskUserQuestion", "request_user_input", "question"])

// (Claude's plan approval is a dialog too, though not a question with typed options)
/** Tools whose call waits on the user in the agent's terminal. */
const ASKING_TOOLS = new Set([...QUESTION_TOOLS, "ExitPlanMode"])

// (a question tool's call fires only PreToolUse, so the agent reads "working" while it asks)
/** An agent asking something (a permission, a question), not just idle at its prompt. */
export function asksSomething(node: {
  status: string
  waitingFor?: string
  currentTool?: string
  notified?: { type?: string; message?: string }
}): boolean {
  if (node.currentTool && ASKING_TOOLS.has(node.currentTool)) return true
  if (node.status !== "waiting") return false
  if (node.waitingFor) return true // an approval prompt (PermissionRequest)
  const n = node.notified
  if (!n) return true // (waiting with no kind known: the safe side)
  if (n.type === "idle_prompt" || n.type === "auth_success") return false
  return !(!n.type && IDLE_NOTICE.test(n.message ?? ""))
}

// (Claude Code 2.1, Codex 0.167, OpenCode: real captures, src/lib/tui-dialog.test.ts; the
// neutral reader is src/lib/tui-dialog.ts)
/** How the agents' terminal screens read. */
export const AGENT_SCREENS = {
  // a dialog's numbered option, maybe under the cursor: "❯ 1. Yes", "› 3. No, and tell Codex …"
  option: /^\s*(?:[❯›>▶▸]\s*)?([1-9])\.\s+(.+?)\s*$/,
  // the selection cursor on an unnumbered choice (Claude's, Codex's, OpenCode's glyphs)
  cursor: /^\s*[❯›▶▸]\s+\S/,
  // a selection dialog's key hints, its last line: Claude's "Enter to confirm · Esc to cancel",
  // "Enter to select · …", "Esc to cancel · Tab to amend"; Codex's "enter confirm · esc skip",
  // "Press enter to confirm or esc to cancel"; OpenCode's "⇆ select  enter confirm"
  dialogHints:
    /\b(?:enter(?: to)? (?:confirm|select|submit)|esc(?: to)? (?:cancel|exit|skip|go back))\b/i,
  // the hints that end only a choice (OpenCode puts its choices on that very line)
  pickHint: /\benter(?: to)? (?:confirm|select|submit)\b/i,
  // the agent at its prompt or working: Claude's "? for shortcuts" / "shift+tab to cycle" and
  // "esc to interrupt", Codex's "? for shortcuts", OpenCode's "esc interrupt … ctrl+p commands"
  // a permission prompt asks whether to go ahead and offers "Yes" first (Claude: "Do you want to
  // proceed?", "Do you want to make this edit…?"; Codex: "Would you like to run…?")
  permissionAsk: /^(Do you want|Would you like) /i,
  permissionYes: /^Yes\b/,
  // a message starting with this runs a shell command in Claude, Codex and OpenCode
  shellPrefix: "!",
  ready: /\?\s*for shortcuts|shift\+tab to cycle|\besc(?: to)? interrupt\b|ctrl\+p commands/i,
}
