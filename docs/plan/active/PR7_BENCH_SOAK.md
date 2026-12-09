# PR 7: Benchmarks and a soak test (before Codex and OpenCode)

The user's ask (2026-12-09): be sure hexmap can be their everyday working app: it doesn't leak
memory, doesn't eat CPU when idle, and never slows typing or the agents. Measure first, then fix
what the numbers show, then keep the scripts so every later PR can re-run them.

## What runs

Everything drives the **built app** (`npx electron-vite build`) through the run-hexmap driver:
its own profile (`bench`), a throwaway HOME, never the user's. Nothing new ships in the app.
Scripts live in `bench/` and write a JSON report plus a one-screen summary.

| Script               | What it answers                                     | How                                                                                         |
| -------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `bench/suite.mjs`    | Did hexmap slow the terminals? (minmux's own suite) | `HEXMAP_PERF=1`: throughput, typing latency (also under load), idle CPU, RSS                |
| `bench/soak.mjs`     | Does memory grow? Does main ever block?             | N agents' hook events, K streaming chats, views switched, for D minutes; sampled per minute |
| `bench/gate.mjs`     | What does the policy gate add to each tool call?    | the terminal hook (`policy-gate.cjs`, a process per call) and the engine alone, p50/p95     |
| `bench/activity.mjs` | Does a big log slow Activity or main?               | 30 days of logs (100k rows), Activity open and polling, main's event-loop delay             |

**Sampled each minute in the soak:** each process's memory (main, renderer, GPU: `getAppMetrics`),
the renderer's JS heap after a forced GC (a real leak survives GC), DOM nodes, CPU %, and main's
event-loop delay (p99, max; `monitorEventLoopDelay`). Typing latency is probed every few minutes
while it runs.

**The verdict:** a straight-line fit over the second half of the run (the first half warms up);
memory growing faster than a set rate per hour fails. Thresholds:

| Metric                              | Pass                    |
| ----------------------------------- | ----------------------- |
| Renderer heap after GC, growth      | < 5 MB / hour           |
| Total RSS, growth                   | < 30 MB / hour          |
| Main event-loop delay, p99          | < 20 ms (max < 100 ms)  |
| Typing latency p95 during the soak  | < 2× the idle p95       |
| Idle CPU, Map open, nothing moving  | < 2 % (main + renderer) |
| Gate, per tool call (terminal hook) | p95 < 150 ms            |

The soak's load, by default: 15 terminal agents across 4 projects (events every 2 to 10 s each:
tools, sub-agents, asks, stops), 3 chats looping turns (the demo's claude: thinking, streaming,
tool calls, gate decisions), the Map, Approvals and Activity shown in turn. `--minutes 60` by
default; `--minutes 5` for a quick check.

## Then

Fix what fails (each fix measured again), write the baselines into
`docs/architecture/PERF.md` (hexmap's section), and log them here.

## Shortcuts

- No CI job yet (macOS runners and GPU make the numbers noisy); the scripts are run by hand,
  before each PR that touches the main process, the renderer's polling, or the chats.
- Real agents aren't in the loop (hook events and the demo's claude stand in): the load is
  hexmap's, which is what's measured.
