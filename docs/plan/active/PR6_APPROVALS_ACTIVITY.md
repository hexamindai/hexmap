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
