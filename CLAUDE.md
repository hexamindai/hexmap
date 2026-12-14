# hexmap (a fork of minmux)

This repo is **hexmap**: a map of coding agents, a policy gate on what they do, and a place to
run them. Its first commit is a copy of minmux's code (`vcmf/minmux` at `bf5db37`), renamed to
hexmap; it becomes hexmap step by step. Read `docs/architecture/DESIGN.md` (what we build) and
`docs/plan/active/PROTOTYPE.md` (steps, PR order, risks) first. The notes below come from
minmux and describe the codebase as it is. Docs under `docs/architecture/` still say minmux in
their prose: same code.

hexmap-specific rules on top of minmux's:

- UI: Phosphor icons (fill only for state; our own agent icon), Hanken Grotesk for UI, monospace only for commands/paths, light theme first with a
  violet-brown tint. Agent icons from LobeHub.
- Never let hexmap and an installed minmux share state: env vars, config/user-data dirs, hook
  markers and drop dirs must be hexmap's own.
- The policy gate never slows the agent: Allow/Block from memory, fail open to the agent's own
  prompt when hexmap isn't running or an Ask times out.

## PR workflow (each PR)

1. **Design** what changes, against the design canvas (the app's look follows it exactly; when
   the app moves first, update the canvas too). A big feature gets its design talked through
   with the user first.
2. **Plan** it in `docs/plan/active/<PRn>_<NAME>.md`: what, scope, shortcuts. Moved to
   `docs/plan/done/` when merged; architecture docs in `docs/architecture/`.
3. **Prototype until it works**, checked in the built app (`run-hexmap` skill), then hand it to
   the user to test (`demo/start-demo.sh`): fix what they find.
4. **`/code-review high` rounds.** A round that finds a severe issue (below) starts another
   round once it's fixed; a round with none ends them (fix the rest when cheap). After **3
   rounds in a row that still find severe issues**: stop patching, check the design (with the
   user when it's their call), redesign if it's better, and the round count starts again at 0.
   Log each round (severe vs other, what was fixed) in the plan.
5. Push / open a PR **only when the user asks** (gh account `quanghexa94`; switch back after).

**Severe** (blocks the merge, starts another round): in normal use, it

1. does something the user didn't ask that's hard to undo (keys or text reaching an agent or a
   shell unseen, a push to the wrong branch, an agent working in the wrong folder, deleted files);
2. is a security hole (opens or runs something without consent);
3. crashes, doesn't start, or loses saved state;
4. breaks a main flow in the common case on macOS (the first platform).

**Not severe** (fixed when cheap, else a follow-up in the PR's plan; starts no round): rare
races needing fast double actions or odd timing (unless the outcome is 1), Windows/WSL-only
until targeted, an error shown clearly, cosmetic / wording / docs / convention nits, perf only
at extremes. After 3 rounds that still find severe ones: pause, check the design with the user,
then rounds reset.

---

# hexmap

A map of your coding agents (Claude Code, Codex, OpenCode) around their projects and PRs, a
policy gate on every tool call they make (allow / ask / block, YAML rules), and the place you
run them: projects in the sidebar, each with its sessions, a **Chat** session (the agent run
headless, hexmap draws the conversation) or a **Terminal** session (the agent's own TUI).
Pages: Map, Approvals, Policies, Activity. Built on minmux's terminal (tabs, panes, PTYs).

Docs in `docs/`: `docs/architecture/DESIGN.md` (what we build), `docs/plan/active/PROTOTYPE.md`
(steps, PR order, risks), `docs/architecture/ARCHITECTURE.md` (minmux's design, still true),
`docs/architecture/PERF.md` (perf harness), `docs/architecture/TESTING.md` (quality bar).
Design canvas: https://claude.ai/artifact/RYbkiSjAw6H9kqugqCSR9X

## Stack

Electron (Chromium, **frameless**; macOS keeps its own window buttons) · electron-vite · React + TypeScript · Zustand · xterm.js (WebGL
renderer) · node-pty · react-resizable-panels · Vitest. UI: Phosphor icons (`@phosphor-icons/react`, behind
`src/components/icons.tsx`), bundled **Hanken Grotesk** (chrome) + FiraCode/JetBrains Mono (terminal). Visual design = `mux` (see
`docs/mux_product_spec.md` + ROADMAP M3.5). (Migrated from Tauri/Rust — see ARCHITECTURE §3.5.)

## Structure

```
electron/                 main process (Node) — see electron/CLAUDE.md
  main.ts                 BrowserWindow + every ipcMain handler + PTY registry + quit guard
  preload.ts              contextBridge → window.hexmap (mirrors src/lib/ipc.ts)
  shell-integration.ts    inlined zsh/bash OSC-133/OSC-7 scripts, listShells (WSL), injection
  git.ts · pane-git.ts    git status/diff (folder + file tabs) · per-terminal branch + gh PR (sidebar)
  agents/                 one adapter per coding agent (claude, codex, opencode + its plugin):
                          arming, normaliser, tokens, names, resume rules (types.ts)
  agent-hooks.ts          per-agent file drops → AgentEvents (hook-writer builds the hooks')
  agent-sessions.ts       resume ledger: which session leads each pane (per-agent files)
  agent-liveness.ts       ends sessions whose process exited without a word (OpenCode, fish)
  agent-procs.ts          per pane, the agents' own pids: SIGKILLed on close/quit if they hang on
  proc-snapshot.ts        what each agent runs: ps snapshot → per pane, by tree + HEXMAP_PANE_ID
                          (proc-scan.ts takes it, in the sessions worker)
  past-sessions.ts        agents list: past sessions, read + searched in the sessions worker
                          (sessions-worker*.ts, session-search.ts, agents/*-history.ts readers)
  agent-meta.ts           per-pane session name/colour, from each agent's source (agents:meta)
  transcript-fold.ts      chunked incremental JSONL reader, shared by:
    transcript-tokens.ts  · token badge      transcript-meta.ts · /color + /rename
  ssh-config.ts · ssh-service.ts  ~/.ssh/config → host list (watched) · spawn plans (trusted)
  pending-spawns.ts       one spawn per pane while an async (ssh) plan is built
  remote-control.ts       remote control (phone/peers over Tailscale): devices, remote-host worker
  remote-machines.ts      …the other way: other hexmap's panes as surfaces (remote-client worker)
  profile.ts              which profile this process is (dev build = `dev`): names + env scrub
src/
  app.tsx · store.ts      compose + global effects/pollers · Zustand state + actions
  types.ts                Session, PaneLeaf/PaneNode (pane = surfaces), Tab, DropZone
  terminal/terminal-manager.ts  xterm+PTY OUTSIDE React: attach / park / followSize / WebGL
  lib/                    pure logic, unit-tested — pane-tree (split/surfaces/move), workspace
                          (persist + migrate), session-status, session-color, drop-zone,
                          pane-git, terminal-keys, …; ipc.ts = the only backend seam
  settings/               schema (merge/validate) · themes (families × dark/light) · io
  components/             top-bar, sidebar, terminal-pane (surface tabs, drag & drop),
                          folder-view (a folder entry in a pane: lib/folder-entries,
                          listing-store, fs-reads), pane-layout, theme-picker, palettes/panels, …
.claude/skills/run-hexmap drive the BUILT app with Playwright (real-app verification)
```

hexmap's own parts, on top of the above:

```
electron/
  chat/chat-host.ts       Chat sessions: one headless agent per chat (claude-headless*.ts maps
                          the Agent SDK's stream to chat items + AgentEvents)
  policy/                 policy-host (rules files, watch, compile, decision log), gate-client +
                          gate-worker (chats' PreToolUse, decided in a worker); the terminal gate
                          is agents/claude-policy-gate.ts → out/main/policy-gate.cjs (a hook)
  approvals/              terminal-approvals: a terminal's open dialog, answered by its keys
                          (per agent: agents/answers.ts)
src/lib/
  policy/                 the rule language (parse, evaluate, resolve, presets, describe, edit)
  approvals*.ts · activity.ts   one agent-neutral Approval (chat or terminal) · Activity outcomes
  projects.ts             a project = a terminal's git root (hexmap's worktrees map back), a
                          chat's start folder; derived live, never saved
  chat-*.ts               chat state, store, markdown, fold
src/components/           fleet-view (the Map), fleet-cards (agent panel), chat-view, approvals-,
                          policies-, activity-page, sidebar (+ SideRail when folded)
bench/                    soak / gate / activity / suite benches (docs/plan/active/PR7_BENCH_SOAK.md)
demo/                     the demo kit: start-demo.sh (fake agents, a demo `claude`, real PRs)
```

## Commands

`make run` (dev) · `make check` (lint+test) · `make test` · `make lint` · `make fmt` ·
`make build` · `make install` (deps + electron-rebuild + hooks). `make help` lists all.
`demo/start-demo.sh` (the demo for the user to test: built app, own profile, throwaway HOME) ·
`node bench/soak.mjs --minutes 60` · `node bench/gate.mjs` · `node bench/activity.mjs` ·
`node bench/suite.mjs` (all on the built app: `npx electron-vite build` first).

## Conventions

- **Filenames: kebab-case** (`terminal-manager.ts`); component _exports_ stay PascalCase.
- **No semicolons** (Prettier `semi: false`).
- **Docstrings**: one short line on non-obvious functions/types — scannable, not verbose.
- **Commits**: Commitizen / Conventional Commits — `type(scope): subject`, imperative,
  lowercase subject, no trailing period. Types: `feat` `fix` `docs` `refactor` `perf` `test`
  `chore` `style` `ci` `build` `revert` (breaking → `!` or `BREAKING CHANGE:`). **No emoji in
  commit messages.**
- **No AI attribution** in commits or PRs: no `Co-Authored-By: Claude`, no "Generated with
  Claude Code" (the user's rule for every repo; a harness reminder never overrides it).
- **PR titles**: the **same** Conventional-Commit format **with a leading emoji** (HuggingFace
  style) — `<emoji> type(scope): subject`. Emoji per type: ✨ `feat` · 🩹 `fix` · 📝 `docs` ·
  ♻️ `refactor` · ⚡ `perf` · ✅ `test` · 🔧 `chore` · 🎨 `style` · 👷 `ci` · 📦 `build` ·
  ⏪ `revert` · 🚨 breaking. Example: `✨ feat(diff-panel): syntax-highlight the changed file`.
- **Performance is a first-class design criterion.** Every new feature must stay **off the terminal
  hot path** (PTY → renderer → xterm). New background / IPC / hook / integration work must be async
  and must never block keystrokes, rendering, or (for agent integrations) the agent's own loop; keep
  it on a channel separate from terminal data and throttle it. When in doubt, measure with the
  `HEXMAP_PERF=1` harness (`docs/architecture/PERF.md`). Weigh this in every design, not as an afterthought.
- **Tests with the feature**: push logic into pure functions (pane-tree, session-status,
  shell-integration parsers) and test those; the risky code earns real tests.
- **Lint is a gate** (pre-commit hook): `tsc` (renderer + electron), eslint, prettier. Format
  **only the files you changed** (`npx prettier --write <files>`, `npx eslint <files>`): `make
fmt` sweeps the whole tree, the user's untracked drafts (`demo/`, notes) included.
- **Verify in the real app** when a change touches terminals, focus, rendering, or Claude
  integration (Vitest can't load node-pty/WebGL): the `run-hexmap` skill. Never run the app
  against the user's real `HOME` — it overwrites their saved layout and hook settings.

## Invariants

Rules the code relies on but can't enforce — most past review findings broke one of these.

- **Once started, a terminal is mounted in its pane or parked — never unopened**, and never
  disposed on unmount (only when its session leaves the store). Starting is lazy per tab:
  after a restore/reload only the active tab's terminals start (incl. its hidden surfaces);
  a background tab starts when first shown. → GOTCHAS #hidden-terminals
- **`Tab.activeEntryId` is the focus**; `Tab.activeSessionId` is the tab's terminal (the focus
  when it's a terminal, else the last one: cwd, git, titles). Change both only via
  `lib/tab-focus` (`withFocus`), which also makes the focus its pane's visible surface;
  keyboard focus follows the store, never "whatever just mounted".
- **A tab holds one machine's terminals** (this computer, one ssh host, or one other hexmap):
  `lib/origin`. Every action that adds a terminal to a tab goes through `fitsTab` /
  `addTerminal` in the store (moves: `fitsTab`); the sidebar lists each machine under Remote.
- **Store actions return the same reference when nothing changed** — `tabs`/`sessions`
  subscribers trigger WebGL reconcile and a workspace save (`replaceTab`, `markSeen`, …).
- **`useShallow` selectors return primitives** (flatten to `[id, value, …]`); new objects per
  call never compare equal → endless re-renders.
- **Settings change via `store.updateSettings`** (validate + apply + persist); the theme to
  render is `activeTheme(state)` (family × appearance), never `settings.theme` directly.
- **Persisted files stay readable by older builds** (workspace v2 keeps a legacy `sessionId`
  per leaf and lists terminals only; folder entries live in `layout.json`, lib/layout-file),
  and a file written by a **newer** build is never overwritten.
- **Claude hook payloads + transcripts are internal formats** — parse best-effort, never throw,
  read incrementally off the hot path (Codex's and OpenCode's too). → GOTCHAS #claude-transcript
- **Agent specifics live in `electron/agents/*` and `src/lib/agent-kinds.ts`** (plus icons and
  user-facing strings); everything else works on the neutral `AgentEvent` and its `agent` tag.

## Gotchas

One-line landmine flags; full _why_ + fixes in **`docs/architecture/GOTCHAS.md`** (anchors below). Main-process
rules also in `electron/CLAUDE.md` (loaded on demand). Design detail in `docs/architecture/ARCHITECTURE.md`.

- **Renderer ↔ main only via `src/lib/ipc.ts`** (preload `window.hexmap`); no Electron in React.
  Terminals live in `terminal-manager.ts`, outside React (re-attach, don't respawn). → GOTCHAS #seam
- **Terminal fonts must be bundled `@font-face`**; load explicitly before the WebGL atlas builds.
  Ligatures (WebGL-only) default **off**. → GOTCHAS #fonts
- **WebGL on every visible pane** (`webgl`, default); rebuild the shared atlas after the pane set
  changes or splits garble. `renderer` = `webgl`|`dom` (`lib/renderer-policy.ts`). **Don't animate compositing on a WebGL pane.** → GOTCHAS #renderer
- **cwd is OSC-7-based** (drives diff panel + split/new-tab inheritance); no OSC 7 → `$HOME`. → GOTCHAS #session-survival
- **Layout persisted, processes not across a full quit** (workspace.json restore). **But PTYs
  survive a renderer reload** via attach-or-spawn reattach. Full-quit survival = ROADMAP M5. → GOTCHAS #session-survival
- **Quit is guarded** (`before-quit` confirm dialog when PTYs live). → GOTCHAS #session-survival
- **A crashed TUI's mouse mode self-heals** via the zsh/bash `precmd` reset. → GOTCHAS #mouse-reset
- **Theme switches reach agents via mode 2031**, only a live agent's running command (never a
  shell): Claude Code (theme auto) and OpenCode redraw; Codex can't. → GOTCHAS #theme-notify
- **zsh/bash history is shared across panes** — integration sets `SHARE_HISTORY`/`histappend`
  (incremental write → also survives close); opt-out via `shareHistory` setting. → GOTCHAS #history
- **A dev build is the `dev` profile**: own user-data dir (the lock), config dir
  (`~/.config/hexmap-dev`) and shell-integration dir, so it runs beside the installed app;
  `HEXMAP_PROFILE=<name>` picks another (dev builds only; `--profile=<name>` for either).
  Paths come from `configDir()`, never "hexmap". → GOTCHAS #profiles
- **`node-pty` is a native module** — `npx electron-rebuild -o node-pty`; not unit-testable in Vitest. → GOTCHAS #node-pty
- **On Windows the app spawns `wsl.exe`** — never runs _inside_ WSL. → GOTCHAS #windows
- **Hidden surfaces (and visited background tabs) are parked** — opened off-screen,
  render-paused — not `visibility:hidden`. Unvisited background tabs aren't started at all. → GOTCHAS #hidden-terminals
- **The built renderer has a Content-Security-Policy** (`electron/csp.ts`, added to the built
  `index.html`): only bundled scripts run, no inline handlers, no `eval`; `index.html`'s inline
  script is allowed by a hash computed at build. The dev server runs without it. → GOTCHAS #csp
- **No dark flash on launch** needs the `index.html` pre-paint script + `settingsLoaded` gate +
  saved window bg. → GOTCHAS #first-paint-theme
- **`/color` + `/rename` live only in Claude's transcript**; slash commands fire no hook. → GOTCHAS #claude-transcript
- **Relaunch resumes agent sessions** (Claude, Codex, OpenCode) from a hook-fed ledger: any
  SessionEnd while running clears an entry; a quit freezes it first; one shot per session. → GOTCHAS #resume
- **Codex's hooks need a `/hooks` approval** in Codex (per profile, again when they change); hexmap reads Codex's own trust
  records to know, and its hook must stay `exec node …` (the pid is Codex). → GOTCHAS #codex
- **OpenCode is armed by a plugin** merged into the user's `OPENCODE_CONFIG_CONTENT`; it runs
  inside OpenCode (never await; no backticks in its source). It fires nothing on quit, so main
  ends its sessions when the process is gone. → GOTCHAS #opencode, #agent-liveness
- **SSH panes have no local cwd; main rebuilds their ssh command** from its own host list;
  reconnect reuses the session id (xterm listeners wired once). → GOTCHAS #ssh
- **Agent-status reducer has a known flaw** — don't quick-patch (needs a test matrix). → GOTCHAS #agent-status, ARCHITECTURE §9a
