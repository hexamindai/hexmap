# minmux — Performance & Load Testing

Companion to [ROADMAP.md](../plan/done/MINMUX_ROADMAP.md) M3.6 Track B. This is the **methodology + baselines**;
optimizations land against these numbers (measure → fix → re-measure, never optimize blind).

## How to run

```
MINMUX_PERF=1 make run     # runs the suite once on launch, prints a [PERF] JSON line to stdout
```

Or, in DevTools console of a normal run: `await window.__minmuxPerf()`.

The harness lives in [`src/lib/perf.ts`](./src/lib/perf.ts) (dev-only; gated by `MINMUX_PERF`, never
runs in normal use). It uses the real Electron renderer (real WebGL) and the real `node-pty`/IPC path.

## What it measures

| Scenario                  | Path exercised                                                                                                        | Metric                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **renderer**              | `term.write` → xterm parse → WebGL (no PTY/IPC)                                                                       | MB/s to drain 20 MB                                  |
| **e2e**                   | shell → node-pty → **main→renderer IPC** → write                                                                      | MB/s + **IPC message count**                         |
| **input**                 | key → PTY → shell echo → IPC → xterm parse                                                                            | ms p50 / p95 / max (200 keys)                        |
| **input under load**      | the same, while a second PTY runs a firehose                                                                          | ms p50 / p95 / max                                   |
| **input beside markdown** | the same, while a markdown Preview re-renders (worker render + block patch), 100 KB every 200 ms and 900 KB every 2 s | ms p50 / p95 / max + the Preview's write / render ms |
| **idle**                  | app sitting still (git poll, clock, status timers)                                                                    | main/renderer CPU %                                  |
| **memory**                | RSS per process after the run                                                                                         | main / renderer / GPU MB                             |

`app.getAppMetrics()` (main) supplies CPU/RSS. The e2e generator is a deterministic
`yes | head -n N` firehose bracketed by concatenation-built markers (so the shell's echo of the
command line doesn't trip the timing — see the comment in `perf.ts`).

## Baselines

Machine: Apple Silicon MacBook Pro, macOS, zsh (with shell integration). Dev build.

**Output IPC coalescing — fair A/B** (interleaved, same machine state; `MINMUX_NO_COALESCE=1` toggles
the old per-chunk path). This is the honest comparison; absolute MB/s drifts with machine load, so
compare the two columns to each other, not across sessions.

| Metric (14.5 MB firehose) | per-chunk (before) | **coalesced (after)** | Δ           |
| ------------------------- | ------------------ | --------------------- | ----------- |
| End-to-end throughput     | ~21 MB/s           | **~34 MB/s**          | **1.6× ↑**  |
| IPC messages              | ~17,700            | **~108**              | **≈165× ↓** |

Other baselines (2026-07-08):

| Metric                         | Value                  | Notes                                  |
| ------------------------------ | ---------------------- | -------------------------------------- |
| Renderer throughput            | **~49 MB/s**           | 20 MB via xterm+WebGL (no PTY/IPC)     |
| Idle CPU (main / renderer)     | **0% / 0%**            | background timers are effectively free |
| Memory (main / renderer / GPU) | **~140 / 250 / 80 MB** | ~480 MB total (Electron baseline)      |

**Keystroke latency** (2026-11-20, first baseline, measured before the workdir-objects epic's
entry-ids refactor and after it, interleaved, three runs each; zsh with shell integration, 200
keys 15 ms apart, Ctrl-U every 20 keys; "under load" keeps `yes` running in a second PTY for the
whole loop; a key's echo is matched with escape sequences stripped):

| Metric                     | before                 | after                  |
| -------------------------- | ---------------------- | ---------------------- |
| Input p50 / p95            | 5.7–6.0 / 11.9–14.9 ms | 5.8–6.1 / 13.9–15.2 ms |
| Input under load p50 / p95 | 5.0–5.3 / 9.7–13.0 ms  | 4.9–5.3 / 8.7–10.3 ms  |
| Keys with no echo in 1 s   | 0                      | 0                      |

p50 is steady; p95 and max swing from run to run on both builds, so compare ranges over several
interleaved runs, never one run against another.

**Typing beside a markdown Preview** (2026-11-23, markdown epic). A synthetic plan (sections with
prose, a task list, a table, highlighted code and inline math; 100 KB is about 470 KB of HTML,
900 KB about 4.2 MB) gains a section at the top on each re-render, the Preview scrolled to its
middle, at the fastest each size re-reads. "whole" wrote the full HTML each time; "patched"
replaces only the changed blocks (`lib/markdown-patch.ts`). Two or three runs each:

| Metric                             | terminal alone   | 100 KB, whole | 100 KB, patched | 900 KB, whole | 900 KB, patched |
| ---------------------------------- | ---------------- | ------------- | --------------- | ------------- | --------------- |
| Input p50 / p95                    | 5.0–6.0 / 5.3–10 | 5.1 / 6.3     | 5.1 / 5.5–6.4   | 5.1 / 6.2     | 5.0 / 5.4–5.7   |
| Input max                          | 10–29            | 27            | 9.5–40          | **213**       | 13–40           |
| Preview write, per update (p50)    |                  | 14.5          | **2.4–3.3**     | 145           | **19–29**       |
| Preview write, first (file opened) |                  |               | ~14             |               | ~110            |

The worker's render (text in, blocks back) takes 20–30 ms for 100 KB and ~160 ms for 900 KB, off
the main thread.

## Findings & next steps

1. **IPC coalescing — done ✅.** Batching PTY output in main (`electron/coalescer.ts`, 4 ms / 256 KB
   flush) cut messages ~165× and raised throughput ~1.6× (numbers above). The message-count drop also
   slashes per-byte CPU, which matters most with **many concurrent busy panes**. Toggle the old path
   with `MINMUX_NO_COALESCE=1` for regression A/Bs.
2. **Flow control (next candidate).** Under a sustained firehose, pause `node-pty` when xterm's
   `write()` callback backlog grows and resume when drained, so the PTY can't outrun the renderer /
   balloon memory. Measure first — may not be worth it now that message overhead is gone.
3. **Idle is already fine** — no action; keep it that way as features add timers.
4. **Not yet measured** (add scenarios as needed): N-busy-panes CPU/RSS scaling,
   huge-repo git-poll cost, and React re-render counts under high-frequency status updates.

## hexmap baselines (2026-12-10, PR 7)

hexmap's own benches drive the built app in the `bench` profile: `node bench/<name>.mjs`
(`docs/plan/active/PR7_BENCH_SOAK.md` says what each answers). Apple Silicon MacBook Pro.

**minmux's suite on hexmap** (`bench/suite.mjs`): the terminals are as fast as minmux's.

| Metric                     | hexmap             | minmux baseline above  |
| -------------------------- | ------------------ | ---------------------- |
| Renderer throughput        | 47.6 MB/s          | ~49 MB/s               |
| Input p50 / p95 / max      | 5.4 / 13.3 / 47 ms | 5.8–6.1 / 13.9–15.2 ms |
| Input under load p50 / p95 | 4.1 / 6.5 ms       | 4.9–5.3 / 8.7–10.3 ms  |
| Idle CPU (main / renderer) | 0% / 0%            | 0% / 0%                |
| RSS main / renderer / GPU  | 161 / 359 / 81 MB  | ~140 / 250 / 80 MB     |

The renderer is ~100 MB heavier than minmux's: the Map, chats and Policies pages.

**The soak** (`bench/soak.mjs`: 12 terminal agents' hook events, 3 chats looping turns, views
switched every 15 s; sampled each minute on the Map):

| Metric                        | 60 min (12-09)   | 20 min, profiled (12-10) | Pass      |
| ----------------------------- | ---------------- | ------------------------ | --------- |
| Renderer / main heap after GC | +1.9 / +1.8 MB/h | +2.8 / +2.3 MB/h         | < 5 MB/h  |
| Main loop p99 (worst minute)  | 6 ms             | 4.4 ms                   | < 20 ms   |
| Typing p95 (worst probe)      | 10.4 ms          | 9.7 ms                   | < 2× idle |
| CPU main / renderer (mean)    | 1% / 0.4%        | 1% / 0.3%                | —         |
| Idle CPU, Map shown           | 1.1%             | 0.9%                     | < 2%      |

**Main's stalls.** `--profile 1` profiles main and matches each event-loop stall (≥ 30 ms) to
what main ran meanwhile. Its JS stalled only on spawns: the git and gh polls start ~35 processes
a minute, each blocking main 2.6 ms at p50, 12.6 ms at p99, 29 ms at worst (2.3 s in 22 min).
They now spawn in a worker thread (`electron/exec-off.ts`): 1 ms of spawning left on main, main
16% less busy. The stalls that remain (30–100 ms, about one a minute) come with main's JS idle:
native work on Chromium's UI thread, and macOS's App Nap delaying timers of a window not in
front (with App Nap off, `--nap 0`: 18 → 13 in 10 minutes, worst 105 → 77 ms). Typing doesn't
feel them (p95 5–10 ms all along).

**The Map's graph, panning and pinching fast** (in-page frame times and a Chrome trace; CPU
throttled 4× to stand in for a busy machine; "mixed" = pans and zooms in turn, 3 s):

| mixed phase           | paint  | raster | GPU busy | dropped frames | GPU stalls |
| --------------------- | ------ | ------ | -------- | -------------- | ---------- |
| dot grid as CSS (was) | 380 ms | 172 ms | 41%      | 14             | 19–38 ms   |
| no dot grid (#11)     | 120 ms | 43 ms  | 17%      | 0              | none       |

The card's dot background repainted the whole card on every pan and zoom step; it's gone. A
blur glow on the open project made no measurable difference.
