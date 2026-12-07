// Every ipcMain channel is registered once: a second `handle` for the same name throws at
// startup and the window never opens (unit tests don't start main; this reads its source).
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

describe("main's IPC channels", () => {
  it("each handle / on channel is registered once", () => {
    const src = fs.readFileSync(path.join(__dirname, "main.ts"), "utf8")
    for (const kind of ["handle", "on"]) {
      const names = [...src.matchAll(new RegExp(`ipcMain\\.${kind}\\(\\s*"([^"]+)"`, "g"))].map(
        (m) => m[1]!,
      )
      const dupes = names.filter((n, i) => names.indexOf(n) !== i)
      expect(dupes, `ipcMain.${kind} registered twice`).toEqual([])
    }
  })
})
