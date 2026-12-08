# PR 4: the policy gate (rules in YAML, checked before every Claude tool call)

The user's ask (2026-12-08): go straight to the policy gate after the headless chat, with a
simple YAML rule language (allow, ask or block, with conditions on a tool's arguments: equals,
regex, glob…) "just to showcase", the rules shown when an agent is clicked on the Map, and the
canvas's look (https://claude.ai/artifact/RYbkiSjAw6H9kqugqCSR9X: Policies, Policies:
policy.yml, Chat, Project map + agent panel, Agent panel: Session).

Based on `feat/headless-chat` (PR #4).

## Decisions

- **The gate is Claude's PreToolUse hook**, for both kinds of session. It runs before every
  tool call, whatever the user's own allow rules say. (`canUseTool` is only called when Claude
  would ask, so the user's allow rules skip it: seen in PR 3's real check.)
  - **Chat sessions**: an in-process hook callback on the SDK query (`options.hooks.PreToolUse`).
  - **Terminal sessions**: a second command hook in the `--settings` file hexmap already passes
    to `claude` in its panes: `node <cfg>/policy-gate.cjs`, synchronous (not `async` like the
    observer), timeout 5 s.
- **No daemon, no round trip.** Main compiles the YAML files into one JSON file
  (`<cfg>/policy/compiled.json`) whenever they change; the terminal hook reads that file and
  answers on its own. So the gate works the same with hexmap closed, and the canvas's "lock"
  and "no answer in 5 min" cases go away (dropped from the design).
- **Ask** returns `permissionDecision: "ask"`: in a terminal Claude shows its own prompt (the
  Map's Needs you sees it, as today); in a chat it reaches `canUseTool`, so the chat's card
  shows, now naming the rule that asked.
- **Fail open, said plainly**: a missing or broken compiled file, a bad rule, a timeout or a
  crash gives no decision, and Claude behaves as it normally does. The Policies page says
  "a guardrail, not a sandbox". An invalid YAML file keeps the last good rules and shows the
  error on the page.
- Claude only. Codex and OpenCode sessions show "rules not enforced for Codex yet" on the panel.
- **A project's file can't approve on its own** (challenge, point 1): it ships with the repo, so
  a cloned repo could say `allow Bash *`. Its block and ask rules apply at once; its allow rules
  apply once the user trusts that exact file (a hash kept in the user's config; any change asks
  again). Its `extends` can't loosen the user's: the stricter preset wins.

## The language

```yaml
version: 1
extends: balanced # relaxed | balanced | strict (built-in rule sets) | none
rules:
  - name: Block force pushes
    decision: block # allow | ask | block
    tools: [Bash] # tool names, `*` wildcards (mcp__billing-api__*)
    agents: [claude] # optional
    when: # optional: every key must match (all), or any / all / not
      command: { regex: 'git\s+push\b.*(--force|\s-f\b)' }
    reason: Rewrites shared history. # optional, shown to the agent and the user
```

- Fields: `command` (Bash), `path` (any tool's file_path / path / notebook_path), `url`
  (WebFetch), `tool` (the tool's name), `input.<key>` (any argument).
- Tests: `equals`, `starts_with`, `contains`, `regex`, `glob`, `inside` (`project`, or a path).
  A list value means "any of these".
- Order: **block beats ask beats allow** among the rules that match; no rule matches → no
  decision.
- Files: `<project>/.hexmap/policy.yml` and `~/.config/hexmap/policy.yml` (the profile's config
  dir); both apply. The project file's `extends` picks the preset (else the user file's, else
  balanced).
- Commands are matched as written: no shell parsing (`a && rm -rf x` matches `\brm\s+-\w*r`
  because regex searches the whole string; `starts_with` only sees the start). Known gap.

## The challenge (2026-12-08, one agent, five points; all taken)

1. Allow rules from a project file: trusted by hash first (above).
2. The terminal hook only has the call's cwd: `compiled.json` lists every project root and its
   worktrees, the longest prefix wins, a folder in none gets the user's rules only; paths are
   resolved against the call's cwd and realpath'd on both sides (`/tmp` is `/private/tmp`).
3. The ask card's rule: kept by the call's `tool_use_id` in the hook, read in `canUseTool`;
   the hook's output always carries `hookEventName: "PreToolUse"` (a malformed one fails open
   silently, which would look like "no rule matched").
4. A hook copy from another build: `compiled.json` has a version; an unknown one → no decision.
5. The UI was too big: the chat timeline restyle and the agent panel's Session tab move to the
   next PR (5, "the canvas's session views").

## Scope

1. **Engine** (`src/lib/policy/`, pure, shared by main and the hook): parse + validate (the
   `yaml` package; errors with line numbers), compile, evaluate (decision, the rules that
   matched, why each did or didn't: the "Test an action" trace). Presets as rule lists.
2. **Main** (`electron/policy/`): read and watch the two files per known project, compile to
   `compiled.json` (atomic write), serve the page (rules, sources, errors, save); the hook
   script built as its own entry (`out/main/policy-gate.cjs`, engine + evaluate only, no YAML)
   and copied to the config dir at start.
3. **Enforcement**: the SDK hook in `claude-headless.ts`; the command hook in
   `buildHookSettings`. Each decision with a matched rule becomes a neutral `AgentEvent`
   (`PolicyDecision`: session, tool call, decision, rule name): the terminal hook drops it like
   the observer hook does, the chat host sends it directly.
4. **UI, from the canvas**:
   - **Policies** in the sidebar nav, per project (a picker when there are several):
     - Rules: the starting point (Relaxed, Balanced, Strict: writes `extends`), the rules grouped
       as on the canvas, each with its source tag (the project, you, the preset), its
       condition, its outcome, what it applies to, its switch (writes `enabled: false` to the
       rule's file; a preset rule is switched off from the user's file) and its count over 7
       days (a daily JSONL of decisions in the config dir); Test an action (tool + input → the
       decision and its trace); "a guardrail, not a sandbox"; a project file waiting for trust.
     - policy.yml: the file in the CodeMirror editor hexmap already has, Valid or its errors,
       Save, the same Test an action.
   - **Chat**: a blocked tool call says "Blocked by <rule>"; the ask card names its rule.
   - **Agent panel** on the Map: "Rules on this agent", each rule that matched in the session
     with what it did.

## Shortcuts and distance

- No Approvals or Activity page (later PRs). The chat timeline and the agent panel's Session
  tab are PR 5.
- Context breakdown (messages, tools, memory…): not in this PR; the bar shows used of the limit
  only. Claude doesn't write the breakdown anywhere hexmap reads.
- The Map's open project keeps minmux's radial layout; only the panel moves to the canvas.
- **Distance: L** (a new engine, two enforcement points, the Policies page).

| Risk                                                                                | L / I | Mitigation                                                                                                   |
| ----------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------ |
| Users read Blocked as safe; commands bypass regexes (aliases, scripts, `python -c`) | H / H | "a guardrail, not a sandbox" on the page; tests that show the known gaps                                     |
| The terminal hook adds latency to every tool call (a `node` start)                  | H / M | measured (budget p95 < 100 ms); no YAML in the hook, one small JSON read                                     |
| A broken gate blocks the agent                                                      | L / H | the hook always exits 0 with no output on any error; tested with a corrupt file and a missing one            |
| The compiled file lags the YAML (saved in an editor while hexmap is closed)         | M / M | compiled again at start and on change; the page shows when the file is newer than its last compile           |
| SDK hook output shape drifts (`hookSpecificOutput.permissionDecision`)              | M / M | one real-model check per decision kind (allow, ask, block) before review                                     |
| A rule in one project applies in another (path matching across worktrees)           | M / M | a worktree hexmap made maps to its project (as the sidebar); `inside: project` is the session's project root |

## Built and checked (2026-12-08)

- The terminal hook (`policy-gate.cjs`, engine bundled, ~14 KB) answers in **39 ms p50, 42 ms
  p95** (30 runs, `node` start included): under half the budget.
- Real model, a chat through hexmap's own driver and the user's `claude` 2.1.337: three echo
  commands, one per rule. Allow ran; block never ran and Claude named "hexmap: Test block"; ask
  reached `canUseTool` with the rule on the card, Deny went back. A `claude -p` with the bundled
  hook in its `--settings`: blocked, the rule named. ~$0.14 each.
- Found while building: a rule named like a preset rule replaced it, so an untrusted project file
  could take "Never read secret files" away by naming a rule so. Only the user's file, or a
  project file they trust, replaces a preset rule now (test).

## Review rounds

- **Round 1** (4 severe, 2 not severe, 4 nits; all fixed):
  - Severe: in a folder hexmap knows no project for, every edit asked ("outside the project"
    with no project). The session's own folder is its project there now (test).
  - Severe: one YAML typo turned every rule of that file off. A broken file keeps its last good
    rules, across a restart too; the page shows the mistake (test).
  - Severe: each launch wrote the compiled rules with no projects until the sidebar reported
    them. A launch starts from the last run's projects and worktrees (test).
  - Severe: a backtracking regex in a cloned repo's file could freeze main (chats decided there).
    Chats decide in a worker thread with a 2 s budget; past it, no decision and a fresh worker
    (test, and the built worker tested against real rules).
  - Fixed: no "Always" on a card a hexmap rule raised (the rule asks every time); a decision is
    never a session's life (meta, remote, tokens); the agent panel counts its own session's
    decisions and a closed pane's go; chat decisions logged with no window; MultiEdit in the
    presets; the hook moved to `electron/agents/claude-policy-gate.ts`.
- **Round 2** (2 severe, 4 not severe, 4 nits; all fixed):
  - Severe: a newline took a command past the sudo block and Strict's short list (`ls⏎python
evil.py`, `echo⏎sudo …`). Any `sudo` word is blocked; Strict's list takes one line, no
    redirection, no `find -exec`/`-delete`, no `git branch` (tests).
  - Severe: after a launch, the renderer's first (empty) worktree map replaced the last run's,
    so a worktree pane lost its project's rules. Worktrees are merged, never replaced (test).
  - Fixed: "Blocked by <rule>" never showed (the chat item's id isn't Claude's tool_use id; the
    item keeps it now, `callId`); questions and leaving plan mode are never the gate's to answer
    (an allow would skip their card); a folder in no project is compared by its real path; a
    regex that repeats a repeating group is refused (it can backtrack for ever, in the agent's
    way); `disable` as one name; `policyGate` per agent kind in `AGENT_KINDS`; a newer build's
    compiled rules and gate are never overwritten; a docstring.
- **Round 3** (still severe: a force push over two lines, `cat ~/.ssh/id_ed25519`, a Grep over
  `~/.ssh`, a regex the round 2 check missed, Add rule's draft saved into another project's
  file). Three rounds in a row: the redesign check.
  - The pattern: each round found one more way past a regex, one more regex shape, one more
    stale copy. Patching those one by one doesn't end. Three changes in the design instead:
    1. **Commands are matched part by part.** A command's parts (its lines with `\`
       continuations joined; what `;`, `&&`, `||`, `|`, `&` separate; what `$(…)` and
       backticks run) are tested as well as the whole; a test matches when any does. A new
       test, `only`, needs every part to match: Strict's short list is `only` now. Still no
       real shell parser (quotes aren't parsed), but a separator or a newline no longer hides
       a command.
    2. **Regex safety by structure.** A scanner refuses any unbounded repeat of a group that
       holds a repeat or an alternation, at any depth (`((a+))+`, `(\w|\d)+`, `(a|aa)*`).
       Every preset regex passes it (test).
    3. **Saves are conditional.** Every save carries the hash of the text it changed; main
       refuses and reloads if the file moved on (a pull, an editor). Add rule's draft belongs to
       one file of one project. A stale Trust says so.
  - Fixed beside: keys by any name (`id_ed25519`, `id_ecdsa`…) and anything under `~/.ssh` or
    `~/.aws` named in a command; a glob's trailing `/**` matches the folder itself (Grep's
    path); `not` about a field the call doesn't have doesn't match; the question tools listed
    per agent in `AGENT_KINDS`; the page says terminals are checked on macOS and Linux.
  - Review rounds start again from here.
- **Round 1 after the redesign** (2 severe, 4 not severe, 2 nits; all fixed but one nit):
  - Severe (from the redesign): an allow approved a whole chained command when one part of it
    matched (`pnpm test && rm -rf src`). Allow and block now read a command's forms the
    opposite way: a block or ask matches when any part (or a path as written, or its real path)
    does; an allow only when every one does; `not` turns one into the other (tests).
  - Severe: bounded repeats (`(.|.){40}`) still passed the regex check, so a cloned repo's
    block rule could stall the hook past its timeout and switch every rule off. A project
    file's rules that use `regex` or `only` now wait for the user's trust, like its allow
    rules; its plain tests (equals, starts_with, contains, glob, inside) apply at once. The
    scanner also refuses bounds past 10 on a risky group, for the user's own regexes.
  - Fixed: paths tested as written and real (`/etc/**` on macOS); `not` about fields the call
    lacks doesn't match at any depth; the page shows a broken file's rules still in force; the
    editor follows the file on disk while it isn't edited; `esbuild` pinned as a dev
    dependency.
  - Left as a follow-up: the presets and path keys name Claude's tools; they move to the agent
    modules when Codex or OpenCode get a gate.
- Real model again after this round: allow ran, block named its rule, ask showed its card (with
  no "Always"). Real app: 15 checks.
- **Round 2 after the redesign** (3 severe, 1 not severe, 4 nits; all fixed but the follow-up):
  - Severe: a glob in an untrusted project file could still stall the gate (globs were turned
    into regexes, `*a*a*a…b` took 25 s on 40 characters). Globs and tool-name wildcards are
    matched without a regex now, in one pass (pattern × text): nothing a glob says can stall
    it (test: 4000 characters well under the budget).
  - Severe: a repo's `.hexmap/policy.yml` as a symlink to `/dev/zero`, or a huge file, could
    take main down on every launch (its root is remembered). Only a regular file under 512 KB
    is read; any other is reported on the page and its last good rules kept (test).
  - Severe: a process substitution (`npm test <(rm -rf ~)`) was one part with what surrounded
    it, so an allow carried it. `<(…)` and `>(…)` bodies are parts of their own (test).
  - Fixed: a refused save says to Revert to see the file as it is now; Strict's list asks for
    `rg --pre`, `find -fprint`/`-fls`, `git --output`/`--ext-diff`; a new file in new folders
    is compared by its nearest real folder; a rule's switch finds a name written with spaces.
- **Round 3 after the redesign** (2 severe, 2 not severe, 5 nits; all fixed but the follow-up):
  - Severe: `**/` in the new glob matcher matched any run, not whole folders (an allow on
    `src/**/test.ts` also allowed `src/mytest.ts`). A `**/` run now ends only on a `/` (tests).
  - Severe: a substitution with parentheses nested inside it hid its command from an allow
    (`echo $(rm -rf ~ $(echo))`). Every parenthesised body is a part now, nested ones too; and
    by design **an allow never covers a command that runs another inside it** (`$(`, `<(`, `>(`,
    backticks, `eval`, `exec`, `sh -c`): allows are for plain commands (tests).
  - Fixed: `equals` on a path sees it however it's written (`/etc/../etc/hosts`); a bounded
    repeat past 3 of a risky group is refused; Test an action runs once typing pauses; key files
    by any name in the path globs; `rm` asks only for a recursive flag of its own; Add rule's
    line is the new rule's; `disable` in a project's file is an error (only yours can).
  - Three rounds in a row with severe findings again: paused for the user (see below).

## The user's test (2026-12-08)

- Chat: the canvas's timeline (a circle per tool call, a line between; running, waiting,
  blocked), thinking with its seconds and Claude's star spinner, a working indicator, the reply
  revealed smoothly with a caret.
- A Terminal session showed a chat read from Claude's transcript by default (a Chat/Terminal
  switch). The transcript only gets whole messages: no streaming, no thinking, which read as
  "the chat doesn't stream". Terminal sessions show the terminal now, no switch (the decision of
  PR 3); the streaming chat is a Chat session's.
- **Final round** (4 severe, 1 not severe, 2 nits; all fixed but the two follow-ups):
  - Severe: git's own options before `push` hid a force push (`git -C . push --force`); a
    `+ref` force push wasn't seen. Both push rules allow options before `push`, `+ref` forces.
  - Severe: an allow covered a redirection (`npm test > ~/.bashrc`). An allow never covers a
    command with a redirection to or from a file (`2>&1` is fine).
  - Severe: a huge glob in an untrusted file could still stall the gate. A value in a rule is
    1 KB at most, and a glob whose cost (pattern × text) passes a bound says no.
  - Severe: a page switch could write over a `policy.yml` hexmap can't read (too large, not a
    regular file), wiping the user's rules. Main never writes over one.
  - Fixed: a chat in a symlinked folder finds its transcript (Claude names the folder after the
    real cwd).
  - Follow-ups: the terminal hook realpaths every known root on each call (main can store
    them real); the presets name Claude's tools (move to the agent modules with Codex's gate).
- Where this leaves the gate: every round since the redesign found one more shape of shell
  command or one more untrusted input. Each was fixed where it lives, and the design fails safe
  (block and ask on any part, allow only for plain commands, nothing from an untrusted file can
  approve or stall). A real shell parser is the next step past the prototype.
