# PR 10: a shorter tab bar, its buttons in line with the tabs

## What

- The tab bar is 38px (was 42), its tabs 31px (32 active, was 34/35).
- The new-tab `+` / `⌄` and the bell were centred in the whole bar while the tabs sit on its
  bottom edge: 4.5px above the tabs' titles. Now the tabs fill the bar under a 6px top padding and
  a bottom padding per state centres their content: tab icons, titles, × and the bar's buttons all
  at 21.5px in the built app (active and inactive tabs measured).

## Scope

`src/App.css` only. No logic change.

## Shortcuts

- The design canvas isn't updated: it belongs to another organization, not reachable from this
  account.
- Windows / Linux window controls not checked (not targeted yet).

## Review rounds

1. `/code-review high`: no severe. Nits: titles still 0.5–1px off the buttons → per-state bottom
   padding (3px, 2px active), measured exact; the comment's macOS window-button claim → corrected;
   no plan → this file; canvas → see Shortcuts. Pre-existing: the "Top bar (46px)" header →
   points at the 38px override. Rounds end.
