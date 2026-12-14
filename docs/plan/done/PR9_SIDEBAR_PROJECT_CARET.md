# PR 9: one slot for a project's icon and caret

## What

- A project row has one slot instead of a caret plus a hexagon. Folded: the project icon (status
  colour, filled when you're in it); pointed at or keyboard-focused, it turns into a caret right.
  Open: a caret down. Both carets take the project's status colour. Clicking the slot folds or
  opens; clicking the name opens the project as before.
- The sidebar lines up in one column: project slots, the Remote caret and the machine carets are
  centred under the nav icons (18px), their labels start where the nav labels do (36px), and a
  project's sessions start at its name.

## Scope

`src/components/sidebar.tsx`, `src/components/remote-section.tsx`, `src/App.css`, DESIGN.md
§Projects. No logic change.

## Shortcuts

- An open project shows a caret, not the hexagon, so its "you're here" fill isn't shown while it's
  open (the user's choice; the status colour stays, on the caret).
- The design canvas isn't updated: it belongs to another organization, not reachable from this
  account.

## Review rounds

1. `/code-review high`: no severe. Important (not severe, the user's design): an open project
   lost its status colour → carets take the status colour. Nits: hover on the whole row hid the
   status → the swap is on the slot only; machine carets off the new column → aligned; no plan or
   DESIGN.md update → this file, DESIGN.md §Projects. Rounds end.
