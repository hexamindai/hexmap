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

The soak's load, by default: 12 terminal agents across 4 projects (events every 2 to 10 s each:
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

## Results so far (2026-12-09, Apple Silicon, built app)

- **Gate** (`bench/gate.mjs`, 150 calls): 35 ms p50 / 41 ms p95 per tool call; `node -e ""` alone
  is 29 ms, so the gate's own work is ~6 ms. 200 more rules: +1 ms. Pass.
- **Activity** (`bench/activity.mjs`, 100k rows, 23 MB): first read 18 ms, cached 14 ms (reads
  stop at 5,000 rows); main's worst stall 49 ms. Found: the page drew all 5,000 rows (115k DOM
  nodes, 55 MB heap, redrawn each 10 s poll). Fixed: 20 rows, then 10 more a click; a poll with
  nothing new keeps the rows (874 nodes, 19 MB).
- **Soak** (`bench/soak.mjs`, 60 min, 12 terminal agents, 3 chats):
  - JS heaps after GC: renderer +1.9 MB/h, main +1.8 MB/h, 15–18 MB all hour: no leak.
  - Typing p95 5.6–10.4 ms (15.2 once, while the load started). CPU: main 1%, renderer 0.4%.
  - Main's loop p99 ≤ 6 ms; 5 stalls of 60–107 ms in the hour (min 1, 11, 16, 35, 54).
  - Total RSS 276–384 MB, depending on the view shown when sampled: the bench's RSS slope
    (52.8 MB/h) is noise from that.
- Stall probe fix: `monitorEventLoopDelay` at 10 ms resolution reads ~10 ms idle; 1 ms now.

## Follow-ups done (2026-12-10, branch perf/pr7-followups; numbers in PERF.md)

1. Samples are taken on the Map. Its DOM holds at 1.3–1.4k nodes for the run.
2. Main's stalls profiled (`--profile 1`): its JS stalled only on spawning the git and gh polls
   (~35 a minute, up to 29 ms each). Read-only polls spawn in a worker thread now
   (`electron/exec-off.ts`); the PR dashboard, which writes, keeps execFile on main. What's
   left happens with main's JS idle: Chromium's native work and App Nap (see PERF.md).
3. Long chats: both chat views show the latest 60 rows and "Show earlier"; the window holds
   while the user reads up and follows at the bottom (checked in the app: 80 rows held as the
   reply streamed in).
4. `bench/suite.mjs`: the terminals match minmux's baselines. The sidebar's right column is
   fine (screenshot: counts aligned, the scrollbar in its own gutter).
5. Baselines in `docs/architecture/PERF.md` (hexmap's section). Also: the Map's dot grid went
   (#11: it repainted the card on every pan and zoom step).

The last 60-minute soak was cut at minute 31 (its window closed from outside, with other
demos running beside it); its heaps held (renderer 15.9 → 16.7 MB, main 15.1 → 15.8 MB).

## Review rounds (2026-12-10, the follow-ups)

- **Round 1: severe.** A worker's death during a gh write (stdin) reported a failure while the
  comment may have posted (a retry posts twice): writes stayed on main. Also: a crash loop
  fell back to main only if the worker failed to construct; the chat window slid away rows
  the user had opened; the history note contradicted Show earlier; the bench's probe and
  profile counted in the idle CPU.
- **Round 2: severe.** A write without stdin (`gh pr edit --add-reviewer`) could run twice
  when the worker died (re-run on main). Redesigned: only read-only polls use the worker; the
  PR dashboard went back to execFile. Also: the probe's flag was read from the wrong
  argument; the chat window snapped back when its first row left a terminal chat's tail.
- **Round 3: no severe; the rounds end.** Fixed: a dead worker's read runs again on main (no
  "no PR" cached for 2 minutes); `messageerror` counts as the worker gone; any hold lets go at
  the bottom; the hold is checked when sliding starts and finds its row by the items in it; a
  timeline cut by the window keeps its key; the profile analysis is linear.

## Next

- A full 60-minute soak with nothing else running, to confirm the heaps over the hour.
- Then Codex and OpenCode (PROTOTYPE.md step 11).

## Review round (2026-12-09, the 13 commits after PR 6's rounds: 191ddef..)

No severe finding: the rounds end. 2 important, 7 nits, all fixed:

- Important: the benches needed the untracked `demo/`: their claude and rules now live in
  `bench/fixtures/`. Ctrl/cmd + mouse wheel zoomed twice as hard: the faster rate is for a
  pinch's small deltas only, a notch keeps the gentle one.
- Nits: a compaction clears the biggest read; the benches exit 1 on a failed check (and the
  gate bench checks the 200 rules were compiled); the soak checks idle CPU (Map shown, a
  minute, agents stopped); the Activity log's mix has every outcome and agent; the folded
  rail's fullscreen read can't overwrite a newer push; docstrings back on their symbols; a
  tab's × shows on the active tab and to the keyboard (faded, never hidden).
