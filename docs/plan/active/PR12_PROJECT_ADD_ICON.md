# PR 12: a "new project" icon from the project hexagon

## What

- The sidebar's Projects header button drew a folder with a plus (Phosphor's FolderPlus); the
  user found it off. It's now our own `ProjectAddIcon`: the Core project hexagon with a plus
  where its dot is (option A of three drawn: A plus in the hexagon, B hexagon + plus badge,
  C dashed hexagon), in Phosphor's weights like `ProjectIcon` (fill: the plus cut out).
- The button's label follows: "New project" (tooltip "New project in a folder"); it still opens
  the New session dialog on a folder to choose.
- The design canvas (`~/workspace/present/hexmap-vision.html`) and the deck's screens show it.

## Scope

`src/components/project-icon.tsx` (+ test), `icons.tsx`, `sidebar.tsx`. The pane's "Open folder"
keeps its folder icon (it is a folder).

## Checked

Built app: the header shows the icon, the button reads "New project". Unit test: outline +
plus at 14 px (Bold), a mask of its own per filled icon.

## Review rounds
