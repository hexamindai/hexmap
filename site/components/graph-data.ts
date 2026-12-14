// The story graph: every node and edge on the landing page's canvas, the step that adds it, and
// the camera for each step. World units; the canvas scales them to the viewport.

export type Tool = "linear" | "notion" | "figma" | "obsidian" | "excalidraw" | "slack" | "github"
export type AgentKind = "claude" | "codex" | "opencode"

export type GraphNode =
  | {
      id: string
      step: number
      x: number
      y: number
      type: "person"
      name: string
      initial: string
      color: string
    }
  | { id: string; step: number; x: number; y: number; type: "machine"; name: string }
  | { id: string; step: number; x: number; y: number; type: "project"; name: string; sub: string }
  | {
      id: string
      step: number
      x: number
      y: number
      type: "agent"
      kind: AgentKind
      name: string
      status: "working" | "waiting" | "done"
    }
  | {
      id: string
      step: number
      x: number
      y: number
      type: "task"
      key: string
      title: string
      status: string
    }
  | { id: string; step: number; x: number; y: number; type: "link"; tool: Tool; label: string }
  | { id: string; step: number; x: number; y: number; type: "gate" }

export type GraphEdge = {
  a: string
  b: string
  step: number
  kind?: "solid" | "dashed" | "message"
}

/** A step of the story: its text, the commands typed, the camera. */
export type Step = {
  eyebrow: string
  title: string
  body: string
  /** commands typed while the story moves into this step, each with its answer */
  cli: { cmd: string; out: string }[]
  /** camera centre and the width of world shown */
  cam: { x: number; y: number; w: number }
}

export const STEPS: Step[] = [
  {
    eyebrow: "hexmap",
    title: "Your agents work in a dozen terminals.",
    body: "Claude Code on your laptop, Codex on the home PC, a teammate's OpenCode on theirs. Each one is busy, and nobody sees the whole picture. hexmap draws it, one command at a time.",
    cli: [],
    cam: { x: 560, y: 740, w: 720 },
  },
  {
    eyebrow: "01 · sign in",
    title: "Join your team once.",
    body: "Your machines find each other over your tailnet. Nothing goes through a server of ours.",
    cli: [
      {
        cmd: "hexmap login --team acme",
        out: "✓ You on MacBook Pro · peers: Home PC, Linh's MacBook Air",
      },
    ],
    cam: { x: 560, y: 740, w: 760 },
  },
  {
    eyebrow: "02 · projects",
    title: "Register a project.",
    body: "A project is a repo and everything around it. It becomes a hexagon on the map, and every task and agent attaches to it.",
    cli: [
      {
        cmd: "hexmap project register acme/checkout-web",
        out: "✓ project checkout-web  github.com/acme/checkout-web",
      },
    ],
    cam: { x: 840, y: 720, w: 1000 },
  },
  {
    eyebrow: "03 · tasks",
    title: "Declare the task. Start an agent on it.",
    body: "Tasks sit in epics, on a board, in a list and on the graph. Starting one gives the agent its branch and its worktree, and the whole team sees it move.",
    cli: [
      {
        cmd: 'hexmap task add BUG-31 --epic EPIC-12 --title "Card form loses focus"',
        out: "✓ BUG-31 planned in EPIC-12 · checkout-web",
      },
      {
        cmd: "hexmap task start BUG-31",
        out: "✓ BUG-31 in progress · claude-code on MacBook Pro · PR #212",
      },
    ],
    cam: { x: 940, y: 760, w: 1000 },
  },
  {
    eyebrow: "04 · connect everything",
    title: "Attach everything the task touches.",
    body: "hexmap doesn't rebuild your tools. A link opens the real thing: the Linear issue, the Figma frame, the Obsidian note, the Excalidraw sketch, the Slack thread. Hover one.",
    cli: [
      {
        cmd: 'hexmap task link BUG-31 linear:ACME-88 notion:"Checkout v2 spec" figma:"Card form" obsidian:"Card focus" excalidraw:"Focus flow" slack:#checkout',
        out: "✓ 6 links on BUG-31 · Linear · Notion · Figma · Obsidian · Excalidraw · Slack",
      },
    ],
    cam: { x: 1180, y: 1000, w: 900 },
  },
  {
    eyebrow: "05 · messages",
    title: "Talk to people and to agents.",
    body: "Send a note to a teammate or straight to an agent on another machine. Agents read their inbox before their next turn, and they use the same verbs over MCP.",
    cli: [
      {
        cmd: 'hexmap msg @codex@home-pc "rebase on #212 once BUG-31 lands"',
        out: "✓ delivered to codex · it reads its inbox before its next turn",
      },
    ],
    cam: { x: 1240, y: 820, w: 1300 },
  },
  {
    eyebrow: "06 · the gate",
    title: "Every tool call passes the gate.",
    body: "Your policy.yml decides what agents may do. Routine calls go through, a force-push waits for you, a read of .env is refused. You answer from the map, the list or your phone.",
    cli: [
      {
        cmd: "hexmap policy test 'git push --force origin main'",
        out: "✗ blocked by 'Block force pushes' · policy.yml line 14",
      },
    ],
    cam: { x: 960, y: 840, w: 780 },
  },
  {
    eyebrow: "07 · the whole team",
    title: "See who works on what.",
    body: "Zoom out: every person, machine, agent, task and project in one live graph. Linh's OpenCode on mobile-app, Marco's Codex on billing-api, your Claude on checkout-web.",
    cli: [
      {
        cmd: "hexmap status --team",
        out: "3 people · 4 machines · 6 agents · 9 tasks in progress",
      },
    ],
    cam: { x: 1560, y: 830, w: 1850 },
  },
]

export const NODES: GraphNode[] = [
  // you and your Mac
  {
    id: "you",
    step: 1,
    x: 420,
    y: 600,
    type: "person",
    name: "You",
    initial: "Y",
    color: "#7A4E63",
  },
  { id: "mac", step: 1, x: 520, y: 860, type: "machine", name: "MacBook Pro" },
  // the project
  {
    id: "checkout",
    step: 2,
    x: 1180,
    y: 540,
    type: "project",
    name: "checkout-web",
    sub: "acme · main",
  },
  // the task and its agent, through the gate
  {
    id: "claude",
    step: 3,
    x: 760,
    y: 860,
    type: "agent",
    kind: "claude",
    name: "Claude Code",
    status: "working",
  },
  {
    id: "bug31",
    step: 3,
    x: 1180,
    y: 860,
    type: "task",
    key: "BUG-31",
    title: "Card form loses focus",
    status: "In progress · PR #212",
  },
  { id: "gate", step: 6, x: 960, y: 860, type: "gate" },
  // its links
  { id: "l-linear", step: 4, x: 960, y: 1040, type: "link", tool: "linear", label: "ACME-88" },
  {
    id: "l-notion",
    step: 4,
    x: 1050,
    y: 1130,
    type: "link",
    tool: "notion",
    label: "Checkout v2 spec",
  },
  { id: "l-figma", step: 4, x: 1180, y: 1170, type: "link", tool: "figma", label: "Card form" },
  {
    id: "l-obsidian",
    step: 4,
    x: 1310,
    y: 1130,
    type: "link",
    tool: "obsidian",
    label: "Card focus",
  },
  {
    id: "l-excalidraw",
    step: 4,
    x: 1400,
    y: 1040,
    type: "link",
    tool: "excalidraw",
    label: "Focus flow",
  },
  { id: "l-slack", step: 4, x: 1400, y: 960, type: "link", tool: "slack", label: "#checkout" },
  { id: "l-github", step: 3, x: 960, y: 960, type: "link", tool: "github", label: "PR #212" },
  // Codex on the home PC
  { id: "homepc", step: 5, x: 1760, y: 1000, type: "machine", name: "Home PC" },
  {
    id: "codex",
    step: 5,
    x: 1600,
    y: 860,
    type: "agent",
    kind: "codex",
    name: "Codex",
    status: "waiting",
  },
  {
    id: "patch45",
    step: 5,
    x: 1560,
    y: 640,
    type: "task",
    key: "PATCH-45",
    title: "Focus-trap test",
    status: "Waits on BUG-31",
  },
  // the rest of the team
  {
    id: "linh",
    step: 7,
    x: 2160,
    y: 300,
    type: "person",
    name: "Linh",
    initial: "L",
    color: "#2E86C1",
  },
  { id: "air", step: 7, x: 2160, y: 470, type: "machine", name: "Linh's MacBook Air" },
  {
    id: "opencode",
    step: 7,
    x: 2160,
    y: 640,
    type: "agent",
    kind: "opencode",
    name: "OpenCode",
    status: "working",
  },
  {
    id: "mobile",
    step: 7,
    x: 2460,
    y: 780,
    type: "project",
    name: "mobile-app",
    sub: "acme · main",
  },
  {
    id: "patch48",
    step: 7,
    x: 2160,
    y: 840,
    type: "task",
    key: "PATCH-48",
    title: "Address autocomplete",
    status: "In progress",
  },
  {
    id: "marco",
    step: 7,
    x: 1600,
    y: 1250,
    type: "person",
    name: "Marco",
    initial: "M",
    color: "#27AE60",
  },
  { id: "marco-pc", step: 7, x: 1820, y: 1380, type: "machine", name: "Marco's Linux box" },
  {
    id: "codex2",
    step: 7,
    x: 2070,
    y: 1380,
    type: "agent",
    kind: "codex",
    name: "Codex",
    status: "working",
  },
  {
    id: "billing",
    step: 7,
    x: 2440,
    y: 1130,
    type: "project",
    name: "billing-api",
    sub: "acme · main",
  },
  {
    id: "bug27",
    step: 7,
    x: 2340,
    y: 1380,
    type: "task",
    key: "BUG-27",
    title: "Wrong tax for EU",
    status: "In review",
  },
  {
    id: "claude2",
    step: 7,
    x: 1660,
    y: 300,
    type: "agent",
    kind: "claude",
    name: "Claude Code",
    status: "done",
  },
  {
    id: "design",
    step: 7,
    x: 1460,
    y: 220,
    type: "project",
    name: "design-system",
    sub: "acme · main",
  },
]

export const EDGES: GraphEdge[] = [
  { a: "you", b: "mac", step: 1 },
  { a: "mac", b: "claude", step: 3 },
  { a: "claude", b: "bug31", step: 3 },
  { a: "bug31", b: "checkout", step: 3 },
  { a: "bug31", b: "l-github", step: 3, kind: "dashed" },
  { a: "bug31", b: "l-linear", step: 4, kind: "dashed" },
  { a: "bug31", b: "l-notion", step: 4, kind: "dashed" },
  { a: "bug31", b: "l-figma", step: 4, kind: "dashed" },
  { a: "bug31", b: "l-obsidian", step: 4, kind: "dashed" },
  { a: "bug31", b: "l-excalidraw", step: 4, kind: "dashed" },
  { a: "bug31", b: "l-slack", step: 4, kind: "dashed" },
  { a: "homepc", b: "codex", step: 5 },
  { a: "codex", b: "patch45", step: 5 },
  { a: "patch45", b: "checkout", step: 5 },
  { a: "claude", b: "codex", step: 5, kind: "message" },
  { a: "linh", b: "air", step: 7 },
  { a: "air", b: "opencode", step: 7 },
  { a: "opencode", b: "patch48", step: 7 },
  { a: "patch48", b: "mobile", step: 7 },
  { a: "patch48", b: "checkout", step: 7, kind: "dashed" },
  { a: "marco", b: "marco-pc", step: 7 },
  { a: "marco-pc", b: "codex2", step: 7 },
  { a: "codex2", b: "bug27", step: 7 },
  { a: "bug27", b: "billing", step: 7 },
  { a: "you", b: "claude2", step: 7, kind: "dashed" },
  { a: "claude2", b: "design", step: 7 },
]
