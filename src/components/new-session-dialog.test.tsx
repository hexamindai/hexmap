import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { NewSessionDialog } from "./new-session-dialog"
import { openNewSession, useNewSession } from "../lib/new-session-store"
import { useStore } from "../store"
import { ipc } from "../lib/ipc"
import { resetStore, testShell } from "../test/helpers"
import { TerminalManager } from "../terminal/terminal-manager"

vi.mock("../terminal/terminal-manager", () => ({
  TerminalManager: { launchOnStart: vi.fn() },
}))

const st = () => useStore.getState()

describe("NewSessionDialog", () => {
  beforeEach(() => {
    resetStore()
    vi.mocked(TerminalManager.launchOnStart).mockClear()
    useStore.setState({ shells: [testShell], paneGit: { p1: { root: "/w/shop" } } })
    vi.mocked(ipc.agentsInstalled).mockResolvedValue([{ kind: "claude" }, { kind: "codex" }])
    useNewSession.setState({ open: false })
  })

  it("starts Claude in the project folder with its first message", async () => {
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog", { name: "New session" })
    fireEvent.click(screen.getByLabelText(/The project folder/))
    fireEvent.change(screen.getByLabelText("First message"), { target: { value: "fix tax" } })
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(TerminalManager.launchOnStart).toHaveBeenCalled())
    const tab = st().tabs[st().tabs.length - 1]!
    expect(st().sessions[tab.activeSessionId]!.cwd).toBe("/w/shop")
    expect(TerminalManager.launchOnStart).toHaveBeenCalledWith(
      tab.activeSessionId,
      "claude 'fix tax'",
    )
    expect(useNewSession.getState().open).toBe(false)
  })

  it("in its own worktree: makes it first, then starts there; a failure stays in the dialog", async () => {
    vi.mocked(ipc.worktreeAdd).mockResolvedValueOnce({ ok: false, error: "already exists" })
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    expect(screen.getByLabelText("Branch name")).toHaveValue("hexmap/session-1")
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists")
    vi.mocked(ipc.worktreeAdd).mockResolvedValueOnce({
      ok: true,
      path: "/w/shop/.hexmap/worktrees/x",
      branch: "x",
    })
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(TerminalManager.launchOnStart).toHaveBeenCalled())
    expect(ipc.worktreeAdd).toHaveBeenLastCalledWith("/w/shop", "hexmap/session-1")
    const tab = st().tabs[st().tabs.length - 1]!
    expect(st().sessions[tab.activeSessionId]!.cwd).toBe("/w/shop/.hexmap/worktrees/x")
  })

  it("a plain terminal: no agent typed, no first message asked", async () => {
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    fireEvent.click(screen.getByLabelText(/^Terminal/))
    fireEvent.click(screen.getByLabelText(/The project folder/))
    expect(screen.queryByLabelText("First message")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(useNewSession.getState().open).toBe(false))
    expect(TerminalManager.launchOnStart).not.toHaveBeenCalled()
  })
})
