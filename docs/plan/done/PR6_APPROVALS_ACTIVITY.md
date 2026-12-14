# PR 6: Approvals and Activity (steps 8 and 9 of PROTOTYPE.md)

The user's order (2026-12-09): solid on one agent first (Claude), with an abstraction that isn't
Claude-specific, so Codex and OpenCode plug in next with every feature. Canvas: "Approvals",
"Activity" (https://claude.ai/artifact/RYbkiSjAw6H9kqugqCSR9X).

## The abstraction: one approval, wherever it waits

An **approval** is an agent waiting on the user for one action, whatever the agent and however
it runs. The page never knows which; each kind of session says how it's answered.

```ts
interface Approval {
  id: string
  agent: AgentKind
  paneId: string // where it waits (a terminal's session, a chat's entry)
  sessionId: string
  kind: "permission" | "question"
  tool: string // the neutral tool name the agent reported
  summary: string // what it runs or touches (a command, a path)
  title?: string // the agent's own sentence
  rule?: string // the hexmap rule that asked, when one did
  since: number
  can: ("once" | "session" | "rule" | "deny")[] // the answers this session can take now
}
```

Two **sources**, one interface (`list()`, `answer(id, answer)`):

- **Chat sessions**: the chat host's pending asks (exact: the agent's own callback waits).
  Answers: once, session (the agent's own "always" for the session), rule, deny.
- **Terminal sessions**: main's `WaitTracker` (already per agent, from hook events) plus the
  dialog read off the pane's screen (`parseDialog`). An answer is typed only when its option is
  on screen now (`answerKeys`, per agent in `electron/agents/answers.ts`: Claude today; Codex
  and OpenCode when their keys are verified, else the card says "answer in the terminal").

Agent specifics stay in the agent modules: how a dialog reads, which key answers it, which tools
only ask the user (`AGENT_KINDS.asksUser`).

**"Always (rule)"** writes a hexmap rule to the user's `policy.yml`, scoped to the project with
a new `projects:` key, matching the exact command or path (shown before it's saved), then
answers once. Never the agent's own settings. Block beats ask beats allow, so a plain allow would
lose to the rule that asked: the rule carries `override: true`, an allow that wins over asks and
never over blocks (shown on the Rules page).

## Activity: what was decided, by whom

The decision log (one JSONL per day) gains what Activity needs, still with no file contents:
the agent, the action's summary, and **who decided**: a rule (allow, ask, block), **you**
(allowed or denied an ask, from hexmap), or the agent's own prompt (answered in its window,
seen as the call running or not). The page: a day-by-day timeline, filters (project, agent,
outcome), each row with time, agent, action, outcome and decided by; export (JSON). 30 days kept.

## Scope

1. `src/lib/approvals.ts` (the type, merge and order); main's terminal source (WaitTracker on
   the desktop, the screen's dialog through the renderer's terminal buffer); the chat source.
2. **Approvals page** (sidebar nav, the canvas: the list on the left, the selected request on
   the right with the agent, project, the action in words and in full, the rule, Allow once /
   Always (rule) / Deny; keyboard A / D / ↑↓). The Map's Needs you and the chat's card answer
   through the same path.
3. **Notifications**: an approval raises a system notification (minmux's), clicking opens it.
4. **Activity page** and the richer log.
5. `projects:` in the language (a rule for some projects only), shown on the Rules page.

## Shortcuts

- Terminal answers for Claude only (others: "answer in the terminal") until PR 7.
- No batching of similar asks; "Always" is the exact command.
- Deny with a note: chats only (the SDK's deny message); a terminal's TUI takes no note.

## Built and checked (2026-12-09)

- Real app, on the demo kit (9 checks): the chat's deploy ask and a terminal's dialog listed with
  the rule that asked and the command; Allow once and the chat goes on; Activity shows it, yours.
- Shortcut kept: a notification doesn't open the request when clicked (hexmap's notify has no
  click yet).

## Review rounds

- **Round 1** (4 severe, 3 important, 3 nits; all fixed):
  - Severe: an answer could be typed into another dialog than the one shown (only the wait's id
    was checked). The page sends the dialog it shows (its signature, read again every 2 s) and
    main types only into that one; a key at the desktop or from a phone closes the dialog's twin
    event too.
  - Severe: "Always" could write a rule for a whole tool (no exact action named). It's offered
    only with the action in full: a chat's call input, a terminal's PermissionRequest command
    (the full one, never the screen's wrapped line).
  - Severe: a held or doubled key answered the next request. Key repeat is ignored, and keys
    count only once a request has been on screen a moment.
  - Severe: a trusted project file could carry `override` and outrank the user's asks. Only
    the user's own file can.
  - Fixed: answering one call's dialog left another call's open; the rule that asked is matched
    by tool; the Map's Allow / Deny for chats only (a terminal's shows its dialog on Approvals);
    the log's tool and rule for a terminal answer; Activity's reads cached per file, never
    spread; "today" is the local day; an agent this build doesn't know never blanks Activity.
- **Round 2** (3 severe, 3 important, 4 nits; all fixed but one nit):
  - Severe: Allow once on Claude's plan-mode dialog picked "Yes, and auto-accept edits" (a mode
    change). Once is a bare "Yes" only; a dialog without one can't be answered from hexmap.
  - Severe: with parallel calls, Always could name another call's command than the dialog
    answered. A terminal's twin events match by call key, and Always is offered only when the
    dialog on screen shows that command (its start) or path (its end).
  - Severe: Always saved its rule before a terminal's answer was typed, so a failed answer left
    a permanent allow. A terminal's rule is saved only once its answer landed.
  - Fixed: Always for a command with a redirection or `$(…)` never matched (an exact `equals`
    now covers that very command, never a near one); a desktop answer reaches the phone's
    tracker; the Rules page's counts skip your answers; Activity reads only what today's log
    gained; Answered today reads again after an answer; one notification per terminal prompt.
  - Left: an older build rejects `projects` / `override` in the user's file (it drops those
    rules and says so). A prototype, no older builds in use; noted for the release.
- **Round 3** (no severe: the rounds end; 2 important, 8 nits, fixed but two):
  - Fixed: one notification per terminal prompt (by when its bell last notified, not its
    status); the sidebar and Map follow the chats' asks only, never their streaming; prompts
    waiting before a reload aren't announced again; a terminal wait with no tool names no rule;
    an answer is logged before the reply (Answered today has it); the header counts past 20; a
    screen not read in time says "try again"; Activity's chips follow the project/agent filters.
  - Left for PR 7 (Codex, OpenCode): tool names in `actionWords` and the page move to the agent
    modules. Left for the release: older builds and the new rule keys (round 2).
