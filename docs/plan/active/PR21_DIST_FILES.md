# PR 21: keep dev-only folders out of the packaged app

The installed app exited at launch with no message (2026-12-14). `electron-builder.yml` packed
`files: "**/*"`: the benches' and the demo's run folders went into `app.asar` (5,700 files,
571 MB) and its index no longer matched its contents (`main.js` extracted from the middle of
another file), so Electron couldn't load the main script. A demo writing to its run folder
while the app was packed is the likely trigger.

**Fix:** dev-only folders are excluded in electron-builder's pruning form (`{,/**/*}`), so they
are never walked: `.claude` (agents' worktrees), `.vscode`, `bench`, `demo`, `demo-video`,
`docs`, `coverage`, `scripts`, `logs`, `src`, `electron` (built into `out/`), every `.runs`
folder and `*.log`. Nothing the app reads at runtime lives there (it reads `out/` and its config
folder).

**Checked:** `app.asar` 95 MB, its `package.json` reads back, the installed app starts and stays
up.

**Shortcut:** still a deny-list. An allow-list (`out/`, `package.json`, the production
`node_modules`) would be tighter, but needs every runtime path checked in a packaged build.

## Review rounds

- **Round 1 (2026-12-14): no severe.** 4 nits, all fixed: the pruning form instead of `/**`
  (an excluded folder was still walked, so a file deleted mid-pack failed the build); `.claude`,
  `src`, `electron`, `.vscode`, logs left out too; `release` dropped (electron-builder leaves
  its own output out); this plan.

## Follow-up: site/ (2026-12-16)

The landing page (#22) added `site/`, its own Next app; its `.next` build went into the asar
(300 MB). `site` joins the dev-only folders. **Checked:** `app.asar` 90 MB, no `site/` in it,
the installed app starts.
