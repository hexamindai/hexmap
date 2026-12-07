import { describe, expect, it } from "vitest"
import { agentReady, dialogAtBottom, dialogIsText } from "./tui-dialog"

// Real Claude Code 2.1.337 screens (captured in hexmap's terminal, paths shortened).
const realQuestion = [
  "",
  "❯ Use the AskUserQuestion tool to ask me whether I prefer red or blue. Nothing else.",
  "",
  "",
  "",
  "",
  "",
  "",
  "────────────────────",
  " ☐ Color",
  "",
  "Do you prefer red or blue?",
  "",
  "❯ 1. Red",
  "     You prefer red.",
  "  2. Blue",
  "     You prefer blue.",
  "  3. Type something.",
  "────────────────────",
  "  4. Chat about this",
  "",
  "Enter to select · ↑/↓ to navigate · Esc to cancel",
]
const realPermission = [
  "",
  "",
  "",
  "",
  "",
  "",
  "────────────────────",
  " Bash command",
  " Create empty probe file",
  "",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " touch hexmap-probe.txt",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  "",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and always allow access to",
  "      /w/app from this project",
  "   3. Yes, and switch to auto mode · auto mode handles these prompts for you",
  "   4. No",
  "",
  " Esc to cancel · Tab to amend · ctrl+x r to report unwanted prompt",
]
// Real Codex 0.167.1 screens (approvals forced on: -a on-request -s read-only).
const codexApproval = [
  "  Environment: local",
  "",
  "  Reason: May I run the exact touch command outside the read-only sandbox to create hexmap-probe.txt?",
  "",
  "  $ touch hexmap-probe.txt",
  "",
  "",
  "› 1. Yes, proceed (y)",
  "  2. Yes, and don't ask again for commands that start with `touch hexmap-probe.txt` (p)",
  "  3. No, and tell Codex what to do differently (esc)",
  "",
  "  Press enter to confirm or esc to cancel",
]
const codexHooks = [
  "  10 hooks are new or changed.",
  "  Hooks can run outside the sandbox after you trust them.",
  "",
  "",
  "› 1. Review hooks",
  "  2. Trust all and continue",
  "  3. Continue without trusting (hooks won't run)",
  "",
  "  enter confirm · esc skip",
]
const codexIdle = [
  "",
  "",
  "› Ask Codex to do anything",
  "",
  "  GPT-6.1-Sol low · /w/work-codex2 · Run to…",
  "  ← for agents · ? for shortcuts                                              ⚠ 1 warning · f2 to view",
]
// Real OpenCode screens (bash set to ask for this run): a permission prompt, a working agent.
const ocPermission = [
  "",
  "  ┃",
  "  ┃  △ Permission required",
  "  ┃    # Shell command",
  "  ┃",
  "  ┃  $ touch hexmap-probe.txt",
  "  ┃",
  "  ┃",
  "  ┃   Allow once   Allow always   Reject                ctrl+f fullscreen  ⇆ select  enter confirm",
]
const ocWorking = [
  "",
  "",
  "  ┃",
  "  ┃",
  "  ┃",
  "  ┃  Build · GLM-5.2 OpenRouter · high",
  "  ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀",
  "   ⬝⬝⬝⬝⬝⬝⬝⬝  esc interrupt                                                tab agents  ctrl+p commands",
]
// A fresh session: its input box holds a suggestion behind its "❯" (not a choice)
const realFresh = [
  "────────────────────",
  '❯ Try "how does <filepath> work?"',
  "────────────────────",
  "  ⏸ manual mode on · ? for shortcuts",
]
// (as the first real run drew it: an unnumbered choice)
const realTrust = [
  "───────────────────────────────────────────────",
  " Accessing workspace:",
  "",
  " /w/app",
  "",
  " Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known",
  " open source project, or work from your team). If not, take a moment to review what's in this folder",
  " first.",
  "",
  " Claude Code'll be able to read, edit, and execute files here.",
  "",
  " Security guide",
  "",
  " ❯ No, exit",
  "   Yes, I trust this folder",
  "",
  " Enter to confirm · Esc to cancel",
]

const realIdle = [
  "",
  "",
  "",
  "",
  "",
  "",
  "────────────────────",
  '❯ Try "how does <filepath> work?"',
  "────────────────────",
  "  ⏸ manual mode on · ? for shortcuts",
]

// Claude Code's permission prompt as its screen shows it now (the remote-control fixtures).
const claudeNow = [
  "⏺ Bash(ls)",
  "────────────────────────────",
  " Bash command",
  "",
  "   ls -la",
  "",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. No",
  "",
  " Esc to cancel · Tab to amend",
]

describe("dialogAtBottom", () => {
  it("a dialog at the bottom of the screen: the agent waits on it", () => {
    expect(dialogAtBottom(claudeNow)?.question).toBe("Do you want to proceed?")
  })
  it("a numbered list and a question in the agent's reply, its input box under it: not one", () => {
    const prose = [
      "⏺ Which do you want?",
      "  1. Red",
      "  2. Blue",
      "",
      "────────────────────────────",
      "> ",
      "────────────────────────────",
    ]
    expect(dialogAtBottom(prose)).toBeNull()
  })
  it("today's real Claude dialogs: permission, question (an option past a rule), trust (no numbers)", () => {
    expect(dialogAtBottom(realPermission)).not.toBeNull()
    expect(dialogAtBottom(realQuestion)).not.toBeNull()
    expect(dialogAtBottom(realTrust)).not.toBeNull()
  })
  it('today\'s real Codex dialogs: an approval, its hooks review ("enter confirm · esc skip")', () => {
    expect(dialogAtBottom(codexApproval)).not.toBeNull()
    expect(dialogAtBottom(codexHooks)).not.toBeNull()
  })
  it("today's real OpenCode permission prompt (choices on one line, no cursor); its working screen isn't", () => {
    expect(dialogAtBottom(ocPermission)).not.toBeNull()
    expect(dialogAtBottom(ocWorking)).toBeNull()
  })
  it("today's real Codex idle screen: not a dialog", () => {
    expect(dialogAtBottom(codexIdle)).toBeNull()
  })
  it("today's real idle screen (input box, status line) and a working spinner: not dialogs", () => {
    expect(dialogAtBottom(realIdle)).toBeNull()
    expect(dialogAtBottom(realFresh)).toBeNull()
    expect(
      dialogAtBottom([
        ...realIdle.slice(0, -4),
        "✻ Thinking… (esc to interrupt)",
        "─────",
        "❯ ",
        "─────",
      ]),
    ).toBeNull()
  })
  it("agentReady: today's real idle and working screens are plainly free", () => {
    for (const s of [realIdle, realFresh, codexIdle, ocWorking]) expect(agentReady(s)).toBe(true)
  })
  it("agentReady: no real dialog counts as free", () => {
    for (const s of [
      realPermission,
      realQuestion,
      realTrust,
      codexApproval,
      codexHooks,
      ocPermission,
    ])
      expect(agentReady(s)).toBe(false)
  })
  it("agentReady: a screen that shows neither (a format we don't know) isn't called free", () => {
    expect(agentReady(["something else entirely", "  (choose wisely)"])).toBe(false)
  })
  it("dialogIsText: the message's own numbered question, not a real dialog under old scrollback", () => {
    const own = dialogAtBottom([
      "──",
      "❯ Which approach do you prefer?",
      "  1. Keep the cache",
      "  2. Drop it",
      "──",
    ])
    expect(
      own && dialogIsText(own, "Which approach do you prefer?\n1. Keep the cache\n2. Drop it"),
    ).toBe(true)
    const real = dialogAtBottom(realPermission)!
    expect(dialogIsText(real, "continue")).toBe(false)
    expect(dialogIsText(real, "Do you want to proceed?")).toBe(false) // its options aren't the message's
  })
  it("no options, or no question: not one", () => {
    expect(dialogAtBottom(["hello", "> "])).toBeNull()
  })
})
