# PR 11: Hanken Grotesk for the app's chrome

## What

- The chrome font (sidebar, tabs, pages, dialogs: `--chrome-font`) is Hanken Grotesk, in place of
  Inter: the user's choice. Bundled with `@fontsource/hanken-grotesk`, pinned (5.3.1) as Inter
  was (400, 500, 600); `@fontsource/inter` removed.
- Monospace unchanged: JetBrains Mono for commands and paths, FiraCode Nerd Font Mono in the
  terminal.
- CLAUDE.md and DESIGN.md say Hanken Grotesk.

## Scope

`package.json` / lock, `src/main.tsx` (imports), `src/App.css` (`--chrome-font`), docs.

## Shortcuts

- Its subsets are Latin, Latin Extended, Cyrillic Extended and Vietnamese: basic Cyrillic and
  Greek (Inter had them) fall back to the system font.
- Its line height (1.30em, Inter's ~1.21) makes rows with `line-height: normal` ~1px taller.
- An open project shows a caret, not its filled icon, so the project you're in isn't marked while
  it's open (from PR 9, the user's design).
- `.topbar`'s first rule (46px) is overridden at the end of `App.css` (38px); left as is.
- The remote-control page (`src/remote/`) keeps Geist, as before (asked the user).
- The design canvas still shows Inter: it belongs to another organization, not reachable from
  this account.

## Checked

Built app: the three weights load (`document.fonts`), the computed chrome font is Hanken Grotesk,
the Map and sidebar render in it. PR 9's and PR 10's alignments re-measured: unchanged (icons
centred at the nav's x, tab content and the bar's buttons at 21.5px).

## Review rounds

1. `/code-review high`: no severe (8 nits, covering also PR 9/10's lines). Fixed: the font
   version pinned; PROTOTYPE.md's two "Inter" lines; this plan committed. Re-measured the
   alignments (taller line height: unchanged). Noted in Shortcuts: the missing Cyrillic/Greek
   subsets, the taller rows, the open project's marker, the double `.topbar` height, the canvas.
   Rounds end.
