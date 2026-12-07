import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { ChatView } from "./chat-view"
import { ipc } from "../lib/ipc"
import { useStore } from "../store"
import { resetStore } from "../test/helpers"
import { useSessionView } from "../lib/session-view-store"
import { TerminalManager } from "../terminal/terminal-manager"

vi.mock("../terminal/terminal-manager", () => ({
  TerminalManager: {
    bracketedPaste: () => true,
    focus: vi.fn(),
    shellAtPrompt: vi.fn(() => false),
    shellIntegrated: vi.fn(() => true),
    screenLines: vi.fn((): string[] | undefined => undefined),
  },
}))

describe("ChatView", () => {
  beforeEach(() => {
    resetStore()
    useSessionView.setState({ views: {} })
    vi.mocked(ipc.ptyWrite).mockClear()
  })

  it("shows the conversation: messages, folded reads, a tool line", async () => {
    vi.mocked(ipc.chatRead).mockResolvedValue({
      key: "k",
      rev: 1,
      more: false,
      items: [
        { id: "u", kind: "user", text: "fix the form" },
        { id: "a", kind: "assistant", text: "On **it**." },
        { id: "r1", kind: "tool", name: "Read", summary: "/w/a.ts", done: 1 },
        { id: "r2", kind: "tool", name: "Read", summary: "/w/b.ts", done: 1 },
        { id: "b", kind: "tool", name: "Bash", summary: "pnpm test", done: 1 },
      ],
    })
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    expect(await screen.findByText("fix the form")).toBeInTheDocument()
    expect(screen.getByText("it").tagName).toBe("STRONG")
    expect(screen.getByText(/Read 2 files/)).toBeInTheDocument()
    expect(screen.getByText("pnpm test")).toBeInTheDocument()
  })

  it("Enter sends the message to the agent's terminal (pasted, then Enter)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    fireEvent.change(box, { target: { value: "run the tests" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect(ipc.ptyWrite).toHaveBeenCalledWith("p1", "\x1b[200~run the tests\x1b[201~")
    await vi.advanceTimersByTimeAsync(100)
    expect(ipc.ptyWrite).toHaveBeenLastCalledWith("p1", "\r")
    expect(box).toHaveValue("")
    vi.useRealTimers()
  })

  it("the shell is at its prompt (the agent exited): nothing is sent, and it says so", async () => {
    vi.mocked(TerminalManager.shellAtPrompt).mockReturnValueOnce(true)
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    fireEvent.change(box, { target: { value: "rm -rf build" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect(ipc.ptyWrite).not.toHaveBeenCalled()
    expect(screen.getByRole("status")).toHaveTextContent("isn't running in this terminal")
    expect(box).toHaveValue("rm -rf build") // kept, to send once it's back
  })

  it("a dialog on the agent's screen (no hook told of it): the composer waits, nothing is sent", async () => {
    vi.mocked(TerminalManager.screenLines).mockReturnValue([
      " Do you trust the files in this folder?",
      " ❯ 1. Yes, proceed",
      "   2. No, exit",
      "",
      " Enter to confirm · Esc to exit",
    ])
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    await waitFor(() => expect(box).toBeDisabled())
    expect(screen.getByText(/is waiting for you/)).toBeInTheDocument()
    vi.mocked(TerminalManager.screenLines).mockReturnValue(undefined)
  })

  it("the hooks say asking but the screen shows the agent working: not locked (a stale lock)", async () => {
    const id = "p1"
    useStore.setState(
      (s) =>
        ({
          agents: {
            ...s.agents,
            rootIds: ["root:c1"],
            nodes: {
              "root:c1": {
                id: "root:c1",
                agent: "claude",
                sessionId: "c1",
                paneId: id,
                agentType: "root",
                status: "waiting",
                notified: { type: "permission_prompt" },
                recentFiles: [],
              },
            },
          },
        }) as never,
    )
    vi.mocked(TerminalManager.screenLines).mockReturnValue([
      "⏺ Running npm test…",
      "✻ Baking… (esc to interrupt)",
    ])
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId={id} kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    await waitFor(() => expect(box).toBeEnabled())
    vi.mocked(TerminalManager.screenLines).mockReturnValue(undefined)
  })

  it("a dialog that comes up between the text and its Enter: no Enter is sent", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    fireEvent.change(box, { target: { value: "also the docs" } })
    fireEvent.keyDown(box, { key: "Enter" })
    vi.mocked(TerminalManager.screenLines).mockReturnValue([
      " Do you want to proceed?",
      " ❯ 1. Yes",
      "   2. No",
      "",
      " Esc to cancel · Tab to amend",
    ])
    await vi.advanceTimersByTimeAsync(100)
    expect(ipc.ptyWrite).toHaveBeenCalledWith("p1", "\x1b[200~also the docs\x1b[201~")
    expect(ipc.ptyWrite).not.toHaveBeenCalledWith("p1", "\r")
    expect(await screen.findByText(/Not sent/)).toBeInTheDocument()
    vi.mocked(TerminalManager.screenLines).mockReturnValue(undefined)
    vi.useRealTimers()
  })

  it("a shell without integration: sent only when the screen plainly shows the agent", async () => {
    vi.mocked(TerminalManager.shellIntegrated).mockReturnValue(false)
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    fireEvent.change(box, { target: { value: "go on" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect(ipc.ptyWrite).not.toHaveBeenCalled() // a screen it can't read: nothing typed
    vi.mocked(TerminalManager.screenLines).mockReturnValue([
      "❯ ",
      "  ⏸ manual mode on · ? for shortcuts",
    ])
    fireEvent.keyDown(box, { key: "Enter" })
    expect(ipc.ptyWrite).toHaveBeenCalledWith("p1", "\x1b[200~go on\x1b[201~")
    vi.mocked(TerminalManager.shellIntegrated).mockReturnValue(true)
    vi.mocked(TerminalManager.screenLines).mockReturnValue(undefined)
  })

  it("a message starting with ! goes as text (a space before it), not an agent's shell mode", async () => {
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    fireEvent.change(box, { target: { value: "!! careful with prod" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect(ipc.ptyWrite).toHaveBeenCalledWith("p1", "\x1b[200~ !! careful with prod\x1b[201~")
  })

  it("a message that is itself a numbered question still gets its Enter (it's in the input box)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    const msg = "Which approach do you prefer?\n1. Keep the cache\n2. Drop it"
    fireEvent.change(box, { target: { value: msg } })
    fireEvent.keyDown(box, { key: "Enter" })
    // what Claude's input box shows once it's pasted: the text, its rules, no footer hint
    vi.mocked(TerminalManager.screenLines).mockReturnValue([
      "──────────",
      "❯ Which approach do you prefer?",
      "  1. Keep the cache",
      "  2. Drop it",
      "──────────",
    ])
    await vi.advanceTimersByTimeAsync(100)
    expect(ipc.ptyWrite).toHaveBeenLastCalledWith("p1", "\r")
    vi.mocked(TerminalManager.screenLines).mockReturnValue(undefined)
    vi.useRealTimers()
  })

  it("no integration (fish): once the text is in, its Enter isn't held back by the hidden footer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(TerminalManager.shellIntegrated).mockReturnValue(false)
    vi.mocked(TerminalManager.screenLines).mockReturnValue([
      "❯ ",
      "  ⏸ manual mode on · ? for shortcuts",
    ])
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    const box = await screen.findByLabelText("Message Claude")
    fireEvent.change(box, { target: { value: "run the tests" } })
    fireEvent.keyDown(box, { key: "Enter" })
    vi.mocked(TerminalManager.screenLines).mockReturnValue([
      "❯ run the tests",
      "  ⏸ manual mode on",
    ])
    await vi.advanceTimersByTimeAsync(100)
    expect(ipc.ptyWrite).toHaveBeenLastCalledWith("p1", "\r")
    vi.mocked(TerminalManager.shellIntegrated).mockReturnValue(true)
    vi.mocked(TerminalManager.screenLines).mockReturnValue(undefined)
    vi.useRealTimers()
  })

  it("a link in a reply opens in the system's browser", async () => {
    vi.mocked(ipc.chatRead).mockResolvedValue({
      key: "k",
      rev: 1,
      more: false,
      items: [{ id: "a", kind: "assistant", text: "see https://example.com/pr/12" }],
    })
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    fireEvent.click(await screen.findByRole("link"))
    expect(ipc.openExternal).toHaveBeenCalledWith("https://example.com/pr/12")
  })

  it("a link whose text hides its address asks first", async () => {
    vi.mocked(ipc.chatRead).mockResolvedValue({
      key: "k",
      rev: 1,
      more: false,
      items: [{ id: "a", kind: "assistant", text: "read [the docs](https://elsewhere.example/x)" }],
    })
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    fireEvent.click(await screen.findByRole("link", { name: "the docs" }))
    expect(ipc.openExternalConfirm).toHaveBeenCalledWith("https://elsewhere.example/x")
  })

  it("a new lead (/clear) replaces the old conversation, even before it has items", async () => {
    vi.mocked(ipc.chatRead)
      .mockResolvedValueOnce({
        key: "old",
        rev: 3,
        more: false,
        items: [{ id: "u", kind: "user", text: "old talk" }],
      })
      .mockResolvedValue({ key: "new", rev: 0, more: false, items: [] })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    expect(await screen.findByText("old talk")).toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(2500)
    await waitFor(() => expect(screen.queryByText("old talk")).toBeNull())
    vi.useRealTimers()
  })

  it("an unchanged answer keeps the list; the next read sends what it has", async () => {
    vi.mocked(ipc.chatRead)
      .mockResolvedValueOnce({
        key: "k",
        rev: 2,
        more: false,
        items: [{ id: "u", kind: "user", text: "hi" }],
      })
      .mockResolvedValue({ key: "k", rev: 2, unchanged: true })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    expect(await screen.findByText("hi")).toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(1500)
    expect(ipc.chatRead).toHaveBeenLastCalledWith("p1", { key: "k", rev: 2 })
    expect(screen.getByText("hi")).toBeInTheDocument()
    vi.useRealTimers()
  })

  it("no conversation yet: says so, and the terminal is one click away", async () => {
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    fireEvent.click(await screen.findByRole("button", { name: "terminal" }))
    expect(useSessionView.getState().views.p1).toBe("terminal")
  })
})
