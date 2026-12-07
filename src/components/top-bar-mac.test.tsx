import { describe, it, expect, beforeEach, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { TopBar } from "./top-bar"
import { ipc } from "../lib/ipc"
import { resetStore } from "../test/helpers"
import { useStore } from "../store"

vi.mock("../lib/platform", async (orig) => ({
  ...(await orig<typeof import("../lib/platform")>()),
  isMac: true,
}))

beforeEach(() => {
  resetStore()
  vi.clearAllMocks()
  // (the strip sits under macOS's buttons only while the sidebar, their usual place, is folded)
  useStore.setState({ sidebarCollapsed: true })
})

describe("TopBar on macOS", () => {
  it("draws no window controls: the system's own sit inset, with room left for them", () => {
    const { container } = render(<TopBar />)
    expect(screen.queryByTitle("Minimize")).toBeNull()
    expect(screen.queryByTitle("Close")).toBeNull()
    expect(container.querySelector(".topbar")).toHaveClass("mac-buttons")
  })

  it("with the sidebar open, they sit over the sidebar: no room kept in the strip", () => {
    useStore.setState({ sidebarCollapsed: false })
    const { container } = render(<TopBar />)
    expect(container.querySelector(".topbar")).not.toHaveClass("mac-buttons")
  })

  it("on the Map (sidebar open) the strip hides: the Map's header is the drag area", () => {
    useStore.setState({ sidebarCollapsed: false, activeView: "fleet" })
    const { container } = render(<TopBar />)
    expect(container.querySelector(".topbar")).toHaveClass("on-view")
  })

  it("full screen hides the system buttons, so the room goes too", () => {
    let push: (full: boolean) => void = () => {}
    vi.mocked(ipc.onFullScreenChange).mockImplementationOnce((cb) => {
      push = cb
      return () => {}
    })
    const { container } = render(<TopBar />)
    act(() => push(true))
    expect(container.querySelector(".topbar")).not.toHaveClass("mac-buttons")
    act(() => push(false))
    expect(container.querySelector(".topbar")).toHaveClass("mac-buttons")
  })
})
