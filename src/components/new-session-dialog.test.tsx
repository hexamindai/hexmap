import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { NewSessionDialog } from "./new-session-dialog"
import { absoluteFolder } from "../lib/new-session"
import { openNewSession, useNewSession } from "../lib/new-session-store"
import { useStore } from "../store"
import { ipc } from "../lib/ipc"
import { resetStore, testShell } from "../test/helpers"
import { TerminalManager } from "../terminal/terminal-manager"

vi.mock("../terminal/terminal-manager", () => ({
  TerminalManager: { launchOnStart: vi.fn(), focus: vi.fn() },
}))

const st = () => useStore.getState()
/** The "Open as" switch's Chat or Terminal. */
const openAs = (name: "Chat" | "Terminal") =>
  within(screen.getByRole("radiogroup", { name: "Open as" })).getByRole("radio", { name })

describe("NewSessionDialog", () => {
  beforeEach(() => {
    resetStore()
    vi.mocked(TerminalManager.launchOnStart).mockClear()
    useStore.setState({ shells: [testShell] })
    st().newTab(testShell) // a local terminal in the repo
    const id = st().tabs[0]!.activeSessionId
    useStore.setState({ paneGit: { [id]: { root: "/w/shop" } } })
    vi.mocked(ipc.agentsInstalled).mockResolvedValue([{ kind: "claude" }, { kind: "codex" }])
    useNewSession.setState({ open: false })
  })

  it("starts Claude in the project folder with its first message", async () => {
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog", { name: "New session" })
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    fireEvent.click(screen.getByLabelText(/The project folder/))
    fireEvent.click(openAs("Terminal"))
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
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    expect(screen.getByLabelText("Branch name")).toHaveValue("hexmap/session-2")
    fireEvent.click(openAs("Terminal"))
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists")
    vi.mocked(ipc.worktreeAdd).mockResolvedValueOnce({
      ok: true,
      path: "/w/shop/.hexmap/worktrees/x",
      branch: "x",
    })
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(TerminalManager.launchOnStart).toHaveBeenCalled())
    expect(ipc.worktreeAdd).toHaveBeenLastCalledWith("/w/shop", "hexmap/session-2", true) // suggested
    const tab = st().tabs[st().tabs.length - 1]!
    expect(st().sessions[tab.activeSessionId]!.cwd).toBe("/w/shop/.hexmap/worktrees/x")
  })

  it("Chat with Claude: a headless chat session in its own tab, its first message sent", async () => {
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    fireEvent.click(screen.getByLabelText(/The project folder/))
    expect(openAs("Chat")).toHaveAttribute("aria-checked", "true")
    fireEvent.change(screen.getByLabelText("First message"), { target: { value: "fix tax" } })
    const tabs = st().tabs.length
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(st().tabs).toHaveLength(tabs + 1))
    const tab = st().tabs[st().tabs.length - 1]!
    const id = tab.activeEntryId
    expect(id.startsWith("chat-")).toBe(true)
    expect(tab.activeSessionId).toBe("") // no terminal behind it
    expect(st().objects[id]).toEqual({
      kind: "chat",
      agent: "claude",
      cwd: "/w/shop",
      project: "/w/shop",
      title: "fix tax",
    })
    expect(ipc.chatOpen).toHaveBeenCalledWith({
      id,
      agent: "claude",
      cwd: "/w/shop",
      message: "fix tax",
    })
    expect(TerminalManager.launchOnStart).not.toHaveBeenCalled()
  })

  it("Codex: Chat isn't offered yet, it starts in its terminal", async () => {
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    fireEvent.click(screen.getByRole("radio", { name: /Codex/ }))
    expect(openAs("Chat")).toBeDisabled()
    expect(openAs("Terminal")).toHaveAttribute("aria-checked", "true")
    expect(screen.getByText(/Chat for Codex is coming next/)).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText(/The project folder/))
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(TerminalManager.launchOnStart).toHaveBeenCalled())
  })

  it("a typed folder that doesn't exist: an error, nothing started", async () => {
    vi.mocked(ipc.pathIsDir).mockResolvedValueOnce(false)
    useStore.setState({ paneGit: {} }) // no repo to pick: the folder field
    openNewSession()
    render(<NewSessionDialog />)
    const field = await screen.findByPlaceholderText("/path/to/a/folder")
    fireEvent.change(field, { target: { value: "~/nope" } })
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    const tabs = st().tabs.length
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("There's no folder at")
    expect(st().tabs).toHaveLength(tabs)
  })

  it("closed while starting: nothing starts", async () => {
    let finish!: (v: { ok: true; path: string; branch: string }) => void
    vi.mocked(ipc.worktreeAdd).mockReturnValueOnce(new Promise((r) => (finish = r)))
    openNewSession()
    const { unmount } = render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    const tabs = st().tabs.length
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(ipc.worktreeAdd).toHaveBeenCalled())
    unmount() // Escape / Cancel
    finish({ ok: true, path: "/w/x", branch: "x" })
    await new Promise((r) => setTimeout(r, 0))
    expect(st().tabs).toHaveLength(tabs)
    expect(TerminalManager.launchOnStart).not.toHaveBeenCalled()
  })

  it("Tab and Shift+Tab stay inside the dialog", async () => {
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    const dialog = screen.getByRole("dialog")
    const first = dialog.querySelector<HTMLElement>("button, select, input, textarea")!
    const start = screen.getByRole("button", { name: /Start session/ })
    first.focus()
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(start) // from the first, back round to the last
    fireEvent.keyDown(window, { key: "Tab" })
    expect(document.activeElement).toBe(first) // and from the last, on to the first
  })

  it("an old worktree of hexmap's is never the default project", async () => {
    useStore.setState({
      paneGit: { [st().tabs[0]!.activeSessionId]: { root: "/cfg/worktrees/shop-1a2b3c/hexmap-x" } },
    })
    openNewSession()
    render(<NewSessionDialog />)
    expect(await screen.findByPlaceholderText("/path/to/a/folder")).toHaveValue("")
  })

  it("Terminal picked before the agent list arrives stays picked", async () => {
    let list!: (a: { kind: "claude" }[]) => void
    vi.mocked(ipc.agentsInstalled).mockReturnValueOnce(new Promise((r) => (list = r)))
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    fireEvent.click(screen.getByLabelText(/^Terminal/))
    list([{ kind: "claude" }])
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    expect(screen.queryByLabelText("First message")).toBeNull() // still Terminal
  })

  it("a listed project whose folder is gone: an error, nothing started", async () => {
    vi.mocked(ipc.pathIsDir).mockResolvedValueOnce(false)
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    fireEvent.click(screen.getByLabelText(/The project folder/))
    const tabs = st().tabs.length
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("There's no folder at /w/shop")
    expect(st().tabs).toHaveLength(tabs)
  })

  it("a plain terminal: no agent typed, no first message asked", async () => {
    openNewSession()
    render(<NewSessionDialog />)
    await screen.findByRole("dialog")
    await waitFor(() => expect(screen.getByRole("button", { name: /Start session/ })).toBeEnabled())
    fireEvent.click(screen.getByLabelText(/^Terminal/))
    fireEvent.click(screen.getByLabelText(/The project folder/))
    expect(screen.queryByLabelText("First message")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }))
    await waitFor(() => expect(useNewSession.getState().open).toBe(false))
    expect(TerminalManager.launchOnStart).not.toHaveBeenCalled()
  })
})

describe("absoluteFolder", () => {
  it("puts ~ and relative folders under home; keeps absolute ones", () => {
    expect(absoluteFolder("~", "/h/")).toBe("/h")
    expect(absoluteFolder("~/work/app", "/h")).toBe("/h/work/app")
    expect(absoluteFolder("work/app", "/h")).toBe("/h/work/app")
    expect(absoluteFolder("/srv/app", "/h")).toBe("/srv/app")
    expect(absoluteFolder("C:\\code", "C:\\Users\\u")).toBe("C:\\code")
  })
})
