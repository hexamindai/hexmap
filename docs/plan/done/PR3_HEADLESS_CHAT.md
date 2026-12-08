# PR 3: headless chat sessions (issue #1)

The user's decision (2026-12-07, after PR #3 opened): a session's mode is chosen when it's
created, and the chat mode gets built now, before the policy gate.

- **Chat session**: the agent runs headless through its structured interface. hexmap draws the
  conversation, sends messages and answers the agent's approvals and questions through that
  interface. No terminal behind it, no Chat/Terminal switch, no screen reading.
- **Terminal session**: the agent's own TUI, as today. Its chat stays a read-only view of the
  transcript (PR 1's typing composer is retired for these: Reply opens the terminal).

Auth (the user's choice, option 3): Claude chat sessions run the user's own `claude` binary, on
their own login, for the prototype. The Agent SDK docs say third-party products may not offer
claude.ai login without Anthropic's approval; that is settled before any release, not here.

Research notes (2026-12-07): Claude Agent SDK, `codex app-server`, `opencode serve`; the
session's scratchpad `agent-protocols/REPORT.md`, summarised below.

## Scope of this PR: Claude

1. **Main: a chat session host** (`electron/chat/`).
   - One host per chat session, keyed by its pane entry id (`chat-<uuid>`).
   - Claude adapter: `@anthropic-ai/claude-agent-sdk` `query()` in streaming-input mode, with
     `pathToClaudeCodeExecutable` = the user's `claude` (found like the new-tab menu finds it),
     `systemPrompt: { type: "preset", preset: "claude_code" }`, `cwd`, `resume` when reopening,
     `includePartialMessages` for live text.
   - `canUseTool` answers come from the renderer: a permission ask (Allow once, Always for this
     session, Deny) and AskUserQuestion (its options) wait for the user's click.
   - Interrupt (Stop), close (end the query), and a crash or exit shown in the chat.
2. **The same data the app already uses.** The host turns the stream into:
   - `ChatItem`s (the transcript readers' shape), so the chat view draws the same cards;
   - neutral `AgentEvent`s with the entry id as pane id (SessionStart, UserPromptSubmit,
     PreToolUse/PostToolUse, a permission wait, Stop), so the sidebar, the Map and Needs you see
     chat sessions with no change of their own.
     Both go on their own IPC channels, never through terminal data, throttled like the
     transcript reads.
3. **Renderer: a chat entry.** A pane entry kind beside terminals and folders (`chat-` ids, as
   folders are `obj-`), shown by the chat view fed from the host. Sidebar rows, the strip and the
   session header treat it as an agent session. Saved in `layout.json` with the agent's session
   id, resumed when first shown after a relaunch (lazy, like terminals).
4. **Cards that act.** The waiting card gets Allow once / Always / Deny for a permission ask and
   the options for a question (the design's card). Stop interrupts a turn.
5. **New session.** "Open as Chat" starts a chat entry (Claude); "Terminal" starts the TUI as
   today. Codex and OpenCode offer Terminal only until the next PR.
6. **Open in terminal** (from the ⋯ menu): ends the headless session and resumes it in a new
   terminal with `claude --resume <id>` (same transcript store).

## Next PR: Codex and OpenCode chat

- Codex: `codex app-server` (stdio JSON-RPC): thread/start, turn/start, turn/interrupt;
  item/* notifications; approvals as server requests (accept, acceptForSession, decline).
- OpenCode: `opencode serve` (HTTP + SSE): session, prompt_async, abort; permission.asked and
  question.asked answered by POST.
- Both protocols are marked experimental: check the installed version, fail with a clear note.

## Shortcuts and distance

- Claude only; no images or attachments; slash commands passed through as text.
- Permission answers are per session ("Always" doesn't write the user's settings).
- A chat entry can't be dragged between panes yet.
- **Distance: L** (a new session kind beside the PTY, end to end).

| Risk                                                                             | L / I | Mitigation                                                                                              |
| -------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------- |
| SDK and CLI versions drift (message shapes, options)                             | M / M | parse best-effort, never throw; the SDK's types pinned; a clear "couldn't start Claude" with the reason |
| The user's global hooks fire for hexmap's chat sessions (other tools see events) | M / L | accepted for the prototype (same as running `claude` by hand); `settingSources` revisited with the gate |
| A permission or question left waiting when the window closes or the app quits    | M / M | ending the host denies pending asks; the quit guard counts live chat sessions like PTYs                 |
| Policy: claude.ai login in a third-party product                                 | — / H | prototype only; settled before any release (see Auth above)                                             |
| Hot path: streamed text at high rate re-rendering the chat                       | M / M | deltas coalesced per frame in main, sent on the chat channel; terminals untouched                       |

## Built and checked (2026-12-07)

- Real model, twice, through hexmap's stream mapper and the user's own `claude` 2.1.337:
  a Bash turn (the user's allow rules let it run with no ask, as the TUI would) and a Write
  turn (the ask came through `canUseTool`, Deny went back, no file written). ~$0.14 each.
- A fake `claude` speaking the SDK's protocol drives 36 real-app checks: start, streaming,
  permission card and the Map's Needs you, allow, question, stop, deny, relaunch and resume,
  Open in terminal. The 40-check pass (terminal sessions) still passes.

## Review rounds

(filled in as rounds run)

- **Round 1** (3 severe, 3 not severe, 4 nits; all fixed):
  - Severe: two sends folded into one turn left the chat "working" for good; the turn state now
    comes from the result's own `queued_turn_count` (tests for folded and pending sends).
  - Severe: the Agents list didn't see a running chat as open and offered to resume its session
    in a terminal (two `claude` writing one session). Chat entries count as open panes there, and
    a click goes to the chat (test).
  - Severe: closing a chat at work (tab, pane, or the chat itself) ended its turn without asking.
    It asks first while it works or waits; an idle chat closes at once (tests).
  - Fixed: a refused message goes back in the box; a session that can't be resumed offers "Start
    a new session"; after a renderer reload hexmap attaches to every chat main still runs; a new
    question card starts with nothing picked; chat item lists are capped; a failed start's event
    names its agent; a docstring on one line.
- **Round 2** (2 severe, 7 nits; all fixed but one nit):
  - Severe: the Agents list still offered to resume a session an open chat holds when no process
    ran it (after a relaunch, or once it ended). Each chat entry's saved session now maps to the
    chat (test).
  - Severe: Open in terminal could start `claude --resume` before the headless process was gone,
    and ended a working chat without asking. Closing a chat now resolves once its process exits
    (bounded at 5 s; host test), and Open in terminal asks first while the chat works or waits.
  - "Busy" (close confirms, Open in terminal) is the chat host's own state, not the hook board.
  - Fixed: chat tabs can't be dragged; an ask already given up on is denied at once; a chat's
    header shows its branch; an auth error stays in plain words; the SDK loads with the first
    chat, not at startup; a docstring in its place.
  - Left as a follow-up: a closed chat's git entry stays in the store until the app restarts.
- **Round 3** (no severe under the definition: 4 rare races, 6 nits). The review rounds end here.
  - Pattern behind rounds 1 to 3: two places (the renderer's chat store and main's hosts) decide
    when a chat is open, closing or gone. Not a redesign: one explicit closing state per chat in
    the chat store, which every open and close checks (a second close waits on the first,
    nothing reopens a closing chat, Open in terminal runs once).
  - Fixed: a chat main runs that no tab holds after a reload is closed (never left running
    unseen); a session id from main's snapshot is saved on the entry; a chat closed while the
    SDK loads starts no process; Resume after the tab closed opens nothing; a closed chat's git
    entries go with it; the Open in terminal note belongs to its chat; agent kinds checked
    against `AGENT_KINDS`; the header names the sidebar's project.
  - Follow-ups: read a resumed chat's history in the worker (main parses up to 16 MB today);
    register headless drivers in `electron/agents` instead of main's wiring.
