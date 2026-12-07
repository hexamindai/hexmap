# hexmap docs

hexmap starts as a copy of minmux (see the root `CLAUDE.md`), so most of the architecture
documents describe minmux's code, which is now hexmap's.

## Architecture (`architecture/`)

- [DESIGN.md](architecture/DESIGN.md): what hexmap is, its screens, the policy gate, its target architecture.
- [ARCHITECTURE.md](architecture/ARCHITECTURE.md): how the app is built (from minmux).
- [GOTCHAS.md](architecture/GOTCHAS.md): landmines and their fixes.
- [PERF.md](architecture/PERF.md): the performance harness and measurements.
- [TESTING.md](architecture/TESTING.md): the quality bar.
- [CONFIGURATION.md](architecture/CONFIGURATION.md), [SSH.md](architecture/SSH.md).
- [features/](architecture/features/): one design document per feature (agents panel, fleet
  graph, remote control, file editing, ...).

## Plans (`plan/`)

- `plan/active/`: plans in progress. [PROTOTYPE.md](plan/active/PROTOTYPE.md) is the whole
  prototype (steps, pull requests, risks); one file per pull request next to it.
- `plan/done/`: finished plans, moved here when their work is merged (minmux's roadmap is there).
