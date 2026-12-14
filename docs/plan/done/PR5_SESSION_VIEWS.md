# PR 5: the canvas's session views

From the canvas (https://claude.ai/artifact/RYbkiSjAw6H9kqugqCSR9X: "Project map + agent panel",
"Agent panel: Session").

## Done (2026-12-08, before the demo)

- The agent panel on the Map in two tabs: **Overview** (status with what it runs, branch and PR
  chips, the context bar, Go to the chat or terminal, the rules on this agent) and **Session**
  (PR, branch, checkout, other worktrees, folder, model, how it runs; the context by part with
  its legend; sub-agents; MCP servers and skills, used and unused).
- A chat's context by part: Claude's own `/context` (`getContextUsage`, summary) asked after
  each turn, a `ContextUsage` event on the session's node. Checked on a real turn: system
  prompt, tools, MCP instructions, skills, messages, deferred tools, the autocompact buffer.
  Terminal sessions show the context used of the window (their transcript has no breakdown).

## Left

- The Project map's restyle (the big hexagon in the middle, cards around it).
- The canvas's recent-actions timeline in the panel.
- "Thought for 11s" kept in the chat's history.
- Review rounds.

## Review rounds

- **Round 1** (no severe; 3 important, 7 nits; all fixed). With no severe finding, the rounds end.
  - The context shows for an agent with no known window (OpenCode: what's used, no bar); the bar
    warns past 75% and turns red past 90% (never on a guessed window); the legend's Free is
    Claude's own free row, its autocompact buffer shown as Reserved.
  - A context answer older than one already sent is dropped; a chat keeps its last breakdown for
    a reloaded window; colours key on the parts' stable ids; `isChatEntry`; tests for the
    reducer and the bar; the merged plans' paths in comments; dead CSS; a comment in its place.
