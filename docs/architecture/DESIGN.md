# hexmap: design

Status: draft, prototype stage (2026-12-07).
Design canvas (mock-ups, clickable): https://claude.ai/artifact/RYbkiSjAw6H9kqugqCSR9X

## What it is

hexmap is a desktop app for people who run coding agents (Claude Code, Codex, OpenCode).
It does three things:

1. **A map.** Every project with an agent at work, and around each one its branches, pull
   requests and agent sessions, live. One glance answers "where is something waiting for me?"
2. **A policy gate.** Before an agent runs a command, edits a file or calls a tool, hexmap's
   hook checks it against your rules: allow it, block it, or ask you. Asking shows up as a card
   in hexmap and a system notification, so you can answer without finding the right terminal.

3. **A workspace.** Start a session from hexmap in any project: an agent (Claude Code, Codex,
   OpenCode) or a plain terminal. Each agent session reads as a **chat** or as its real
   **terminal UI**, and you switch between the two at any time. Projects in the sidebar
   expand to their chats and terminals.

Agents started elsewhere (a terminal, an IDE, minmux) show up too, through each agent's own hook
or plugin system: you see them on the map, read their chat and answer their approvals, but you
type to them in the window they run in.

## Who it's for, and how it differs from minmux

minmux is a terminal for power users: panes, shells, monospace everywhere, keyboard first.
hexmap takes minmux's Fleet graph and agent tracking and puts them in a product a team lead,
a PM or a developer who doesn't live in tmux can open and understand in a minute.

|                  | minmux                             | hexmap                                                     |
| ---------------- | ---------------------------------- | ---------------------------------------------------------- |
| Main surface     | terminal panes                     | sidebar of projects → chats and terminals; the map as home |
| An agent session | a terminal pane                    | a chat, or its terminal (one toggle)                       |
| Type             | monospace everywhere               | Hanken Grotesk (UI), monospace only for commands and paths |
| Default theme    | dark                               | light, dark available                                      |
| Words            | PR, ctx 113k, opus-5-5, SessionEnd | Pull request, "Needs you", "Working", model in a tooltip   |
| Agents armed     | only in panes minmux opens         | every session on the machine, once you connect an agent    |
| Hooks            | observe only (async file drops)    | observe **and** decide (synchronous gate)                  |
| Icons            | Phosphor, outline                  | Phosphor; fill only for state, our own agent icon          |

## Goals (prototype)

- Map overview: one tile per project with live agents, its counts and "needs you" state.
- Project map: the project in the centre, its pull requests and branches on an inner ring,
  agent sessions on the outer ring, sub-agents beyond. Click anything for a side panel.
- Approvals inbox: every "ask" decision waiting, oldest first, answerable in one click
  (Allow once, Always allow in this project, Deny with an optional note to the agent).
- Policies: rules written as plain sentences, three presets (Relaxed, Balanced, Strict), and a
  box to test a command against the rules before saving.
- Activity: a log of every gated action and the decision taken (by a rule or by a person).
- Zero-setup connect: one button per agent installs hexmap's hooks; one button removes them.
- Workspace: a sidebar with every project, each expanding to its sessions (agent chats and
  plain terminals) with their status; a New session dialog (agent or terminal, chat or
  terminal view, own worktree or the project folder, first message).
- Session view: Chat (the conversation, tool calls folded into one line each, approvals inline,
  a composer) and Terminal (the agent's own TUI), on the same running session; tabs for the
  sessions you have open, a terminal beside an agent in a split.

Not in the prototype: teams and shared policies (one machine, one person), remote machines,
cost tracking, a code editor (Review changes opens a diff, read-only).

## Concepts

| Concept   | Meaning                                                                    | Source                               |
| --------- | -------------------------------------------------------------------------- | ------------------------------------ |
| Project   | a git repository (folder name when there is no remote)                     | cwd of the session → `git rev-parse` |
| Work item | a pull request, or a branch with no PR                                     | `gh` (user's own auth), git          |
| Session   | one agent run (Claude, Codex, OpenCode), with a title                      | hook events + transcript             |
| Sub-agent | a session started by another session                                       | hook events                          |
| Action    | one tool call: run a command, edit / read a file, fetch a URL, an MCP tool | gate hook                            |
| Rule      | "when an action looks like X, then allow / ask / deny"                     | policies file                        |
| Decision  | the outcome for one action, with who decided (rule, person, timeout)       | daemon, activity log                 |

Session status, shown with colour **and** a shape or word (never colour alone):

- **Working** (green, moving dot on its edge)
- **Needs you** (amber): waiting for an approval or a question
- **Blocked** (red): a rule denied its last action and it stopped
- **Idle** (grey): finished its turn
- **Done** (grey, faded): session ended

## Screens

All mock-ups are on the design canvas.

### Sidebar (every screen)

One sidebar serves both jobs:

- top: hexmap, a **+** for a new session, search over chats and projects;
- control: Map · Approvals (count) · Policies · Activity;
- **Projects**: one row per project (a small rounded hexagon in its status colour, the name,
  its session count), in the nav icons' column. The hexagon is also the fold control: pointed
  at, it turns into a caret right; an open project shows a caret down (both in the status
  colour). Opening it shows its sessions: agent chats (agent icon, title,
  status dot) and terminals (terminal icon, command in monospace), then "New chat or
  terminal". Clicking the project name opens its project map; clicking a session opens it.
- bottom: connected agents at a glance, Settings.

Projects come from folders you add (the folder icon) and from any folder where a connected
agent starts a session. Order: needs you, working, then by last activity.

A project takes the place of minmux's **group** (one per tab). Groups still exist, inside a
project: a project can hold several groups (tabs, each with its panes), and a project with one
group shows its sessions directly under it.

### Session: Chat and Terminal

A **session** is one process in a terminal hexmap owns: an agent's TUI (`claude`, `codex`,
`opencode`) or a shell. Chat and Terminal are two views of the same agent session:

- **Chat** (default for agents): the conversation read from the agent's transcript, as
  minmux's remote control does (`electron/agents/*-chat.ts`). User messages as bubbles, the
  agent's replies as markdown, tool calls folded to one line each with their policy outcome
  (Read 3 files ✓, Edited validators.ts +8 −3, Blocked: read .env.local), sub-agents as one
  row, a pending approval as a card in the flow. The composer types the message into the
  agent's terminal; its chips show the agent and model and the active rule preset.
  A right panel: changed files (+/−, Review changes), the branch's pull request, rule counts.
- **Terminal**: the agent's own TUI in xterm.js, unmodified (everything the TUI can do, slash
  commands, its own dialogs). A pending approval shows as a bar above it. A shell can sit
  beside it in a split (the dev server next to the agent).
- **Tabs** across the top hold the sessions you have open, like a browser.
- A session started **outside hexmap** opens in Chat, read-only: approvals work (they go
  through the gate), typing doesn't, since hexmap doesn't own its terminal.

### New session

A dialog from the sidebar **+** or a project's "New chat or terminal": project, what to start
(Claude Code, Codex, OpenCode, or a plain Terminal), open as Chat or Terminal, where it works
(its own git worktree from the default branch, recommended, or the project folder on the current
branch), branch name, first message. The active rule preset is shown in the footer.

### Map (home)

Projects are **hexagon tiles** on a soft dotted canvas, in a honeycomb (the product name, and
it packs many projects without the ring of circles minmux uses). A tile shows the project
name, its owner, small agent avatars and a status line ("2 need you · 3 working"). Tiles with
something waiting get an amber ring; working ones a slow green pulse on the ring. A right
rail lists "Needs you" items across all projects, newest last, each with its project.

### Project map

Click a tile: it moves to the centre as a large hexagon; the other tiles shrink into a strip
on top (as minmux's "other repos" strip). Around it, the radial layout from minmux:

- inner ring: pull requests and branches, each a rounded card with a status chip
  (Ready, Checks failing, Conflicts, Draft) in words;
- outer ring: agent sessions in their work item's slice, a card with the agent's avatar,
  the session title ("Tighten address validation"), status, and time since last action;
- sub-agents: small pills beyond their parent.

Edges are soft curves; a working agent's edge carries a moving dot. The open graph turns very
slowly while the mouse is idle (minmux's ~20 min per turn), hover freezes, drag pins. The
camera (pan, zoom 40–200%, Home to centre) is minmux's `lib/fleet-camera` model.

The side panel for a selected session: status, project and branch, what it is doing now,
pending approval (if any) with the same buttons as the inbox, recent actions with their
decision icon, and a "Rules that matched" list linking to Policies.

### Approvals

A list on the left, the selected request on the right: the agent and project, the action in
plain words ("Run a command that deletes files") over the exact command in monospace, the
rule that asked and why, the agent's own explanation when the hook payload carries one, and
three buttons: **Allow once**, **Always allow in this project** (writes a rule, shown before
saving), **Deny** (with an optional note returned to the agent). Keyboard: A / D / ↑↓.

### Policies

A preset picker (Relaxed, Balanced, Strict) on top, then the rules as sentences grouped by
category (Commands, Files, Git, Network, Secrets, MCP tools). Each rule: an on/off switch,
its outcome chip (Allow / Ask / Block), scope (all agents or some; all projects or one), and
a hit count over 7 days. "Test an action" box: paste a command or a path, see which rule
decides and why.

### Activity

A timeline of decisions, filterable by project, agent and outcome. Each row: time, agent
avatar, action summary, outcome, decided by (rule name, you, or "timed out → agent asked").

## Visual language

- **Type**: Hanken Grotesk for UI (14 px body, 13 px secondary, 600 for titles), JetBrains Mono only
  for commands, paths and branch names.
- **Colour**: the light theme is tinted violet-brown (about 70% brown, 30% violet). Accent
  `#7A4E63` (text on light `#6A4255`, selected nav `#F3ECEE`); neutrals warmed toward the
  same hue: ground `#F7F4F3`, surfaces white, borders `#E7E0DE`, text `#1E1719` / `#574B4F`.
  Status: green `#16A34A`, amber `#D97706`, red `#DC2626`, grey `#786C6E`, each paired with
  a word or icon. Dark mode mirrors the tokens.
- **Shape**: 12 px radius cards, 1 px borders, soft shadows only on floating things
  (popovers, the selected card). Hexagons only for projects: rounded corners, drawn as three
  hexagons inside each other (outer ring in the status colour, a lighter middle ring, a white
  centre holding the text).
- **Agents**: each agent's own icon from [LobeHub icons](https://github.com/lobehub/lobe-icons)
  (`@lobehub/icons-static-svg`: `claudecode-color`, `codex-color`, `opencode`), in a small
  round badge.
- **Icons**: Phosphor (`@phosphor-icons/react`, behind `src/components/icons.tsx`), 16 px in
  lists, 18 px in the sidebar; Regular, Bold at 14 px and under. Fill only for state (the
  current page or project, Done, Blocked, Needs you), never on check, x, plus, carets or arrows.
  Our own: the agent icon (Calm robot), the project icon (Core hexagon) and the app icon (Tiles).
- **Words**: no jargon on the first level. "ctx 113k · opus-5-5" moves into a details
  tooltip; "needs input" becomes "Needs you"; hook names never appear.

## Architecture

```
 agent (claude / codex / opencode)
   │  observe hooks (async, fire and forget)      gate hook (sync, waits ≤ budget)
   ▼                                               ▼
 hexmapd (local daemon, Node + TS) ── unix socket / named pipe ──┐
   │  sessions, ledger, git/gh poller, policy engine, activity log│
   ▼                                                             │
 UI (React + Vite)  ◄── WebSocket on 127.0.0.1, token ───────────┘
```

- **hexmapd** runs in the background (login item). It must be up even when the window is
  closed, since the gate hook needs an answer. It owns all state; the UI is a client.
- **PTY host** in hexmapd (node-pty): sessions started from hexmap run there, so they survive
  closing the window and come back when it reopens (minmux keeps PTYs only across a renderer
  reload). Terminal bytes go to the UI on their own channel, apart from events and chat, and
  only for sessions on screen. The agent itself is armed the same way as minmux's panes
  (hooks with a session marker in the environment), plus the user-level hooks for sessions
  started elsewhere.
- **Chat feed**: per-agent transcript readers (minmux's `agents/*-chat.ts`, `chat-log`),
  read incrementally on each hook event, off the terminal path. Sending a message writes it to
  the PTY; answering a TUI dialog from the chat uses minmux's `answers.ts` (parse the dialog on
  screen, type the keys).
- **UI**: React + TypeScript + Zustand on Electron, the graph as DOM cards plus one canvas for
  edges (minmux's renderer choice: no graph library).
- **Prototype vs target.** The diagram is the target. The prototype is a fork of minmux
  ([PLAN.md](../plan/active/PROTOTYPE.md)): the Electron main process plays the part of hexmapd (PTY host, hook
  reader, policy server), so the gate only answers while the app runs and fails open
  otherwise. Splitting out `hexmapd` is a later step, listed with its distance in the plan.
- **Reused from minmux** (MIT, same authors): `electron/agents/*` adapters (event
  normalisation, transcripts, names, tokens), `transcript-fold`, `agent-liveness`,
  `pane-git` (branch + `gh` PR lookups), `lib/fleet-layout`, `lib/fleet-camera`,
  `lib/fleet-places`, `lib/pr-stacks`, and for the workspace `terminal-manager` (xterm
  attach/park), `shell-integration` (cwd via OSC 7), the chat readers, `answers.ts`,
  `agent-sessions` (resume ledger) and `pending-spawns`. The prototype starts as a fork of
  minmux (first commit: minmux `main` at `bf5db37`), so these come with it.

### Observe hooks

As in minmux: every hook event is written off the agent's path and the hook process exits at
once. Same normaliser to a neutral `AgentEvent`. hexmap arms user-level config (minmux arms
only its panes), so it sees every session on the machine.

### The gate

One synchronous hook per agent, on the event that fires before a tool runs:

| Agent       | Hook                                            | Can it decide?                                          |
| ----------- | ----------------------------------------------- | ------------------------------------------------------- |
| Claude Code | `PreToolUse` (and `PermissionRequest`)          | yes: `permissionDecision` allow / deny / ask + reason   |
| Codex       | its pre-tool hook                               | to verify: which events can block, and the output shape |
| OpenCode    | plugin `tool.execute.before` / `permission.ask` | to verify: throw to block, permission hook for ask      |

Flow for one action:

1. The hook sends the normalised action to hexmapd over the local socket.
2. The policy engine classifies the action (command parser for shell: `rm -rf`, `git push
--force`, `curl … | sh`, `sudo`, writes outside the project, reads of `.env` / keys) and
   evaluates rules. **Block beats Ask beats Allow** among the rules that match.
3. Allow or Block: answered at once (budget **< 50 ms p95**, measured).
4. Ask: the daemon shows the request in the UI and as a notification and holds the hook open
   until someone answers or the **ask timeout** (default 5 min) runs out.
5. On timeout, or when hexmapd is not running, the hook gives no decision and the agent falls
   back to its own permission prompt (**fail open to the agent's normal behaviour**). A rule
   marked _strict_ fails closed instead (Block on timeout or daemon down).

The gate never edits the agent's own permission settings, and "Always allow" writes a hexmap
rule, never the agent's allowlist.

### Connecting agents

Settings › Agents lists Claude Code, Codex, OpenCode with Connect / Disconnect. Connect writes
hexmap's hook entries into the agent's user-level config (with a marker and a backup), and
shows exactly what it added. Codex needs its `/hooks` approval: hexmap reads Codex's trust
records (as minmux does) and shows "Approve in Codex" until it's done. A session started
inside a minmux pane sees both tools' hooks; they don't conflict (minmux observes, hexmap
observes and gates).

### Storage

`~/.config/hexmap/`: `policies.yaml` (human-readable, hand-editable, validated on load),
`settings.json`, `activity/` (one JSONL per day, rotated after 30 days), `ledger.json`
(sessions). Nothing leaves the machine; GitHub calls go through the user's `gh`.

## Performance

The rule from minmux holds: nothing hexmap does may slow the agent's loop.

- Observe hooks: fire and forget, as minmux.
- Gate: allow/block decisions in memory, no disk or network on the decision path; activity
  is appended after the answer is sent. Measure p50/p95 hook round trip from the first build.
- UI: graph loop throttled (~15 fps) and stopped when nothing moves or the window is hidden.

## Repository layout

The prototype keeps minmux's layout (`electron/` main process, `src/` renderer, `docs/`), see
minmux's CLAUDE.md. New code goes where minmux would put it; the policy logic (classifier,
command splitting, rule order) is pure and lives in `src/lib/policy/` with the heaviest tests.
Splitting into packages (`daemon`, `hooks`, `policy`, `ui`, `desktop`) waits for `hexmapd`.

## Milestones

Step by step, with risks and prototype-vs-final distance per step: [PLAN.md](../plan/active/PROTOTYPE.md).

- **M0** design: this doc, the plan, the canvas.
- **M1** fork and rename, spikes (gate latency, blocking semantics, desktop chat).
- **M2** workspace: reskin, map as home, projects sidebar, chat view, new session.
- **M3** gate: Allow/Block, then Ask with approvals and notifications, Policies and Activity.
- **M4** sessions outside hexmap, Codex and OpenCode in the gate.
- **Later** `hexmapd` as its own service, session-first model, policy engine hardening.

## Open questions

1. ~~Packaging for M1~~: decided, Electron from day one as a fork of minmux (2026-12-07).
2. Codex and OpenCode: exact blocking semantics and output format of their pre-tool hooks.
3. Should a denied action tell the agent why (reason returned in the hook output)? Default
   yes, since the agent can then try another way.
4. Do we show sessions that started before hexmap connected (from transcripts on disk)?
5. Presets: what exactly goes in Balanced.
6. Chat view source: decided after PR 1's reviews (issue #1). A session's mode is chosen when
   it's created: a chat session runs the agent headless through its structured interface (Agent
   SDK / stream-json, `codex app-server`, `opencode serve`); a terminal session runs its TUI, with
   a read-only chat from its transcript. PR 1 ships the interim: a composer that types into the
   TUI, guarded by the screen and the hooks.
7. Order: workspace first (M2) then the gate (M3), as planned, or the gate right after the
   reskin? The plan allows either.
