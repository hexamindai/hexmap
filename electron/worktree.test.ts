import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { addWorktree, worktreeDir } from "./worktree"

describe("worktreeDir", () => {
  it("puts it under the repo's .hexmap/worktrees, one folder per branch", () => {
    expect(worktreeDir("/r", "hexmap/fix-tax")).toBe(
      path.join("/r", ".hexmap", "worktrees", "hexmap-fix-tax"),
    )
  })
})

describe("addWorktree (real git)", () => {
  const repo = () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "hexmap-wt-")))
    const g = (...a: string[]) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" })
    g("init", "-q", "-b", "main")
    g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "first")
    return dir
  }
  it("makes the branch in a new worktree and keeps .hexmap out of git status", async () => {
    const dir = repo()
    const r = await addWorktree(dir, "hexmap/one")
    expect(r).toMatchObject({ ok: true, branch: "hexmap/one" })
    if (!r.ok) return
    expect(fs.existsSync(r.path)).toBe(true)
    const status = execFileSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" })
    expect(status).toBe("")
    // A second time: the folder is there already.
    expect(await addWorktree(dir, "hexmap/one")).toMatchObject({ ok: false })
  })
  it("refuses a bad branch name", async () => {
    expect(await addWorktree(repo(), "bad..name")).toMatchObject({ ok: false })
  })
})
