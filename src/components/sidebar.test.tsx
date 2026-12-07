import { describe, it, expect, beforeEach, vi } from "vitest"
import { render, screen, fireEvent, act, within } from "@testing-library/react"
import { Sidebar } from "./sidebar"
import { useStore } from "../store"
import { resetStore, testHost, testShell } from "../test/helpers"
import { useNewSession } from "../lib/new-session-store"
import { setSessionTitle } from "../lib/session-view-store"
import { hostShellOption } from "../lib/ssh-hosts-ui"

vi.mock("../terminal/terminal-manager", () => ({
  TerminalManager: { attach: vi.fn(), fit: vi.fn(), focus: vi.fn(), dispose: vi.fn() },
}))

const st = () => useStore.getState()

/** A local terminal in `cwd`, in a repo at `root` (a new tab, focused). */
const terminalIn = (cwd: string, root?: string, branch?: string) => {
  st().newTab(testShell)
  const id = st().tabs[st().tabs.length - 1]!.activeSessionId
  st().setSessionCwd(id, cwd)
  if (root) st().setPaneGit({ [id]: { root, branch } }, [id])
  return id
}

// (a project's button carries its folder as its tooltip)
const projectRow = (name: string) => screen.getByTitle(new RegExp(`/${name}$`))

beforeEach(() => {
  resetStore()
  vi.clearAllMocks()
  useNewSession.setState({ open: false, worktrees: {} })
})

describe("Sidebar", () => {
  it("brand, New session, search and the Map", () => {
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "New session" }))
    expect(useNewSession.getState().open).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: /Search chats and projects/ }))
    expect(st().paletteOpen).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Map" }))
    expect(st().activeView).toBe("fleet")
  })

  it("Agents opens the agents panel (from the Map too: back to the panes with it)", () => {
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "Agents" }))
    expect(st().rightView).toBe("agents")
    fireEvent.click(screen.getByRole("button", { name: "Agents" }))
    expect(st().rightView).toBeNull()
    act(() => st().openView("fleet"))
    fireEvent.click(screen.getByRole("button", { name: "Agents" }))
    expect(st()).toMatchObject({ rightView: "agents", activeView: null })
  })

  it("folds itself", () => {
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "Hide sidebar" }))
    expect(st().sidebarCollapsed).toBe(true)
  })

  it("one project per repo, whatever tab its terminals are in; the focused one opens", () => {
    terminalIn("/w/shop/src", "/w/shop")
    terminalIn("/w/api", "/w/api")
    const shop2 = terminalIn("/w/shop", "/w/shop")
    render(<Sidebar />)
    expect(projectRow("shop")).toHaveTextContent("2")
    expect(projectRow("api")).toHaveTextContent("1")
    // shop is where the focus is: its sessions show, api's don't
    expect(screen.getByRole("button", { name: "Fold shop" })).toHaveAttribute(
      "aria-expanded",
      "true",
    )
    expect(screen.getByRole("button", { name: "Open api" })).toBeInTheDocument()
    expect(screen.getAllByText("New chat or terminal")).toHaveLength(1)
    void shop2
  })

  it("a folder with no repo is its own project", () => {
    terminalIn("/w/notes")
    render(<Sidebar />)
    expect(projectRow("notes")).toBeInTheDocument()
  })

  it("a worktree hexmap made shows under its project", () => {
    useNewSession.setState({ worktrees: { "/cfg/worktrees/shop-1/hexmap-x": "/w/shop" } })
    terminalIn("/w/shop", "/w/shop")
    terminalIn("/cfg/worktrees/shop-1/hexmap-x", "/cfg/worktrees/shop-1/hexmap-x", "hexmap/x")
    const { container } = render(<Sidebar />)
    expect(projectRow("shop")).toHaveTextContent("2")
    expect(container.querySelectorAll(".side-project-name")).toHaveLength(1)
  })

  it("clicking a session shows it (and leaves the Map)", () => {
    const a = terminalIn("/w/shop", "/w/shop")
    terminalIn("/w/shop", "/w/shop")
    st().openView("fleet")
    render(<Sidebar />)
    fireEvent.click(screen.getByRole("button", { name: "Open shop" }))
    fireEvent.click(screen.getAllByTitle("shop")[0]!)
    expect(st().activeView).toBeNull()
    expect(st().tabs.find((t) => t.id === st().activeTabId)!.activeSessionId).toBe(a)
  })

  it("New chat or terminal opens New session in that project", () => {
    terminalIn("/w/shop/src", "/w/shop")
    render(<Sidebar />)
    fireEvent.click(screen.getByText("New chat or terminal"))
    expect(useNewSession.getState()).toMatchObject({ open: true, project: "/w/shop" })
  })

  it("an agent's row: its name, else its first message, else its branch; and its status", () => {
    const a = terminalIn("/w/shop", "/w/shop", "hexmap/fix-tax")
    const b = terminalIn("/w/shop", "/w/shop", "main")
    act(() =>
      st().applyAgentEvents([
        { event: "SessionStart", sessionId: "c1", paneId: a },
        { event: "UserPromptSubmit", sessionId: "c1", paneId: a },
        { event: "SessionStart", sessionId: "c2", paneId: b },
      ]),
    )
    const { rerender } = render(<Sidebar />)
    const list = () => screen.getByRole("button", { name: /^Fold shop/ }).closest(".side-project")!
    expect(within(list() as HTMLElement).getByText("hexmap/fix-tax")).toBeInTheDocument()
    expect(within(list() as HTMLElement).getByText("Claude")).toBeInTheDocument() // on main
    expect(within(list() as HTMLElement).getByLabelText("Working")).toBeInTheDocument()
    act(() => setSessionTitle(b, "Tighten address validation", "codex")) // another agent's
    rerender(<Sidebar />)
    expect(within(list() as HTMLElement).queryByText("Tighten address validation")).toBeNull()
    act(() => setSessionTitle(b, "Tighten address validation", "claude"))
    rerender(<Sidebar />)
    expect(
      within(list() as HTMLElement).getByText("Tighten address validation"),
    ).toBeInTheDocument()
    act(() => st().setAgentMeta(a, { name: "tax-fix" }))
    rerender(<Sidebar />)
    expect(within(list() as HTMLElement).getByText("tax-fix")).toBeInTheDocument()
  })

  it("an ssh terminal isn't a project: it's under Remote", () => {
    localStorage.setItem("hexmap.sidebar.remoteOpen", "1")
    st().setSshHosts([testHost("prod")])
    st().newTab(hostShellOption(testHost("prod")))
    render(<Sidebar />)
    expect(screen.getByText("No projects yet.", { exact: false })).toBeInTheDocument()
  })
})
