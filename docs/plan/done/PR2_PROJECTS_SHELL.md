# PR 2: projects replace groups, and the app shell from the canvas

Step 4 of `PROTOTYPE.md`, plus the user's ask (2026-12-07) to bring the app as close as
possible to the design canvas (https://claude.ai/artifact/RYbkiSjAw6H9kqugqCSR9X). Approvals,
Policies, Activity and the radial project page stay with their own PRs (3 to 5).

## Gaps between the canvas and the app after PR 1

| Area     | Canvas                                                                                                                        | App after PR 1                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Shell    | no top bar, no status bar; brand, "+", search, nav and footer in the sidebar; session tabs at the top of the main area        | minmux's top bar (tabs, search, icons) and status bar                |
| Sidebar  | Projects tree: project (status ring, count) → its chats and terminals (agent icon, title, status dot), "New chat or terminal" | minmux's Sessions list by tab, each pane with shell badge and folder |
| Map page | title + counts, filter chips, Map/List switch, the honeycomb in a dotted card, a "Needs you" column                           | Graph/Inventory switch, honeycomb, a Repos column                    |
| Tiles    | name, "owner · N pull requests", agent icons, "1 needs you" and "2 working" lines                                             | name, "no pull request", one icon, one status line                   |
| Session  | header: title, agent · project · branch · age, Chat/Terminal switch, ⋯ menu                                                   | minmux's pane header (shell badge, split and close icons)            |
| Chat     | user bubble, tool calls as cards with their result, composer with agent and rules chips, a right panel (changes, PR, session) | bubbles and plain tool lines, a bare composer, no panel              |

## Scope

1. **Projects** (pure `lib/projects.ts`): a terminal's project is its git root (a hexmap
   worktree maps back to its main checkout), else its folder. Per terminal, not per tab: four
   terminals of one tab in three repos are three projects (seen in the first real-app run, where
   grouping by tab put them all under the first). Derived, not persisted: the workspace file
   stays readable by older builds.
2. **Sidebar**: brand row with New session, search (opens the palette), nav (Map), Projects tree
   with each project's sessions across its tabs, Remote kept below, footer with agents
   connected, theme and settings.
3. **Shell**: top bar and status bar removed. Their controls move to the sidebar (new tab menu,
   PR dialog, remote control, theme, settings). The main area gets the project's session tabs
   and a session header.
4. **Map page**: header, filter chips, card canvas, Needs you column (waiting agents with Open
   session; Allow/Deny arrive with the gate in PR 3), richer tiles.
5. **Chat**: tool-call cards, composer chips, a right panel with the session's changed files,
   its pull request and its details.

## Shortcuts

- Projects derived on each render from each terminal's folder; final: stored records
  (PROTOTYPE step 4, Final).
- Nav shows Map only until Approvals, Policies and Activity exist.

## Review rounds

- **Round 1** (2 severe, 5 not severe, 3 nits; all fixed):
  - Severe: on macOS with the sidebar folded, "Show sidebar" sat under the system's window
    buttons (the strip had lost their inset). The strip keeps the inset while the sidebar is
    folded; tests restored.
  - Severe: the Agents panel (past sessions, resume) had lost its only button. It's in the
    sidebar footer now (from the Map too).
  - Fixed: a Map chip no longer closes the open project; git lookups run with the sidebar
    folded (the strip, header and chat panel show branches); opening another tab from the
    sidebar marks its panes seen; only a command's output gives a test verdict; the strip
    stays on the Map off macOS (window buttons); the update check runs once per app run; a
    first-message title only names the agent it was typed for; `lib/projects` tests.
- **Round 2** (no severe; 7 important, 2 nits, 1 pre-existing; all fixed). With no severe
  finding, the review rounds end here.
  - The sidebar folds from its header; a tab of folders only is listed under its project (and in
    the strip); the session header drags its terminal; followed peer panes aren't listed twice;
    the waiting card names only a tool still running; the chat panel uses the app's git status
    only for its own repo; a key change can't close the Map's open project; "2 need you"; a
    right click on Split does nothing; a first-message title follows its own agent session.
