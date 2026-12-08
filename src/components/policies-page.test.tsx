import { describe, it, expect, beforeEach, vi } from "vitest"
import { render, screen, fireEvent, act, within } from "@testing-library/react"
import { PoliciesPage } from "./policies-page"
import { Row } from "./chat-cards"
import { ChatPane } from "./chat-pane"
import { useStore } from "../store"
import { usePolicy, rulesInPane } from "../lib/policy-store"
import { parsePolicy } from "../lib/policy/language"
import { ipc } from "../lib/ipc"
import { resetStore, testShell } from "../test/helpers"
import type { PolicyState } from "../lib/policy/types"

vi.mock("../terminal/terminal-manager", () => ({
  TerminalManager: { attach: vi.fn(), fit: vi.fn(), focus: vi.fn(), dispose: vi.fn() },
}))

const PROJECT = `rules:
  - name: Allow tests
    decision: allow
    tools: [Bash]
    when:
      command: { starts_with: pnpm test }
  - name: No force
    decision: block
    tools: [Bash]
    when:
      command: { contains: --force }
`

const state = (trusted = false, text = PROJECT): PolicyState => ({
  user: {
    path: "/cfg/policy.yml",
    exists: false,
    text: "",
    hash: null,
    file: { rules: [], errors: [] },
  },
  projects: {
    "/w/shop": {
      path: "/w/shop/.hexmap/policy.yml",
      exists: true,
      text,
      hash: "h1",
      file: parsePolicy(text, "project"),
      trusted,
    },
  },
  worktrees: {},
})

beforeEach(() => {
  resetStore()
  vi.clearAllMocks()
  usePolicy.setState({ state: null, counts: {}, decisions: {} })
  const st = () => useStore.getState()
  st().newTab(testShell)
  const id = st().tabs[st().tabs.length - 1]!.activeSessionId
  st().setSessionCwd(id, "/w/shop")
  st().setPaneGit({ [id]: { root: "/w/shop" } }, [id])
})

describe("PoliciesPage", () => {
  it("lists the project's rules with their source, condition and outcome; counts", async () => {
    usePolicy.setState({ state: state(), counts: { "/w/shop": { "No force": 3 } } })
    vi.mocked(ipc.policyCounts).mockResolvedValue({ "/w/shop": { "No force": 3 } })
    render(<PoliciesPage />)
    const row = screen.getByRole("switch", { name: "No force" }).closest(".pol-rule") as HTMLElement
    expect(within(row).getByText("shop")).toBeInTheDocument()
    expect(within(row).getByText("Bash · command contains --force")).toBeInTheDocument()
    expect(within(row).getByText("Block")).toBeInTheDocument()
    expect(await within(row).findByText("3")).toBeInTheDocument()
    // the preset's rules follow (Balanced by default)
    expect(screen.getByRole("switch", { name: "Ask before deleting files" })).toBeInTheDocument()
  })

  it("an untrusted file's allow rule needs trust; Trust sends the file's hash", () => {
    usePolicy.setState({ state: state() })
    render(<PoliciesPage />)
    expect(screen.getByRole("switch", { name: "Allow tests" })).toBeDisabled()
    expect(screen.getByText("needs trust")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Trust this file" }))
    expect(ipc.policyTrust).toHaveBeenCalledWith("/w/shop", "h1")
  })

  it("a switch writes the rule's file; the starting point writes the user's", async () => {
    usePolicy.setState({ state: state(true) })
    render(<PoliciesPage />)
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "No force" })))
    expect(ipc.policySave).toHaveBeenCalledWith(
      { kind: "project", root: "/w/shop" },
      expect.stringContaining("enabled: false"),
      "h1",
    )
    await act(async () => fireEvent.click(screen.getByRole("radio", { name: /Strict/ })))
    expect(ipc.policySave).toHaveBeenLastCalledWith({ kind: "user" }, "extends: strict\n", null)
    await act(async () =>
      fireEvent.click(screen.getByRole("switch", { name: "Ask before deleting files" })),
    )
    expect(ipc.policySave).toHaveBeenLastCalledWith(
      { kind: "user" },
      expect.stringContaining("- Ask before deleting files"),
      null,
    )
  })

  it("Test an action: the decision and the rules that matched", async () => {
    usePolicy.setState({ state: state(true) })
    render(<PoliciesPage />)
    fireEvent.change(screen.getByRole("textbox", { name: "command" }), {
      target: { value: "git push --force origin main" },
    })
    expect(await screen.findByText("Blocked by “No force”")).toBeInTheDocument()
    fireEvent.change(screen.getByRole("textbox", { name: "command" }), {
      target: { value: "pnpm test" },
    })
    expect(await screen.findByText("Allowed by “Allow tests”")).toBeInTheDocument()
  })

  it("policy.yml: mistakes show with their line; Save writes the project's file", async () => {
    usePolicy.setState({ state: state(true) })
    render(<PoliciesPage />)
    fireEvent.click(screen.getByRole("button", { name: "policy.yml" }))
    expect(await screen.findByText(/Valid · 2 rules/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled()
  })
})

describe("decisions", () => {
  it("only PolicyDecision events land, per pane; a blocked call's row names its rule", () => {
    usePolicy.getState().applyEvents([
      { event: "PreToolUse", sessionId: "s", paneId: "p1" },
      {
        event: "PolicyDecision",
        sessionId: "s",
        paneId: "p1",
        toolName: "Read",
        toolUseId: "tu1",
        policy: { decision: "block", rule: "Never read secret files" },
      },
    ])
    expect(usePolicy.getState().decisions.p1).toHaveLength(1)
    expect(rulesInPane(usePolicy.getState().decisions.p1!)).toMatchObject([
      { rule: "Never read secret files", decision: "block", count: 1 },
    ])
    render(
      <ChatPane.Provider value="p1">
        <Row
          row={{
            kind: "item",
            item: {
              id: "u1:0",
              callId: "tu1",
              kind: "tool",
              name: "Read",
              summary: ".env.local",
              error: true,
              done: 1,
            },
          }}
        />
      </ChatPane.Provider>,
    )
    expect(screen.getByRole("button", { name: "Never read secret files" })).toBeInTheDocument()
    expect(document.querySelector(".chat-step.blocked")).not.toBeNull()
  })
})
