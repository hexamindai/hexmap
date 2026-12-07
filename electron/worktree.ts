// New sessions in their own copy of the project: a git worktree under hexmap's config dir
// (`<config>/worktrees/<repo>/<branch>`), outside the repo, so the main checkout's tests, watchers
// and searches never walk the copies. The naming is pure; git runs on a button press only.
import { execFile } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)

/** Where a branch's worktree goes: under `base`, a folder per repo, one per branch (flattened). */
export function worktreeDir(base: string, repoTop: string, branch: string): string {
  const repo = path.basename(repoTop) || "repo"
  return path.join(base, repo, branch.replace(/[\\/]+/g, "-"))
}

export type WorktreeResult =
  { ok: true; path: string; branch: string } | { ok: false; error: string }

const git = (cwd: string, args: string[]) =>
  run("git", ["-C", cwd, ...args], { timeout: 30_000, maxBuffer: 1 << 20 }).then((r) =>
    r.stdout.trim(),
  )

/** Make `branch` in a new worktree of `root` under `base`, from the remote's default branch (else
 *  HEAD). The branch tracks nothing: its first push sets its own upstream, never the default's. */
export async function addWorktree(
  root: string,
  branch: string,
  base: string,
): Promise<WorktreeResult> {
  try {
    await git(root, ["check-ref-format", "--branch", branch])
  } catch {
    return { ok: false, error: `"${branch}" isn't a valid branch name.` }
  }
  try {
    const top = await git(root, ["rev-parse", "--show-toplevel"])
    const dir = worktreeDir(base, top, branch)
    if (fs.existsSync(dir)) return { ok: false, error: `${dir} already exists.` }
    const from = await git(top, [
      "symbolic-ref",
      "--quiet",
      "--short",
      "refs/remotes/origin/HEAD",
    ]).catch(() => "HEAD")
    await git(top, ["worktree", "add", "--no-track", "-b", branch, dir, from || "HEAD"])
    return { ok: true, path: dir, branch }
  } catch (e) {
    const msg = (e as { stderr?: string }).stderr?.trim() || String(e)
    return { ok: false, error: msg.split("\n").pop() ?? msg }
  }
}
