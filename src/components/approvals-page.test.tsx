import { describe, it, expect, beforeEach, vi } from "vitest"
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react"
import { ApprovalsPage } from "./approvals-page"
import { ActivityPage } from "./activity-page"
import { useStore } from "../store"
import { useChats } from "../lib/chat-store"
import { usePolicy } from "../lib/policy-store"
import { useTerminalWaits } from "../lib/approvals-store"
import { parsePolicy } from "../lib/policy/language"
import { ipc } from "../lib/ipc"
import { resetStore, testShell } from "../test/helpers"

vi.mock("../terminal/terminal-manager", () => ({
  TerminalManager: { attach: vi.fn(), fit: vi.fn(), focus: vi.fn(), dispose: vi.fn() },
}))

const st = () => useStore.getState()

beforeEach(() => {
  resetStore()
  vi.clearAllMocks()
  useChats.setState({ chats: {} })
  useTerminalWaits.setState({ waits: [] })
  usePolicy.setState({
    state: {
      user: {
        path: "/cfg/policy.yml",
        exists: true,
        text: "rules: []\n",
        hash: "u1",
        file: parsePolicy("rules: []\n", "user"),
      },
      projects: {},
      worktrees: {},
    },
    counts: {},
    decisions: {},
  })
  st().newTab(testShell)
  const id = st().tabs[st().tabs.length - 1]!.activeSessionId
  st().setSessionCwd(id, "/w/shop")
  st().setPaneGit({ [id]: { root: "/w/shop" } }, [id])
  useStore.setState((s) => ({
    objects: {
      ...s.objects,
      "chat-1": { kind: "chat", agent: "claude", cwd: "/w/shop", project: "/w/shop" } as never,
    },
  }))
})

const chatAsk = () =>
  useChats.setState({
    chats: {
      "chat-1": {
        items: [],
        draft: "",
        phase: "working",
        ask: {
          id: "tu1",
          kind: "permission",
          tool: "Bash",
          summary: "rm -rf dist",
          always: true,
          rule: "Ask before deleting files",
          since: Date.now() - 120_000,
        },
      },
    },
  })

describe("ApprovalsPage", () => {
  it("a chat's ask in words and in full, with the rule that asked; Allow once answers it", async () => {
    chatAsk()
    render(<ApprovalsPage />)
    expect(
      screen.getByRole("heading", { name: "Claude wants to run a command" }),
    ).toBeInTheDocument()
    expect(document.querySelector(".apv-code")).toHaveTextContent("rm -rf dist")
    expect(screen.getByText("Ask before deleting files")).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Allow once/ })))
    expect(ipc.chatAnswer).toHaveBeenCalledWith("chat-1", "tu1", { kind: "allow" })
  })

  it("Always writes an override rule for this exact command in the project, then allows once", async () => {
    chatAsk()
    render(<ApprovalsPage />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Always in shop/ })))
    expect(ipc.policySave).toHaveBeenCalledWith(
      { kind: "user" },
      expect.stringMatching(
        /override: true[\s\S]*projects: \[ \/w\/shop \][\s\S]*equals: rm -rf dist/,
      ),
      "u1",
    )
    await waitFor(() =>
      expect(ipc.chatAnswer).toHaveBeenCalledWith("chat-1", "tu1", { kind: "allow" }),
    )
  })

  it("a terminal's dialog is answered by main (D: deny); one we can't type for says so", async () => {
    const pane = st().tabs[st().tabs.length - 1]!.activeSessionId
    useTerminalWaits.setState({
      waits: [
        {
          id: "w1",
          paneId: pane,
          agent: "claude",
          kind: "permission",
          tool: "Bash",
          since: Date.now(),
          answerable: true,
        },
      ],
    })
    render(<ApprovalsPage />)
    await act(async () => fireEvent.keyDown(window, { key: "d" }))
    expect(ipc.approvalsAnswer).toHaveBeenCalledWith(pane, "w1", "deny")
    act(() =>
      useTerminalWaits.setState({
        waits: [
          {
            id: "w2",
            paneId: pane,
            agent: "codex",
            kind: "permission",
            since: Date.now(),
            answerable: false,
          },
        ],
      }),
    )
    expect(screen.getByText(/answer it in its terminal/)).toBeInTheDocument()
  })

  it("nothing waiting", () => {
    render(<ApprovalsPage />)
    expect(screen.getByText("Nothing waiting on you.")).toBeInTheDocument()
  })
})

describe("ActivityPage", () => {
  it("what was decided and by whom; filters by outcome", async () => {
    const now = Date.now()
    vi.mocked(ipc.policyActivity).mockResolvedValue([
      {
        at: now,
        project: "/w/shop",
        rule: "Block force pushes",
        decision: "block",
        tool: "Bash",
        agent: "claude",
        summary: "git push --force",
        by: "rule",
      },
      {
        at: now - 1000,
        project: "/w/shop",
        rule: "Ask before deploying",
        decision: "ask",
        tool: "Bash",
        agent: "claude",
        summary: "pnpm deploy",
        by: "you",
        answer: "allowed",
      },
    ])
    render(<ActivityPage />)
    expect(await screen.findByText("git push --force")).toBeInTheDocument()
    expect(screen.getByText("you, asked by Ask before deploying")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /^Blocked/ }))
    expect(screen.queryByText("git push --force")).toBeNull()
    expect(screen.getByText("pnpm deploy")).toBeInTheDocument()
  })
})

describe("approval notifications", () => {
  it("a new approval while hexmap isn't focused raises one; already-waiting ones don't", async () => {
    const { useApprovalNotifications, useApprovals } = await import("../lib/approvals-store")
    const { renderHook } = await import("@testing-library/react")
    useStore.setState({ windowFocused: false })
    chatAsk()
    renderHook(() => useApprovalNotifications(useApprovals()))
    expect(ipc.notify).not.toHaveBeenCalled()
    act(() =>
      useChats.setState((s) => ({
        chats: {
          ...s.chats,
          "chat-2": {
            items: [],
            draft: "",
            phase: "working",
            ask: {
              id: "tu2",
              kind: "permission",
              tool: "Edit",
              summary: "/w/shop/a.ts",
              always: true,
              since: Date.now(),
            },
          },
        },
      })),
    )
    expect(ipc.notify).toHaveBeenCalledWith("Claude wants to change a file", "/w/shop/a.ts")
  })
})
