import { describe, it, expect, beforeEach, vi } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import { UpdateBadge } from "./footer-notices"
import { resetUpdateCheck } from "../lib/update-check"
import { ipc } from "../lib/ipc"
import { resetStore } from "../test/helpers"

beforeEach(() => {
  resetStore()
  resetUpdateCheck()
  vi.clearAllMocks()
  vi.mocked(ipc.appVersion).mockResolvedValue("0.1.24")
})

const upToDate = { current: "0.1.24", latest: "0.1.24", updateAvailable: false, url: "" }
const hasUpdate = {
  current: "0.1.24",
  latest: "0.1.25",
  updateAvailable: true,
  url: "https://github.com/hexamindai/hexmap/releases/latest",
}
const failed = { current: "0.1.24", latest: null, updateAvailable: false, url: "" }

describe("UpdateBadge", () => {
  it("asks once per run: shown again, it keeps the answer without asking again", async () => {
    vi.mocked(ipc.checkUpdate).mockResolvedValue(hasUpdate)
    const first = render(<UpdateBadge />)
    await screen.findByRole("button", { name: /0\.1\.25 is out/ })
    first.unmount()
    render(<UpdateBadge />)
    expect(await screen.findByRole("button", { name: /0\.1\.25 is out/ })).toBeInTheDocument()
    expect(ipc.checkUpdate).toHaveBeenCalledTimes(1)
  })

  it("shows nothing while hexmap is current", async () => {
    vi.mocked(ipc.checkUpdate).mockResolvedValue(upToDate)
    const { container } = render(<UpdateBadge />)
    await waitFor(() => expect(ipc.checkUpdate).toHaveBeenCalled())
    expect(container.textContent).toBe("")
  })

  it("pings and links to the release when an update is available", async () => {
    vi.mocked(ipc.checkUpdate).mockResolvedValue(hasUpdate)
    render(<UpdateBadge />)
    const badge = await screen.findByRole("button", { name: /0\.1\.25 is out/ })
    expect(badge).toHaveAttribute("title", expect.stringContaining("Update available: v0.1.25"))
    expect(badge.querySelector(".dot.pulse")).not.toBeNull()
    fireEvent.click(badge)
    expect(ipc.openExternal).toHaveBeenCalledWith(
      "https://github.com/hexamindai/hexmap/releases/latest",
    )
  })

  it("stays silent if the check fails (latest null)", async () => {
    vi.mocked(ipc.checkUpdate).mockResolvedValue(failed)
    const { container } = render(<UpdateBadge />)
    await waitFor(() => expect(ipc.checkUpdate).toHaveBeenCalled())
    expect(container.textContent).toBe("")
  })
})
