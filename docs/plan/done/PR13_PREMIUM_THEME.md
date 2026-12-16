# PR 13: colours from tokens only, and the wallpaper frame

## What

- **No hard-coded colours in the UI.** The only literal colours live in
  `src/settings/themes.ts`: each theme's base tokens, plus (new) `surface`, `onBrand` and a
  `wall` set for themes with a wallpaper. `src/tokens.css` derives the semantic names everything
  paints with (`--card`, `--tint`, `--line`, `--lift`, `--st-needs[-text|-tint|-line]`,
  `--st-blocked-*`, `--st-working`, `--st-idle`, `--code-bg`…) from them with `color-mix`, so
  every theme, light and dark, gets them. The map's and the Policies page's light-only hex
  palettes (`map-page.css`, `policies-page.css`) are now names for those tokens.
- **Surfaces swap colours.** `[data-surface="wallpaper"]` (the sidebar and its rail) replaces
  the base tokens with the theme's `wall` ones (light text, lighter status colours, white main
  action); the derived tokens are re-declared on every `[data-surface]`, so they follow. Dark
  mode is the same mechanism at the root.
- **The new look (design canvas "premium pass", `~/workspace/present/hexmap-vision-premium.html`):**
  the window sits on the theme's wallpaper (hexmap: plum to peach; dimmed in dark), the
  sidebar is drawn on it, the work on one rounded panel inset 8 px. Cards lose their outlines
  (tone + a soft lift); chips and quiet buttons are tints. Colour only where it asks for you:
  amber (needs you), red (blocked); working is a muted dot, never green text, rings, badges or
  lines; allowed rules are grey. Project hexagons: one outline instead of three nested ones
  (user, 2026-12-16, replacing the 2026-12-07 nested rings). Graph edges grey, the selected
  path in the brand colour. Themes without a wallpaper keep the same frame in a plain tone.
- Native window colour and the first-paint cache carry the wallpaper (`windowColor`,
  `data-wallpaper`), so a launch doesn't flash the old background.

## Exceptions (literal colours that stay)

Agent brand marks and colours (`agent-marks.tsx`, `agent-kinds.ts`), the per-session `/color`
palette (`session-color.ts`), GitHub label colours (data), SVG mask black/white, the QR code's
white ground, and the first-paint defaults in `App.css` / `tokens.css` (copies of hexmap Light).

## Perf

The wallpaper is a static gradient: painted once. The only blur is the sidebar's sticky Remote
header (small, moves only when the sidebar list scrolls). The work panel is opaque, so panning
the map composites nothing over the gradient.

## Checked

The cut-off first tab the user saw: `.main-col` had `overflow: hidden`, which a
`scrollIntoView` can still scroll, sliding the panel's content under its own edge; it is
`overflow: clip` now (scroll stays 0 after opening sessions, checked in the built app).

Built app on the demo (`demo/demo.mjs` flow): Map, Approvals, Policies, Activity, a terminal
session, a chat; hexmap Light, hexmap Dark, Tokyo Night (no wallpaper). Unit tests: `themeVars`
(wall tokens set / reset to `initial`, fallbacks), `windowColor`, `data-wallpaper`.

## Follow-ups

- The design canvas (`~/workspace/present/hexmap-vision.html`, all 23 boards) shows the new
  look (the screens baked from the premium pass; the old one kept as
  `hexmap-vision-before-premium.html`). The older published artifact canvas (10 boards) is
  not updated yet.
- Chat tool results keep their green "passed" / check marks (content, not status chrome).

## Review rounds

1. `/code-review high`: no findings. Rounds end.
