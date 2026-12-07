import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { ChatView } from "./chat-view"
import { ipc } from "../lib/ipc"
import { resetStore } from "../test/helpers"
import { useSessionView } from "../lib/session-view-store"
import { TerminalManager } from "../terminal/terminal-manager"

vi.mock("../terminal/terminal-manager", () => ({
  TerminalManager: {
    bracketedPaste: () => true,
    focus: vi.fn(),
    shellAtPrompt: vi.fn(() => false),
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

  it("a link in a reply opens in the system's browser", async () => {
    vi.mocked(ipc.chatRead).mockResolvedValue({
      key: "k",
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
      more: false,
      items: [{ id: "a", kind: "assistant", text: "read [the docs](https://elsewhere.example/x)" }],
    })
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    fireEvent.click(await screen.findByRole("link", { name: "the docs" }))
    expect(ipc.openExternalConfirm).toHaveBeenCalledWith("https://elsewhere.example/x")
  })

  it("no conversation yet: says so, and the terminal is one click away", async () => {
    vi.mocked(ipc.chatRead).mockResolvedValue(null)
    render(<ChatView sessionId="p1" kind="claude" focused={false} />)
    fireEvent.click(await screen.findByRole("button", { name: "terminal" }))
    expect(useSessionView.getState().views.p1).toBe("terminal")
  })
})
