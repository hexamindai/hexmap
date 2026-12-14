# PR 1: workspace reskin

Steps 0, 2, 3, 6 and 5 of [PROTOTYPE.md](PROTOTYPE.md), one commit each. Branch
`feat/workspace-reskin`. Status: prototype works, waiting for the user's test, then review rounds.

## What changed

| Step          | Commit                                | What works                                                                                                                                                                                                                                                                                         |
| ------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 rename      | `refactor!: rename minmux to hexmap…` | hexmap's own ids, dirs, `HEXMAP_*` env vars, hook markers, OpenCode plugin; a hexmap started from a minmux pane drops minmux's vars and plugin; smterm migration removed; docs in `architecture/` and `plan/`                                                                                      |
| 2 reskin      | `feat(theme): reskin…`                | default theme `hexmap` (light first, violet-brown `--brand`), Inter for the chrome, Lucide icons behind the old names (`components/icons.tsx`), LobeHub agent icons in their own colours, nested-hexagon app icon, remote control hidden (`lib/features`)                                          |
| 3 map         | `feat(map): …` (two commits)          | the Fleet view is the **Map** tab, always first, can't close; honeycomb of hexagon tiles (name, owner, agents, status in words); open project: a hexagon in the centre, curved links (`softCurve`), agent cards with avatar and a status pill, PR status chips, hexagon dock                       |
| 6 new session | `feat(new-session): …`                | dialog from the sidebar **+** and the new-tab menu: project, Claude / Codex / OpenCode / Terminal, open as Chat or Terminal, own git worktree (in hexmap's config dir, `worktrees/<repo>/<branch>`, outside the repo; the branch tracks nothing) or the project folder, branch name, first message |
| 5 chat        | `feat(chat): …`                       | an agent pane shows a **Chat / Terminal** switch; Chat reads the transcript in the history worker (`chat:read`, polled only while on screen), folds runs of reads, sends the composer's text into the agent's terminal (bracketed paste, then Enter)                                               |

## How to try it

`make run` (dev build, profile `dev`: its own config and user-data dirs, so it runs beside minmux).
Start a session from the sidebar **+**; switch Chat / Terminal from the pane header; the **Map**
tab is the first tab.

## Shortcuts taken (prototype vs final)

| Area                   | Prototype                                                                               | Final                                                                                               | Distance |
| ---------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------- |
| Map at launch          | a tab that's always there, not shown first (terminals start only when their tab mounts) | the Map as the window's home, terminals started in the background                                   | M        |
| Chat feed              | polled every 1.2 s while on screen                                                      | pushed on hook events (the remote-control feed's nudge)                                             | S        |
| Chat answers           | a waiting agent's question is answered in its terminal ("Answer in the terminal")       | answer cards in the chat (`answers.ts` parsing the TUI dialog), then the policy gate's Allow / Deny | M        |
| Chat view choice       | in memory, not saved                                                                    | saved with the layout                                                                               | S        |
| Chat agents            | Claude checked in the real app; Codex and OpenCode readers wired but not tried          | all three checked                                                                                   | S        |
| OpenCode first message | not passed (the user pastes it)                                                         | its own flag or typed once it's ready                                                               | S        |
| Worktrees              | created only, local repos (no WSL, no ssh)                                              | list, clean up when merged, setup scripts                                                           | M        |
| Icons                  | Phosphor names mapped onto Lucide (adapter)                                             | Lucide names in the code                                                                            | S        |

## Review rounds

- **Round 1** (10 important, 2 more past the cap): fixed all.
  - Worktree branch tracked `origin/main` (push/pull to the wrong place): `--no-track`;
    worktrees moved out of the repo (tests and watchers no longer scan them).
  - Keys could reach the hidden terminal under the chat: `TerminalManager.focus` hands the
    keyboard to the composer whenever the chat is shown (every caller covered).
  - ⌘T blocked from the composer; chat text couldn't be selected; the chat covered the resume
    and integration banners (it now covers the terminal area only).
  - Chat missed updates to earlier items (a tool's result): every item is compared.
  - `weight="fill"` icons lost their ✓ / ✕ / ! under Lucide: fill is a bolder outline.
  - New session: Start waits for the installed-agents list; a typed folder is checked (and `~`
    expanded); ssh and WSL repos are not offered; the first-message rule moved to agent-kinds.

- **Round 2** (8 important, 2 nits): fixed all.
  - Windows app id didn't match the installer's (toasts dropped); install scripts still removed
    `smterm.app` and claimed a migration.
  - Chat: links open in the system's browser; status comes from the pane's lead session; a
    closed chat releases its reader in the worker (and the worker keeps 8 at most); the
    composer refuses to send when the shell is at its own prompt, and joins lines when the
    program has no bracketed paste.
  - Worktrees: a suggested branch takes the next free name (`-2`, `-3`…); one folder per repo
    path (name + hash); a best-effort fetch of the default branch first.
  - A typed folder is made absolute (`~`, relative → under home) and must be a folder.
  - Tool names (read / search / edit / shell) live in `agent-kinds.ts`; the dialog's agents too.
  - Found while checking: a second `fs:is-dir` handler stopped the app from starting. A test
    now reads main's source and fails on any channel registered twice.

- **Round 3** (4 important, 5 nits): fixed all. Third round with important findings: design
  check with the user, no redesign (a big PR; the findings shrink round to round). One root fix:
  the pane owns the keyboard across Chat ⇄ Terminal (any switch hands it to the shown view).
  - Disguised links in a reply (text ≠ address) ask first, as the terminal's hyperlinks do.
  - Cancelling New session mid-start stops it; worktrees hexmap made count as their project,
    never as new ones; Start says when no shell is found; the default agent comes from
    agent-kinds; ⌘T / ⌘K / ⌘F wait while the dialog is open.
  - A chat reader released while loading isn't kept; a closed pane releases its reader.
  - The Map's fit-to-view no longer leaves room for labels the tiles don't have.

- **Round 4** (5 important, 5 nits): fixed all (user: "a big PR, 1–2 more rounds is normal").
  - Focus never falls to the terminal under a chat: while the agent waits (composer disabled)
    the chat itself takes the keyboard; not mounted yet, it takes it on the next frame.
  - Right-click in the chat offers Copy for its selection.
  - The first message is typed as one plain line (no tab completion, no early Enter), and passed
    to the agent only in a POSIX shell (cmd, PowerShell, fish: the user types it).
  - No reader cap: a chat on screen keeps its reader; a closed one is released after 30 s
    (a quick Chat → Terminal → Chat doesn't read a long transcript again).
  - A slow first read keeps "Reading…"; folded reads show their check only when all are done;
    a stopped tool shows as stopped. Worktree paths match git's spelling (realpath, slashes);
    "Another folder…" stays a typed folder; CLAUDE.md no longer names the removed migration.

- **Round 5** (4 important, 6 nits): fixed all.
  - One overlay guard (`overlayOpen`: palette, settings, PR dialog, preview, close confirm,
    New session) for every "give this pane the keyboard" path, the chat's mount included.
  - A first message starting with `-` goes after `--`; two overlapping first reads share one
    reader; a branch called `hexmap` no longer blocks `hexmap/…` names (`hexmap-…` instead).
  - Chat menu: Paste in the composer; the Chat / Terminal switch works from the keyboard; mail
    links open; a release never starts a stopped worker; worktrees are spotted by main's
    `configDir()` path, not by the app's name; dismissing New session gives the pane the keys.

- **Guardrail** (after round 5): the terminal under a chat is `inert`; no focus path can reach it.
- **Severity redefined** (CLAUDE.md "PR workflow"): only findings that act unasked and hard to
  undo, open a security hole, crash or lose state, or break a main macOS flow are severe.
- **Round 6** (2 severe, 3 important-not-severe, 5 nits):
  - Severe, fixed: Shift+Tab left the New session dialog for the terminal behind it (a Tab
    trap now); an old worktree could be the default project (the dialog waits for the worktrees
    folder before choosing).
  - Fixed while cheap: worktrees folder resolved like git's roots (symlinks); the keyboard comes
    back when a wait ends; branch list by `refname:lstrip=2`; a sent message loses its control
    characters; the overlay check in every chat focus path (`overlay-open.ts`); `git fetch`
    never prompts; one-line docstrings. (The "keyboard back after a wait" edit didn't apply in
    this round: caught by round 7, done there.)
  - Follow-up (done in round 8): each chat poll sent up to 300 items even when nothing changed.

- **Round 7** (1 severe, 3 important-not-severe, 4 nits):
  - Severe, fixed: Claude's idle reminder (a minute after a reply) locked the chat's composer
    as if it asked something. The graph now records why an agent waits (`notified`, read by
    nothing in the status rules) and the chat locks only when it asks (`asksSomething` in
    agent-kinds: a permission, an approval, a question).
  - Fixed: the keyboard comes back when a wait ends (one effect, `focusChat`); a view flip never
    takes the keyboard from a field the user types in elsewhere; a Terminal picked before the
    agent list loads stays picked; a chat with no readable lead never wakes the worker; an
    empty transcript shows the hint; tabs aren't sent as keys; docstrings.
  - Process: edits are now applied with a check that the text was found (a silent miss in round
    6 claimed a fix that wasn't there).

- **Round 8** (1 severe, 3 important-not-severe, 4 nits):
  - Severe, fixed: a question with choices (AskUserQuestion, request_user_input, question)
    fires only PreToolUse, so the chat read "working" and a message + Enter would answer it
    unseen. `asksSomething` counts a question tool in flight; `QUESTION_TOOLS` lives in
    agent-kinds and the remote code re-exports it.
  - Fixed: chat polls are versioned (the worker answers "unchanged" with no items, and a new
    lead, /clear, replaces the old conversation); the pre-worktree fetch keeps the user's ssh
    command (BatchMode added to it); a branch-name error says what really failed; readers unread
    for 5 min are dropped in the worker; `SessionsOps.chat` has tests; a stale docstring.

- **Dialog guard** (round 9 stopped to build it): the chat reads its agent's screen (each poll
  and at Send) and locks while a dialog sits at the bottom, whatever the hooks said. Built
  against **real** screens captured in hexmap (Claude Code 2.1.337, Codex 0.167.1, OpenCode),
  now test fixtures in `src/lib/tui-dialog.test.ts`. What the real screens showed:
  - minmux's numbered-dialog parser (moved to `src/lib/tui-dialog.ts`) caught only Claude's
    permission prompt and Codex's approval. Claude's trust prompt has no numbers; its
    AskUserQuestion puts option 4 past a rule; Codex's hooks review asks no "?"; OpenCode puts
    its choices on one line with no cursor.
  - So a second rule: a key-hint footer as the last line ("Enter to confirm / select",
    "Press enter to confirm or esc to cancel", "enter confirm · esc skip", OpenCode's
    "⇆ select enter confirm"), and for "esc cancel" alone a cursor on a choice above it.
    Real idle and working screens (Claude, Codex, OpenCode) are fixtures that must not match.
  - End to end with a real Claude: an idle chat stays open; its permission prompt and an
    AskUserQuestion lock it, and a forced send is refused. `ExitPlanMode` locks too.
  - Limits: a dialog drawn some other way (a future agent version) isn't seen by the screen rule
    (the hook rule still is); the fixtures pin today's formats, so an agent update that changes
    them shows up as a failing real-screen test only once a new capture is added.

- **Round 9** (4 severe, 1 important-not-severe, 3 nits):
  - Severe, fixed: the hook lock stuck after an Esc on a question or plan, and through an
    approved command (the hooks say when an agent starts asking, not always when it stops). The
    screen settles it: the agent's own footer ("? for shortcuts", "esc to interrupt", OpenCode's
    "ctrl+p commands", `agentReady`) frees a stale lock; a screen that shows neither keeps the
    hooks' word (formats we don't know stay safe). Real Claude: open while an approved `sleep 8`
    runs, open after Esc on a question, locked during the prompt and the question.
  - Severe, fixed: the Enter after a message is checked again when it's sent (a dialog that came
    up in those 60 ms gets nothing; the text waits in the agent's input with a note).
  - Severe, fixed: New session takes its project list once, as it opens (a terminal moving into
    a worktree can't drop "its own copy" under the user's choice).
  - Fixed: reader versions unique across readers; worktree base tries origin/main and
    origin/master before HEAD; a GIT_SSH wrapper is left alone; ⌘F doesn't search a terminal
    under its chat.

- **Round 10** (3 severe by the rule "rare, but its outcome is 1", 1 important, 2 nits):
  - Severe, fixed: every New session folder is checked before the spawn (a listed project's
    too: gone, the spawn would fall back to home); without hexmap's shell integration (fish, a
    failed one) the chat sends only when the screen plainly shows the agent; a message starting
    with "!" gets a space before it (Claude, Codex and OpenCode run a leading "!" as a shell
    command; not checked whether pasted text triggers it, the space is harmless either way).
  - Fixed: a replaced reader closes after its running read; no empty right-click menu; the
    agents' screen patterns (dialog hints, ready footers) live in `agent-kinds.ts`
    (`AGENT_SCREENS`), `tui-dialog.ts` stays neutral.

- **Round 11** (3 severe, 1 important-not-severe, 3 nits):
  - Severe, fixed: the re-check before Enter now looks for one thing, a dialog that replaced the
    input box (every agent draws its dialogs there): the message's own words still on screen
    mean no dialog took over. So a message that is itself a numbered question gets its Enter
    (real Claude: sent and answered), and in fish the hidden "? for shortcuts" no longer stalls
    every message (the "agent gone" check runs before typing only).
  - Severe (a crash), fixed: a failed read on a replaced reader no longer rejects unhandled in
    the worker; the overlap branch closes after reads and forgets the old reader.
  - Fixed: hexmap's remote ports are its own (7520 / 7521 / 7530–7589; minmux keeps 7420s);
    the Chat/Terminal switch moves the store's focus to its pane; another agent in the pane never
    shows its predecessor's conversation.

- **Round 12** (2 severe, 1 important-not-severe, 3 nits). Design check with the user: the
  severe findings since round 8 all sit in one mechanism, typing into an agent's TUI. Decision:
  keep the composer for PR 1 with these fixes, accept that it isn't perfect, and track the real
  fix in a GitHub issue (#1: a session's mode is chosen when it's created: a chat session runs the
  agent headless through its structured interface; a terminal session runs the TUI, its chat a
  read-only view). Review rounds from here: rare, heuristic cases of the typing path go to that
  issue; severe findings elsewhere are still fixed.
  - Severe, fixed: the Enter re-check accepts a dialog as "the message" only when its question
    and options are all the message's own words (old scrollback can't count); a send checks the
    screen fresh and keeps the hooks' "asking" unless the screen plainly shows the agent free.
  - Fixed: worktree creation may take 15 min and leaves nothing behind when it fails; the base
    is the remote's own default branch (`ls-remote --symref`) when origin/HEAD isn't set; one
    start at a time (a second ⌘↵ before a render); a focus hand-off never blurs a field the user
    types in.

- **Round 13** (1 severe, 1 important-not-severe, 4 nits):
  - Severe, fixed (reproduced by the reviewer with real git): a failed start could delete the
    user's own branch (`feature` typed while `Feature` exists on a case-insensitive disk; the
    cleanup's `branch -D feature` removed `Feature`). The cleanup now deletes only a branch this
    attempt made, and the clash check ignores case on macOS and Windows.
  - Fixed: the default-branch lookup never prompts (same quiet git env as the fetch); Claude's
    prompt wording and the `!` rule live in `AGENT_SCREENS`; CLAUDE.md's stack names Lucide and
    Inter; one-line docstrings; two per-pane maps trimmed.
- **Round 14** (2 severe, 1 not severe, 1 typing-path case, 3 nits):
  - Severe, fixed: with the chat over the terminal, right-clicking the pane header or the
    Chat/Terminal switch opened the terminal's menu, whose Paste typed into the agent unseen.
    No terminal menu while the chat is shown (test fails without the fix).
  - Severe, fixed: two starts in one repo at once (cancel, start again during a slow fetch) could
    have the failed one's cleanup remove the other's worktree and branch. Starts are serialised
    per repo, so the name check sees the first one's branch and a cleanup only touches what its
    own attempt made (real-git test: two starts at once get `x` and `x-2`).
  - Fixed: after a restart, a pane in one of hexmap's worktrees maps back to its main checkout
    (`git:main-repo`, `--git-common-dir`), so New session puts that project first.
  - Typing path (issue #1): the delayed Enter is skipped when the agent exited meanwhile.
  - Nits fixed: the remote "· dev" port (7521), the dialog says the copy starts from the
    current branch when there's no remote, the dialog's cursor glyphs live in `AGENT_SCREENS`;
    stale test mocks and minmux ports in tests.
- **Round 15** (no severe; 1 important, 2 nits, all fixed). With no severe finding, the review
  rounds end here.
  - A stale `origin/HEAD` (the remote renamed master to main, a prune removed `origin/master`)
    made every worktree start fail. The base is now fetched and checked before use, falling
    back to the remote's own default, then origin/main or master (real-git test).
  - The dialog waits at most 0.8 s for the worktree → project mapping.
  - The dialog says "origin's default branch (else your current branch)".

## Risks seen while building

- **Transcript formats** change between agent versions: the readers parse best-effort (minmux
  invariant), and Terminal is always one click away.
- **Sidebar still groups by tab**: the projects tree is PR 2.
