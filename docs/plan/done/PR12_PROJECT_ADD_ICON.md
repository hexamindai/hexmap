# PR 12: a "new project" icon from the project hexagon

## What

- The sidebar's Projects header button drew a folder with a plus (Phosphor's FolderPlus); the
  user found it off. It's now our own `ProjectAddIcon`: the Core project hexagon with a plus
  where its dot is (option A of three drawn: A plus in the hexagon, B hexagon + plus badge,
  C dashed hexagon), in Phosphor's weights like `ProjectIcon` (fill: the plus cut out).
- The button keeps its name, "New session in a folder" (a project isn't made here: it comes
  from a session's folder); it opens the New session dialog on a folder to choose.
- The design canvas (`~/workspace/present/hexmap-vision.html`) and the deck's screens show it.

## Scope

`src/components/project-icon.tsx` (+ test), `icons.tsx`, `sidebar.tsx`. The pane's "Open folder"
keeps its folder icon (it is a folder).

## Checked

Built app: the header shows the icon; a folded project still shows its (filled) Core icon. Unit test: outline +
plus at 14 px (Bold), a mask of its own per filled icon.

## Review rounds

1. `/code-review high`: no severe, 4 nits. Fixed: the button's accessible name back to "New
   session in a folder" ("New project" promised one the button doesn't make); both icons share
   one hexagon component (`HexIcon`, the centre mark as a prop) so they can't drift; the filled
   plus is cut 1.5x the stroke (visible at 15 px). Not applicable: CLAUDE.md's "Lucide" (read
   from a stale checkout; main says Phosphor). Rounds end.
