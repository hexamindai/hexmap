// New sessions in their own copy of the project: a git worktree under `<repo>/.hexmap/worktrees/`
// (kept out of `git status` by the repo's local info/exclude, never by a committed file).
// The naming is pure; the git calls run off any hot path, on a button press.
import { execFile } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)

/** Where a branch's worktree goes, under the repo (its name flattened to one folder). */
export function worktreeDir(root: string, branch: string): string {
  return path.join(root, ".hexmap", "worktrees", branch.replace(/[\\/]+/g, "-"))
}

export type WorktreeResult =
  { ok: true; path: string; branch: string } | { ok: false; error: string }

const git = (cwd: string, args: string[]) =>
  run("git", ["-C", cwd, ...args], { timeout: 30_000, maxBuffer: 1 << 20 }).then((r) =>
    r.stdout.trim(),
  )

/** Make `branch` in a new worktree of `root`, from the remote's default branch (else HEAD). */
export async function addWorktree(root: string, branch: string): Promise<WorktreeResult> {
  try {
    await git(root, ["check-ref-format", "--branch", branch])
  } catch {
    return { ok: false, error: `"${branch}" isn't a valid branch name.` }
  }
  try {
    const top = await git(root, ["rev-parse", "--show-toplevel"])
    const dir = worktreeDir(top, branch)
    if (fs.existsSync(dir)) return { ok: false, error: `${dir} already exists.` }
    const base = await git(top, [
      "symbolic-ref",
      "--quiet",
      "--short",
      "refs/remotes/origin/HEAD",
    ]).catch(() => "HEAD")
    await excludeHexmapDir(top)
    await git(top, ["worktree", "add", "-b", branch, dir, base || "HEAD"])
    return { ok: true, path: dir, branch }
  } catch (e) {
    const msg = (e as { stderr?: string }).stderr?.trim() || String(e)
    return { ok: false, error: msg.split("\n").pop() ?? msg }
  }
}

/** `.hexmap/` in the repo's info/exclude (shared by its worktrees), once. */
async function excludeHexmapDir(top: string): Promise<void> {
  const common = path.resolve(top, await git(top, ["rev-parse", "--git-common-dir"]))
  const file = path.join(common, "info", "exclude")
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""
  if (/^\/?\.hexmap\/?$/m.test(text)) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${text && !text.endsWith("\n") ? "\n" : ""}.hexmap/\n`)
}
