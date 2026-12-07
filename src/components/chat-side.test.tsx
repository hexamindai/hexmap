import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { ChatSide } from "./chat-side"
import { ipc } from "../lib/ipc"
import { useStore } from "../store"
import { resetStore } from "../test/helpers"

const status = {
  isRepo: true,
  root: "/w/app",
  branch: "fix",
  ahead: 0,
  behind: 0,
  files: [
    { path: "src/a.ts", name: "a.ts", dir: "src", status: "M" as const, add: 8, del: 3 },
    { path: "b.ts", name: "b.ts", dir: "", status: "?" as const, add: 0, del: 0 },
  ],
  add: 8,
  del: 3,
}

describe("ChatSide", () => {
  beforeEach(() => {
    resetStore()
    vi.mocked(ipc.gitStatus).mockClear()
    useStore.setState({
      sessions: {
        p1: { id: "p1", command: "zsh", args: [], cwd: "/w/app", status: "idle" },
      } as never,
      paneGit: {
        p1: {
          branch: "fix",
          root: "/w/app",
          pr: { number: 42, state: "open", url: "https://github.com/o/r/pull/42" },
        },
      },
    })
  })

  it("lists the folder's changes, the branch's PR and the session", async () => {
    vi.mocked(ipc.gitStatus).mockResolvedValue(status)
    render(<ChatSide sessionId="p1" kind="claude" />)
    expect(await screen.findByText("a.ts")).toBeInTheDocument()
    expect(screen.getByText("2 files")).toBeInTheDocument()
    expect(screen.getByText("+8")).toBeInTheDocument()
    expect(screen.getByText("new")).toBeInTheDocument() // (an untracked file: no counts)
    expect(ipc.gitStatus).toHaveBeenCalledWith("/w/app", undefined)
    expect(screen.getByText("#42")).toBeInTheDocument()
    expect(screen.getByText("project folder")).toBeInTheDocument()
  })

  it("the PR opens the pull requests dialog", async () => {
    render(<ChatSide sessionId="p1" kind="claude" />)
    fireEvent.click(await screen.findByTitle(/pull requests dialog/))
    expect(useStore.getState().prDialogOpen).toBe(true)
  })

  it("an ssh session: no folder, no git", () => {
    useStore.setState({
      sessions: {
        p1: { id: "p1", command: "ssh", args: [], status: "idle", remote: { target: "h" } },
      } as never,
    })
    render(<ChatSide sessionId="p1" kind="claude" />)
    expect(ipc.gitStatus).not.toHaveBeenCalled()
    expect(screen.queryByText("Changes")).toBeNull()
  })
})
