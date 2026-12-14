# hexmap landing page

The site at the root of the hexmap repo's web presence: one scroll-driven graph that builds itself
from the CLI (sign in, register a project, start a task, link its tools, message an agent, the
policy gate, the whole team), then the demo film, the agents, and the install command.

Next.js (App Router) with TypeScript, exported as a static site (`output: "export"` → `out/`). Its
own `package.json`: the app at the repo root doesn't build, lint or test it.

```sh
make site         # dev server on localhost:3000
make site-build   # typecheck + static build to site/out
```

## Where things are

| File                       | What                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `components/graph-data.ts` | every node and edge, the step that adds it, each step's text, commands and camera                         |
| `components/story.tsx`     | the sticky canvas: scroll → camera, typed commands, nodes appearing, gate pulses                          |
| `components/previews.tsx`  | what a link opens: each tool in its own look (Linear, Notion, Figma, Obsidian, Excalidraw, Slack, GitHub) |
| `components/marks.tsx`     | agent marks (from the app) and tool marks (simple-icons)                                                  |
| `public/media/`            | the demo loop and film, rendered by `demo-video/`                                                         |

To refresh the videos, render them in `demo-video/` and copy `out/hexmap-loop.{mp4,webm}`,
`hexmap-loop-poster.jpg` and `hexmap-demo-1080p.mp4` here.

## Deploy (Vercel)

Import the repo in Vercel and set **Root Directory** to `site`. Vercel detects Next.js; the build
command (`next build`) and the static output need no other setting. Each push to `main` deploys;
pull requests get preview URLs. A custom domain goes in the project's Domains settings.
