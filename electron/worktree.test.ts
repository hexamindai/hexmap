import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { isolateGitEnv } from "./test-git-env"
import { addWorktree, mainRepo, refClash, worktreeDir } from "./worktree"

// Run from a git hook (pre-push in a linked worktree), git exports GIT_DIR and friends: the
// scratch repos below must not inherit them, or every command lands in the hook's repo.
isolateGitEnv()

describe("worktreeDir", () => {
  it("puts it under the base, a folder per repo (name + path hash), one per branch", () => {
    const d = worktreeDir("/cfg/worktrees", "/w/shop", "hexmap/fix-tax")
    expect(path.basename(d)).toBe("hexmap-fix-tax")
    expect(path.basename(path.dirname(d))).toMatch(/^shop-[0-9a-f]{6}$/)
    // two repos with the same name: two folders
    expect(worktreeDir("/b", "/x/api", "b")).not.toBe(worktreeDir("/b", "/y/api", "b"))
  })
})

describe("refClash", () => {
  it("a branch can't sit beside one that's its folder or inside it", () => {
    expect(refClash(["hexmap"], "hexmap/fix")).toBe(true)
    expect(refClash(["a/b"], "a")).toBe(true)
    expect(refClash(["main", "hexmap-x"], "hexmap/fix")).toBe(false)
    expect(refClash(["Feature"], "feature", true)).toBe(true) // a case-insensitive disk
    expect(refClash(["Feature"], "feature", false)).toBe(false)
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
  const base = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "hexmap-wtb-")))
  it("makes the branch in a new worktree outside the repo, tracking nothing", async () => {
    const dir = repo()
    // a remote whose default branch is main: the new branch starts there but mustn't track it
    const remote = repo()
    execFileSync("git", ["-C", dir, "remote", "add", "origin", remote])
    execFileSync("git", ["-C", dir, "fetch", "-q", "origin"])
    execFileSync("git", ["-C", dir, "remote", "set-head", "origin", "main"])
    const b = base()
    const r = await addWorktree(dir, "hexmap/one", b)
    expect(r).toMatchObject({ ok: true, branch: "hexmap/one" })
    if (!r.ok) return
    expect(fs.existsSync(r.path)).toBe(true)
    expect(r.path.startsWith(b)).toBe(true)
    const status = execFileSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" })
    expect(status).toBe("")
    expect(() =>
      execFileSync("git", ["-C", r.path, "rev-parse", "--abbrev-ref", "@{u}"], { stdio: "pipe" }),
    ).toThrow() // no upstream: not origin/main
    // A second time: taken. A name the user typed fails; a suggested one takes the next free.
    expect(await addWorktree(dir, "hexmap/one", b)).toMatchObject({ ok: false })
    expect(await addWorktree(dir, "hexmap/one", b, true)).toMatchObject({
      ok: true,
      branch: "hexmap/one-2",
    })
  })
  it("a branch called hexmap: a suggested hexmap/… name becomes hexmap-…", async () => {
    const dir = repo()
    execFileSync("git", ["-C", dir, "branch", "hexmap"])
    expect(await addWorktree(dir, "hexmap/fix", base(), true)).toMatchObject({
      ok: true,
      branch: "hexmap-fix",
    })
  })
  it("origin/HEAD not set: the remote's own default branch (develop) is the base", async () => {
    const remote = repo()
    execFileSync("git", ["-C", remote, "checkout", "-q", "-b", "develop"])
    execFileSync("git", [
      "-C",
      remote,
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "dev",
    ])
    const dir = repo()
    execFileSync("git", ["-C", dir, "remote", "add", "origin", remote])
    execFileSync("git", ["-C", dir, "fetch", "-q", "origin"])
    execFileSync("git", ["-C", dir, "checkout", "-q", "-b", "feature-x"]) // the user's own branch
    const r = await addWorktree(dir, "hexmap/x", base())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const at = (p: string, ref: string) =>
      execFileSync("git", ["-C", p, "rev-parse", ref], { encoding: "utf8" }).trim()
    expect(at(r.path, "HEAD")).toBe(at(dir, "origin/develop"))
  })
  it("origin/HEAD names a branch that's gone (master renamed, pruned): origin/main", async () => {
    const remote = repo()
    const dir = repo()
    const g = (...a: string[]) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" })
    g("remote", "add", "origin", remote)
    g("fetch", "-q", "origin")
    g("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/master")
    const r = await addWorktree(dir, "hexmap/y", base())
    expect(r.ok).toBe(true)
  })
  it("a failed start never deletes a branch that was there (Feature vs feature)", async () => {
    const dir = repo()
    execFileSync("git", ["-C", dir, "branch", "Feature"])
    const r = await addWorktree(dir, "feature", base())
    // (on a case-insensitive disk, macOS's, the two names clash and the start fails; on a
    // case-sensitive one, Linux CI's, they're two branches and it succeeds: either way,
    // "Feature" stays)
    const insensitive = fs.existsSync(path.join(dir, ".GIT"))
    if (insensitive) expect(r.ok).toBe(false)
    const heads = execFileSync("git", ["-C", dir, "branch", "--format=%(refname:short)"], {
      encoding: "utf8",
    })
    expect(heads.split("\n")).toContain("Feature")
  })
  it("two starts at once with one suggested name: both made, under two names", async () => {
    const dir = repo()
    const b = base()
    const [x, y] = await Promise.all([
      addWorktree(dir, "hexmap/same", b, true),
      addWorktree(dir, "hexmap/same", b, true),
    ])
    expect(x.ok && y.ok).toBe(true)
    if (x.ok && y.ok) {
      expect(new Set([x.branch, y.branch])).toEqual(new Set(["hexmap/same", "hexmap/same-2"]))
      expect(fs.existsSync(x.path) && fs.existsSync(y.path)).toBe(true)
    }
  })
  it("a worktree's main checkout", async () => {
    const dir = repo()
    const r = await addWorktree(dir, "hexmap/m", base())
    expect(r.ok && (await mainRepo(r.path))).toBe(dir)
    expect(await mainRepo(os.tmpdir())).toBe(null)
  })
  it("refuses a bad branch name", async () => {
    expect(await addWorktree(repo(), "bad..name", base())).toMatchObject({ ok: false })
  })
})
