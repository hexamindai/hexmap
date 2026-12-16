# PR 14: no neutral borders

## What

PR 13's look took the borders off the map, Policies and the frame; the rest of the app still
drew grey lines: tab outlines, header underlines, the line down each side panel, outlined
buttons, chips, fields and cards. This finishes the job with one rule:

- **Neutral borders go.** (`--border`, `--border2`, `--line`, `--line-strong`, `--map-line`,
  `--pol-rowline`, and the `inset 0 0 0 1px` rings that drew the same thing.)
  - a divider (one side): removed; regions separate by tone and space. Side panels (the
    agents/diff panel, the chat's session panel, the fleet panel) sit on `--card`.
  - an outlined control, chip or field: its border turns transparent (so focus and selected
    colours still land without a layout shift) and it gets a `--tint` fill;
  - a card: `--card` plus `--lift`; a menu, tooltip or dialog: `--lift-high`;
  - a picked segment or option: `--lift` or `--brand-tint`, not a ring. The active tab is the
    exception the user asked for: a `--line` hairline round its top and an upward shadow (a
    pane-coloured tab on a bar of nearly the same colour was hard to find).
- **Coloured borders stay**: they're the one accent. Needs you (amber), blocked (red), a
  selected item or a focused field (brand), as the canvas draws them.
- **Content keeps its lines**: markdown tables and quotes, diff gutters, thread rails, the
  editor's cursor, status glyphs, the rings between overlapping avatars.

Done by a script over the stylesheets (the rule above, by selector), then by hand for the rings,
the PR graph's card overrides and the theme preview's inline outline.

## Checked

Built app on the demo, hexmap Light and Dark: Map, Approvals, Policies, Activity, a chat, a
terminal with the agents panel, Settings, New session. Unit tests: 3560 pass.

## Review rounds

1. `/code-review high`: no findings. Rounds end.
