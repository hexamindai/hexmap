# hexmap: prototype implementation plan

Status: draft (2026-12-07). Design: [DESIGN.md](../../architecture/DESIGN.md). Canvas:
https://claude.ai/artifact/RYbkiSjAw6H9kqugqCSR9X

## Status (2026-12-09)

| Step                               | State                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| 0 fork and rename                  | done                                                                                    |
| 1 spikes                           | gate latency measured for Claude (42 ms p95); Codex and OpenCode blocking: with step 11 |
| 2 reskin, 3 map as home            | done (#2, #3)                                                                           |
| 4 projects replace groups          | done (#3)                                                                               |
| 5 chat view                        | done as headless Chat sessions (#4), Claude                                             |
| 6 new session dialog               | done (Chat or Terminal)                                                                 |
| 7 gate, Allow and Block            | done for Claude (#5): YAML rules, PreToolUse in chats and terminals                     |
| 8 Ask, approvals, notifications    | Ask works (chat card, the TUI's prompt, Needs you); Approvals page next (PR 6)          |
| 9 Policies and Activity            | Policies done (#5); Activity next (PR 6)                                                |
| 10 sessions started outside hexmap | to design with the user first (a CLI: `hexmap register`…)                               |
| 11 Codex and OpenCode              | after PR 6, with every feature (gate, headless chat, approvals)                         |

The user's order: PR 5 (the canvas's session views) → PR 6 (Approvals and Activity, agent-neutral)
→ Codex and OpenCode → step 10, designed together.

## Approach: start as a fork of minmux

The prototype starts as a copy of minmux (MIT, `vcmf/minmux`, v0.1.76) and becomes hexmap
step by step: first a rename and a reskin, then the parts minmux doesn't have.

Why: about 58k lines of TypeScript (plus 253 test files) already do most of what hexmap needs.

| hexmap needs                                        | minmux has                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| terminals, splits, tabs, PTYs that survive a reload | `terminal-manager`, `pane-layout`, node-pty in main                                    |
| agent sessions, status, sub-agents, names, tokens   | `electron/agents/*`, `agent-hooks`, `agent-sessions`, `lib/session-status`             |
| the map                                             | Fleet view: `lib/fleet-layout`, `fleet-camera`, `fleet-places`, `pr-stacks`            |
| chat view of a session                              | remote control's chat readers (`agents/*-chat.ts`, `chat-log`), composer, `answers.ts` |
| PRs and branches                                    | `pane-git`, `gh` lookups                                                               |
| resume after relaunch                               | the resume ledger                                                                      |

What minmux doesn't have, and the prototype must add:

1. **A synchronous gate.** minmux's hooks only observe: each event is a file dropped by
   `node -e` and read later. Nothing waits for an answer.
2. **Sessions outside the app.** minmux arms only its own panes (the hook writes nothing
   without `MINMUX_PANE_ID`). hexmap also wants agents started elsewhere.
3. **Project-first navigation.** minmux's model is tabs → pane trees → surfaces. hexmap shows
   projects → sessions.
4. **A desktop chat view.** minmux's chat readers run in the remote-host worker for the phone,
   not in the desktop renderer.
5. **A background service.** In minmux everything lives in the Electron main process, so the
   app has to be running.

How the fork is made: the first commit is a copy of minmux's `main` at `bf5db37` (v0.1.76 plus
the README update), without minmux's history. A fix in minmux that hexmap also needs is ported
by hand (`git diff` in minmux, `git apply` here) while the files still look alike; after the
rewire (step 4) that stops being worth it.

## How each step is described

Each step has:

- **Goal**: what works when it's done.
- **From minmux**: what we reuse.
- **Prototype shortcut**: what we simplify to get there fast.
- **Final**: what the real product needs instead.
- **Distance**: how far the shortcut is from final. **S** = polish, days. **M** = a real piece
  of work, a week or two, no redesign. **L** = a redesign or a new component.
- **Risks**: likelihood / impact (L, M, H), with a mitigation.
- **Done when**: the check that closes the step.

Every step that touches terminals, focus, rendering or agent integration is checked in the real
app (minmux's `run-minmux` skill, renamed), with its own profile.

## Step 0: fork and rename

**Goal**: an app called hexmap that runs beside an installed minmux without either one
touching the other's state.

- From minmux: everything.
- Prototype shortcut: rename what can collide; leave internal names (`minmux` in identifiers,
  comments) for later.
- What must change:
  - `productName`, `appId`
  - user-data and config dirs (`configDir()`, `profile.ts`)
  - the shell-integration dir
  - env vars: `MINMUX_*` (15 names, such as `MINMUX_PANE_ID` and `MINMUX_AGENT_EVENTS`) become
    `HEXMAP_*`
  - hook markers and the drop dir
  - Codex hook definitions (Codex trusts them by hash)
  - the OpenCode plugin name
  - the update check and the release URLs
  - remote control: off and hidden (not in scope)
  - the legacy smterm migration: removed
- Final: internal names cleaned up; maybe a shared core package with minmux.
- **Distance: S**

| Risk                                                                                                                                                   | L / I | Mitigation                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A missed rename makes hexmap and minmux share a hook, a drop dir or a ledger: events land in the wrong app, resumes go wrong, the user's minmux breaks | M / H | grep gate in CI for `MINMUX_` and `minmux` in env, paths and hook strings; a real-app test with both apps running and an agent in each |
| Codex re-asks `/hooks` approval for the renamed hooks                                                                                                  | H / L | expected; say so in the connect flow                                                                                                   |
| minmux fixes after `bf5db37` are missed                                                                                                                | M / L | check minmux's changelog before each hexmap PR; port by hand while files still match                                                   |
| License and attribution                                                                                                                                | L / M | keep minmux's MIT notice and copyright in LICENSE                                                                                      |

**Done when**: hexmap and minmux run side by side, each with a Claude session, and each sees
only its own.

## Step 1: spikes (before building on assumptions)

Three short experiments. Their answers change later steps.

1. **Gate latency.** Each hook in minmux is a fresh `node -e`, and Node takes tens of ms just to
   start, on every tool call. Measure p50/p95 for a blocking `PreToolUse` round trip with:
   - (a) `node -e` plus a Unix socket;
   - (b) a request file and a reply file (works across the WSL boundary, which is why minmux
     dropped loopback HTTP);
   - (c) a small compiled client;
   - (d) the agent's own HTTP hook type, if one exists.

   Target: under 50 ms p95 added to a tool call.

2. **Blocking semantics per agent.**
   - Claude: `PreToolUse` allow / deny / ask output, `PermissionRequest`, and the longest hook
     `timeout` (this sets how long Ask can hold).
   - Codex: which hook events can block, and what output they expect.
   - OpenCode: `tool.execute.before` (throw to block) and `permission.ask`.
3. **Chat in the desktop renderer.** Run minmux's Claude chat reader off the main thread
   (worker), feed one desktop panel, and measure CPU while a session works.

- **Distance**: n/a (throwaway code). Findings go into DESIGN.md.

| Risk                                                  | L / I | Mitigation                                                                                                  |
| ----------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------- |
| No client meets 50 ms                                 | M / H | fall back to: gate only selected tools (Bash, Write, Edit, web), allow everything else without a round trip |
| Codex or OpenCode can't block, or only some tools     | M / M | ship the gate for Claude first; show "watch only" for the others                                            |
| Claude's hook timeout is too short for a human answer | M / M | Ask hands over to Claude's own prompt at the timeout (already the design)                                   |

## Step 2: reskin

**Goal**: minmux looks like the canvas: light theme first, violet-brown tint, Hanken Grotesk
for the interface (Inter until PR 11), Phosphor icons (fill only for state), rounded nested hexagons, agent icons from LobeHub.

- From minmux: settings schema and themes (`settings/themes`), `activeTheme`, the pre-paint
  script.
- Prototype shortcut:
  - a new theme family as the default;
  - icons: Phosphor again (Lucide for a while, back on 2026-12-09 for its fill weights);
  - chrome font: Geist Mono → Inter (→ Hanken Grotesk in PR 11);
  - terminal fonts unchanged;
  - dark mode: minmux's dark theme, retinted.
- Final: design tokens shared by every component, a dark theme designed on its own, a check
  that every text pair meets AA contrast.
- **Distance: M**

| Risk                                                                                             | L / I | Mitigation                                                                                 |
| ------------------------------------------------------------------------------------------------ | ----- | ------------------------------------------------------------------------------------------ |
| Styles are spread across many components; a reskin by search and replace leaves odd spots        | H / L | token pass first (CSS variables), then components; screenshot every screen with run-minmux |
| Theme flashes on launch (minmux needed a pre-paint script, a gate and a saved window background) | M / L | keep that mechanism, change only the values                                                |
| Proportional fonts in the chrome break layouts that assumed monospace widths                     | M / L | fix as found; tabs and sidebar first                                                       |

## Step 3: map as home

**Goal**: the Map screen (hexagon tiles for projects) and the Project map, built on minmux's
Fleet view.

- From minmux: Fleet view tab, model, layout, camera, motion, stacked PRs, side panel.
- Prototype shortcut:
  - Fleet stays a view tab, opened at launch;
  - the overview's circles become hexagon tiles;
  - the open repo keeps minmux's radial layout, restyled (rounded cards, words for statuses).
- Final:
  - Map as a real home screen (not a tab);
  - list view and filters;
  - projects with no live session.
- **Distance: M**

| Risk                                                                     | L / I | Mitigation                                                                               |
| ------------------------------------------------------------------------ | ----- | ---------------------------------------------------------------------------------------- |
| Fleet shows only repos with a live session; an empty Map on first launch | H / M | add an empty state with "Add a project folder" and "Start a session"                     |
| The graph loop costs CPU when shown all day as home                      | M / M | it already stops when nothing moves; measure with the perf harness while idle on the Map |
| Mainstream users find the radial graph confusing                         | M / M | test with 3 people early; the List view is the fallback                                  |

## Step 4: projects replace groups (the rewire)

**Goal**: the sidebar from the canvas. Map, Approvals, Policies and Activity at the top, then
projects that expand to their sessions (agent chats and terminals), with a status per row.

In minmux the sidebar's unit is the **group**: one per tab, each holding a pane tree of
sessions (the agents panel groups the same way). hexmap rewires that unit: the top level
becomes the **project**, and minmux's groups live inside a project as optional sub-groups.

```
minmux:  group (tab) → panes → sessions
hexmap:  project → [group (tab)] → sessions      (a project with one group shows its sessions directly)
```

- From minmux: sidebar tree, `lib/agents-list` grouping, tabs and pane trees, `lib/origin`
  (the "a tab holds one machine" rule is the pattern for "a tab holds one project"),
  `pane-git` (repo root of a session's cwd).
- Prototype shortcut:
  - each tab gets a `projectId`, set when it's created (git root of its first session's cwd,
    or the folder with no repo);
  - every action that adds a terminal to a tab checks it fits the tab's project, the same way
    `fitsTab` / `addTerminal` check the machine today;
  - the sidebar and the agents list group by project, then by tab;
  - a project with one tab shows its sessions directly;
  - new sessions open in a new tab of their project.
- Final:
  - projects persisted as their own records (added folders with no session, settings per
    project, a project's policy);
  - groups inside a project named and reordered by the user;
  - moving a session between projects.
- **Distance: M.** The shape stays the same (tabs and pane trees under a new top level), so
  it's a rewire, not a new model.

| Risk                                                                                                                         | L / I | Mitigation                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------- |
| A session `cd`s into another repo, so its tab's project and its cwd disagree                                                 | M / L | the project is fixed on the tab at creation (like its machine); the session row shows its current folder when it differs      |
| Breaking minmux invariants (`withFocus`, same reference when nothing changed, `useShallow` selectors that return primitives) | M / H | `projectId` follows the `origin` pattern; grouping is a pure function with tests; keep minmux's sidebar and store tests green |
| Persisted workspace files: older layouts have tabs with no project                                                           | H / L | migrate on load (derive from the first session's cwd); never overwrite a file from a newer build (minmux invariant)           |
| A tab mixing two projects after a drag and drop                                                                              | M / M | drops across projects move the session into a new tab of its project, or are refused, the same rule as across machines        |

## Step 5: chat view on the desktop

**Goal**: an agent session opens in Chat (conversation, folded tool calls, inline approval,
composer) and switches to Terminal with one toggle. Claude first.

- From minmux:
  - chat readers, `chat-log`, `lib/chat-markdown`;
  - the remote-control composer rules: refuse while a dialog waits, acks;
  - `answers.ts` to answer TUI dialogs by typing keys.
- Prototype shortcut:
  - Claude only;
  - the transcript is read in a worker and items are pushed on a channel separate from terminal
    data;
  - the composer types into the PTY when the agent is idle or at its prompt, and is disabled
    otherwise;
  - no attachments or images;
  - the right panel shows changed files from `git diff --stat`.
- Final:
  - Codex and OpenCode readers wired the same way;
  - attachments and images;
  - streaming partial replies;
  - slash commands from the composer;
  - a proper diff review.
- **Distance: M**

| Risk                                                                                        | L / I | Mitigation                                                                                                       |
| ------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------- |
| Transcripts are internal formats and change between agent versions                          | H / M | parse best-effort, never throw (minmux invariant); a version note per reader; "Open in Terminal" is always there |
| Typing into a TUI at the wrong moment (mid-turn, in a dialog) sends text to the wrong place | M / H | the same guard remote control uses: send only at the prompt, show why the composer is disabled                   |
| Chat lags the terminal (transcript written after the TUI draws)                             | M / L | read on each hook event; show "working…" from hook status meanwhile                                              |
| Extra CPU while several chats are open                                                      | M / M | read only chats on screen; a worker; the perf harness                                                            |

## Step 6: new session dialog

**Goal**: start Claude, Codex, OpenCode or a plain terminal in a project, as chat or terminal,
in its own worktree or the project folder, with a first message.

- From minmux: new tab and split with cwd, agent arming per pane, `pending-spawns`.
- Prototype shortcut:
  - worktree = `git worktree add` under the project's `.hexmap/worktrees/<branch>`;
  - the first message is passed as the agent's start argument where supported, otherwise typed
    once the TUI is ready;
  - no cleanup UI.
- Final:
  - worktree lifecycle (list, clean up when merged, disk usage);
  - setup scripts (install deps in a new worktree);
  - templates.
- **Distance: M**

| Risk                                                             | L / I | Mitigation                                                                                |
| ---------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------- |
| Worktrees pile up and fill the disk (node_modules per worktree)  | H / M | list them in the project's side panel with size; cleanup comes before any first user test |
| A fresh worktree has no deps, so the agent's first command fails | H / L | note in the dialog; setup script in Final                                                 |
| Typing the first message before the TUI is ready loses it        | M / L | wait for the agent's SessionStart hook, then type                                         |

## Step 7: gate, Allow and Block (Claude)

**Goal**: every tool call of a Claude session started in hexmap is checked against rules;
Allow and Block are answered from memory; each decision is logged.

- From minmux: hook writer and arming (rewritten as a blocking client, per spike 1),
  `agents/claude` normaliser.
- Prototype shortcut:
  - the Electron main process is the policy server (no separate service yet);
  - rules in `policies.yaml`, as presets plus switches;
  - matching on tool name plus patterns on the command and the path (rough shell splitting:
    `&&`, `;`, `|`, `sudo`, `bash -c`);
  - activity log as daily JSONL.
- Final:
  - a separate service (`hexmapd`) so the gate works with the window closed;
  - a real shell parser;
  - path canonicalisation (symlinks, `..`, `~`, env vars);
  - per-agent tool semantics;
  - signed or locked policy files;
  - a large test corpus of commands.
- **Distance: L**

| Risk                                                                                                                                                            | L / I | Mitigation                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Rules are bypassable** (aliases, scripts written then run, `python -c`, encoded commands, a tool the classifier doesn't know): users read "Blocked" as "safe" | H / H | say plainly in the UI and docs that the gate is a guardrail, not a sandbox; Block on unknown shapes in Strict; a growing corpus of bypass tests in `policy/` |
| Latency on every tool call slows the agent                                                                                                                      | M / H | spike 1 numbers; answer from memory; write the log after replying; perf test in CI                                                                           |
| hexmap not running means no gate                                                                                                                                | H / M | fail open to the agent's own prompt (design), lock-marked rules fail closed; a "gate off" warning in the menu bar later                                      |
| A crash in the gate blocks the agent                                                                                                                            | L / H | the client always exits 0 with no decision on any error or timeout                                                                                           |
| A rule mistake blocks normal work (tests, builds)                                                                                                               | M / M | presets tested on real sessions; "Test an action" box; one-click "allow once" from Activity                                                                  |

## Step 8: Ask, approvals and notifications

**Goal**: rules can Ask. The request shows in Approvals, in the chat, above the terminal and as
a system notification. Allow once, Always (writes a rule), Deny with a note.

- From minmux: notifications, attention ("needs you") plumbing, the agents panel.
- Prototype shortcut:
  - the hook holds until an answer or the timeout (from spike 2), then gives no decision, so
    Claude shows its own prompt;
  - "Always" writes a project-scoped rule with the exact command.
- Final:
  - answering from the phone (minmux's remote control);
  - "Always" generalises safely (a pattern, shown before saving);
  - batching similar asks.
- **Distance: M**

| Risk                                                                          | L / I | Mitigation                                                                           |
| ----------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------ |
| Two places to answer (hexmap and the TUI's own prompt after the timeout) race | M / M | after the timeout the request card says "answer in the terminal" and turns read-only |
| Approval fatigue: users click Allow on everything                             | H / M | Balanced asks rarely; Activity shows what was asked; "Always" is one click           |
| A note sent with Deny is ignored or misread by the agent                      | M / L | it goes in the hook's reason field; test what each agent does with it                |

## Step 9: Policies and Activity screens

**Goal**: the Policies screen (presets, rule switches, test box) and Activity (filters, export).

- From minmux: settings UI patterns, the settings file with validation.
- Prototype shortcut: the rule list edits `policies.yaml`; there's no rule builder ("Add rule"
  opens the file); Activity reads the JSONL of the last 7 days.
- Final: a rule builder in plain sentences, per-project policies, search over 30 days.
- **Distance: M**

| Risk                                                      | L / I | Mitigation                                                                    |
| --------------------------------------------------------- | ----- | ----------------------------------------------------------------------------- |
| A hand-edited YAML breaks the gate                        | M / H | validate on load, keep the last good version, show the error on Policies      |
| The activity log grows large and holds sensitive commands | M / M | 30-day rotation, local only, no file contents logged, only commands and paths |

## Step 10: sessions started outside hexmap

**Goal**: Claude sessions started in any terminal show in hexmap (map, sidebar, chat
read-only) and go through the gate.

- From minmux: adapters, transcript readers, Codex trust-record reading.
- Prototype shortcut: "Connect Claude Code" adds hexmap's hooks to `~/.claude/settings.json`
  with a marker and a backup; "Disconnect" removes them.
- Final:
  - Codex and OpenCode user-level arming;
  - a repair on drift (the user edits the file, the agent updates its schema);
  - managed policy settings for teams.
- **Distance: M**

| Risk                                                                                 | L / I | Mitigation                                                                                                   |
| ------------------------------------------------------------------------------------ | ----- | ------------------------------------------------------------------------------------------------------------ |
| Editing the user's agent config is invasive; a bad write breaks their agent          | M / H | backup, atomic write, minimal JSON merge, a diff shown before Connect, tested uninstall                      |
| Double events in sessions hexmap started (pane hooks and user-level hooks both fire) | H / M | the user-level hook exits at once when `HEXMAP_PANE_ID` is set                                               |
| Interaction with minmux panes (both apps' hooks in one session)                      | M / M | covered by the step 0 side-by-side test; hexmap's user-level hook observes and gates, minmux's only observes |

## Step 11: Codex and OpenCode in the gate

**Goal**: the same gate for Codex and OpenCode, as far as spike 2 showed it's possible.

- Prototype shortcut: whatever each agent can do (block only, or block and ask); the UI marks
  an agent "watch only" where it can't block.
- Final: full parity, or a documented gap per agent.
- **Distance: M** (depends on spike 2)

| Risk                                            | L / I | Mitigation                                                                     |
| ----------------------------------------------- | ----- | ------------------------------------------------------------------------------ |
| Agent updates change hook formats               | H / M | version checks; agent specifics stay in `electron/agents/*` (minmux invariant) |
| Codex's hook approval (`/hooks`) confuses users | H / L | a guided step in Connect, as minmux does                                       |

## Cross-cutting

### Prototype vs final, at a glance

| Area             | Prototype                                                                    | Final                                                                                  | Distance |
| ---------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------- |
| Process model    | Electron main is the gate server; app must run                               | separate `hexmapd` login service, UI as a client, sessions survive closing the window  | L        |
| Navigation model | project replaces minmux's group (tab); groups become sub-groups of a project | projects persisted as records, user-named groups, sessions movable between projects    | M        |
| Policy engine    | patterns on tool name, command, path                                         | shell parser, path canonicalisation, bypass corpus, signed policies                    | L        |
| Chat             | Claude, read from transcript, typed into PTY                                 | all agents, streaming, attachments                                                     | M        |
| Worktrees        | create only                                                                  | lifecycle, cleanup, setup scripts                                                      | M        |
| Look             | reskin of minmux                                                             | own design system, designed dark mode                                                  | M        |
| Platforms        | macOS (and Linux as minmux)                                                  | plus Windows/WSL (minmux's WSL support carries over, but the gate client needs it too) | M        |

### Things that stay true from minmux

Performance is a design criterion (nothing on the terminal hot path; hooks never slow the
agent). Agent payloads and transcripts are internal formats (parse best-effort, never throw).
Agent specifics live in `electron/agents/*`. Never run the app against the user's real HOME in
tests.

### Order, pull requests and checkpoints

Workspace first: everything in it already exists in minmux, so it's mostly a reskin and a
rewire. The policy layer comes after, and sessions started outside hexmap last.

| Order | Pull request                                                 | Steps                                                 | Notes                                                                                                                        |
| ----- | ------------------------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| base  | first commit: minmux `main` at `bf5db37`, no history (no PR) | fork                                                  | nothing to review, it's minmux as is                                                                                         |
| 1     | **Workspace reskin**                                         | 0 rename, 2 reskin, 3 map, 6 new session, 5 chat view | one commit per step; 5 last since it's the most new UI (minmux's chat lives in the phone's worker); split it off if it grows |
| 2     | **Projects replace groups**                                  | 4                                                     | the rewire; checkpoint with the user on look and feel                                                                        |
| 3     | **Headless chat (Claude)**                                   | 5, final                                              | the user's decision after PR 2: a Chat session runs headless, no TUI behind it (issue #1, `PR3_HEADLESS_CHAT.md`)            |
| 3b    | **Headless chat (Codex, OpenCode)**                          | 5, final                                              | `codex app-server`, `opencode serve`                                                                                         |
| 4     | **Policy layer**                                             | 1 spikes, 7 Allow and Block                           | spikes first in the branch, their numbers in the PR body; they decide the hook client                                        |
| 5     | **Asking you**                                               | 8                                                     | first full demo of the gate                                                                                                  |
| 6     | **Policies and Activity**                                    | 9                                                     |                                                                                                                              |
| 7     | **Codex and OpenCode in the gate**                           | 11                                                    | depends on spike 2's findings                                                                                                |
| 8     | **Sessions outside hexmap**                                  | 10                                                    | last: it edits the user's agent config, a different kind of risk                                                             |

Until PR 8, the gate covers only sessions started in hexmap. That's enough for the prototype,
and it keeps the user's own agent config untouched until the end.
