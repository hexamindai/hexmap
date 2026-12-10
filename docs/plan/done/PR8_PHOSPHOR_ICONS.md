# PR 8: Phosphor icons and hexmap's own icons

## What

- Icons move from Lucide to Phosphor (`@phosphor-icons/react`), still behind
  `src/components/icons.tsx`: the exported names stay, so no page changes its imports.
- Weights: Regular, Bold at 14 px and under (`lib/icon-weight.ts`). Fill only for state: the
  current page in the sidebar and the rail, the project you're in. Never fill check, x, plus,
  carets or arrows.
- Our own icons on Phosphor's 256 grid, in all six weights:
  - `Robot` (bot-icon.tsx): the Calm agent icon, Lucide's friendly bot drawn Phosphor's way.
  - `ProjectIcon` (project-icon.tsx): the Core project icon, a rounded hexagon with a centre
    dot. Sidebar project rows use it, coloured by status (duotone; fill when current).
- App icon: Tiles, three honeycomb cells (build/icon.png, build/icon.icns, src/assets/icon.png).
- Docs: CLAUDE.md, DESIGN.md and PROTOTYPE.md name Phosphor and the rules above.

## Scope and shortcuts

- The design canvas already follows this (Icons, AgentIcon, ProjectIcon and AppIcon boards).
- The LobeHub agent logos (Claude Code, Codex, OpenCode) stay: `Robot` is only the generic
  agent icon.
- No rename: the app is still hexmap here.
- The Map's project node keeps its folder icon: the node is already drawn as a hexagon, so a
  Core hexagon inside it would say the same twice.
- Sidebar project icons are 18 px, as on the canvas (the old hexagon was 16 x 18).

## Review rounds

1. Round 1: 0 severe, 7 other. Fixed: fill on tab, folder, tree and phone icons that carry no
   state (they drew as solid shapes under Phosphor); draft PRs drawn Light so they still differ
   from open ones (Regular turns Bold at 14 px and under); mask ids keep only url-safe
   characters (React 19.1's «r0» ids); public/icon.png is the Tiles favicon; a comment tells
   the Calm robot from the agents panel's icon. Kept, with the reason above: the Map's folder
   node and the 18 px sidebar icon. No severe issue, so the rounds end here.
