<p align="center">
  <img src="docs/media/hexmap/icon.png" alt="hexmap" width="128" height="128" />
</p>

<h1 align="center">hexmap</h1>

<p align="center">A map of your coding agents, a gate in front of what they do, and a place to run them.</p>

<p align="center"><sub>Works with <b>Claude Code</b>, <b>Codex</b> and <b>OpenCode</b>.</sub></p>

<p align="center">
  <img src="docs/media/hexmap/main.jpg" alt="hexmap's Map: seven projects as hexagons coloured by state (needs you, working, blocked, idle), the projects sidebar with their sessions, and a Needs you column with Allow / Deny cards for a command that deletes files and a push to a protected branch" width="100%" />
</p>

**hexmap** shows every project where Claude Code, Codex or OpenCode is at work, with its pull
requests and agent sessions. Each action an agent takes (a command, a file edit, a tool call)
is checked against your rules first: hexmap allows it, blocks it, or asks you. You can start
sessions from it too, and read each one as a chat or in the agent's own terminal.

Status: prototype. The screens below come from the design canvas, which the app follows; the
table at the end says what runs today.

## A closer look

<table>
  <tr>
    <td colspan="2"><b>A project and its agents.</b> Open a hexagon and the project sits in the middle, with its pull requests and agent sessions around it. Lines show which agent works on which PR, sub-agents hang off their parent, and a card's colour is its state. Click an agent for its panel: branch, PR, how full its context is, the question it is waiting on, the rules that apply to it, and its last actions.<br /><br /><img src="docs/media/hexmap/project.jpg" width="100%" alt="Project map for checkout-web: the project hexagon in the centre, PR cards (#482 checks failing, #479 ready to merge, #470 draft) and agent cards around it, and an agent panel on the right with an Allow once / Always here / Deny card for rm -rf ./dist" /></td>
  </tr>
  <tr>
    <td width="42%"><img src="docs/media/hexmap/project-session.jpg" width="100%" alt="Agent panel, Session tab: PR, branch, worktree, model, context broken down by part, sub-agents, MCP servers and skills used" /></td>
    <td><b>What a session is made of.</b> The Session tab lists its branch, worktree and model, its context split into messages, tools, memory files and skills, the sub-agents it started, and which MCP servers and skills it actually used out of the ones loaded.</td>
  </tr>
  <tr>
    <td colspan="2"><b>Chat sessions.</b> A chat runs the agent headless and shows the conversation with each tool call on its own line: what was read, edited and run, and what a rule blocked. When a rule asks, the question sits in the timeline with the command and the rule that matched. Changed files, the PR and the session's rule counts stay on the right.<br /><br /><img src="docs/media/hexmap/chat.jpg" width="100%" alt="Chat session: a user message, Claude's tool calls (Read, a blocked Read of .env.local, Edit, Bash, Agent) and a waiting card for rm -rf ./dist && pnpm build, with changed files, PR and rule counts on the right" /></td>
  </tr>
  <tr>
    <td width="42%"><img src="docs/media/hexmap/terminal.jpg" width="100%" alt="Terminal session: the Claude Code TUI on the left, a shell running pnpm dev on the right, and an Allow once / Deny strip above for the waiting command" /></td>
    <td><b>Terminal sessions.</b> Or run the agent's own TUI, with a shell beside it. The gate still applies: a waiting command shows as a strip above the terminal with Allow and Deny.</td>
  </tr>
  <tr>
    <td colspan="2"><b>Approvals.</b> Everything waiting on you, across projects and agents. Each request says what the command does in plain words, why the agent wants it, and which rule asked. Allow once, always allow in that project, or deny with a note the agent reads. Unanswered requests go back to the agent's own prompt after 5 minutes, so an agent never hangs on hexmap.<br /><br /><img src="docs/media/hexmap/approvals.jpg" width="100%" alt="Approvals: two waiting requests and three answered today on the left; on the right, Claude wants to run rm -rf ./dist && pnpm build, with what it does, why, the rule that asked, a note field and Allow once / Always allow / Deny" /></td>
  </tr>
  <tr>
    <td colspan="2"><b>Policies.</b> Rules for secrets, commands, git, files and the network, checked before every tool call. Start from Relaxed, Balanced or Strict, switch rules on and off, and see how often each one fired this week. Test an action against the rules before an agent tries it. The rules live in <code>.hexmap/policy.yml</code>; when rules disagree, Block wins over Ask and Ask over Allow.<br /><br /><img src="docs/media/hexmap/policies.jpg" width="100%" alt="Policies: Relaxed / Balanced / Strict presets, a table of rules grouped by Secrets, Commands, Git, Files and Network with Block / Ask / Allow outcomes and 7-day counts, and a Test an action box showing git push --force blocked" /></td>
  </tr>
  <tr>
    <td width="42%"><img src="docs/media/hexmap/activity.jpg" width="100%" alt="Activity log: time, agent and project, action, outcome (waiting, allowed, blocked, denied) and who decided" /></td>
    <td><b>Activity.</b> Every checked action, its outcome, and who decided: a rule, you, or a timeout. Filter by project, agent or outcome, and export it. It stays on your computer for 30 days.</td>
  </tr>
  <tr>
    <td width="42%"><img src="docs/media/hexmap/new-session.jpg" width="100%" alt="New session dialog: project, Claude Code / Codex / OpenCode / Terminal, open as chat or terminal, its own worktree or the project folder, branch name and first message" /></td>
    <td><b>New session.</b> Pick a project, an agent (or a plain terminal), chat or terminal, and where it works: its own git worktree, so it never touches another session's files, or the project folder.</td>
  </tr>
</table>

## Where it's going

<p align="center">
  <img src="docs/media/hexmap/deck-layers.jpg" width="80%" alt="hexmap has three layers: Workspace (run Claude Code, Codex and OpenCode, many chat or terminal sessions per project), Graph (people, machines, agents, tasks and projects, fed by a CLI and MCP) and Control (observe every session, answer asks, set policy for the team)" />
</p>

The workspace and the gate are the first layer. Next, agents report in themselves: a CLI and
MCP verbs let an agent put its own card on the map and link what it makes (a PR, a doc). After
that, the map spans a team: every machine on the tailnet, messages to people and agents, and
team policies.

<table>
  <tr>
    <td width="50%"><img src="docs/media/hexmap/map-team.jpg" width="100%" alt="Map zoomed out to the team: people and their machines, linked to the projects their agents work on, with a project panel on the right" /><br /><b>The team on one map.</b> People, their machines and the projects their agents work on.</td>
    <td width="50%"><img src="docs/media/hexmap/network.jpg" width="100%" alt="Network: people, machines, agent sessions, tasks and projects as a graph, with the policy gate on each agent and a message thread with Codex on the right" /><br /><b>The network.</b> Who runs which agent, on which machine, for which task. Message any person or agent from its node.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/media/hexmap/control.jpg" width="100%" alt="Control plane: people online, machines, agent sessions and tool calls checked; who is on what; policy gate counts per rule; epics and a live feed" /><br /><b>Control plane.</b> The whole team at a glance: who is on what, what the gate decided today, and a live feed.</td>
  </tr>
</table>

## What runs today

|                             | Claude Code | Codex   | OpenCode |
| --------------------------- | ----------- | ------- | -------- |
| On the map, status, sidebar | yes         | yes     | yes      |
| Terminal sessions           | yes         | yes     | yes      |
| Chat sessions (headless)    | yes         | not yet | not yet  |
| Policy gate                 | yes         | not yet | not yet  |
| Approvals and Activity      | yes         | not yet | not yet  |
| Agents report in (CLI, MCP) | next        | next    | next     |

## Build from source

```
make install   # deps, native modules, git hooks
make run       # the app in dev mode
```

`make help` lists every target. Design: [docs/architecture/DESIGN.md](docs/architecture/DESIGN.md).
Plan: [docs/plan/active/PROTOTYPE.md](docs/plan/active/PROTOTYPE.md).

hexmap started as a fork of [minmux](https://github.com/vcmf/minmux), and reuses its terminal and
agent integrations.
