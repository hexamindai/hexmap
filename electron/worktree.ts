// New sessions in their own copy of the project: a git worktree under hexmap's config dir
// (`<config>/worktrees/<repo>/<branch>`), outside the repo, so the main checkout's tests, watchers
// and searches never walk the copies. The naming is pure; git runs on a button press only.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)

// (a folder per repo, its name plus a hash of its path: two repos called `api` don't share one)
/** Where a branch's worktree goes under `base`. */
export function worktreeDir(base: string, repoTop: string, branch: string): string {
  const repo = path.basename(repoTop) || "repo"
  const id = createHash("sha1").update(repoTop).digest("hex").slice(0, 6)
  return path.join(base, `${repo}-${id}`, branch.replace(/[\\/]+/g, "-"))
}

/** `name`, then `name-2`, `name-3`…: the candidates when a suggested name is taken. */
export const branchCandidates = (name: string, n = 20): string[] => [
  name,
  ...Array.from({ length: n - 1 }, (_, i) => `${name}-${i + 2}`),
]

/** A branch `name` can't be created beside these: the same, or one is a folder of the other. */
export const refClash = (heads: string[], name: string): boolean =>
  heads.some((h) => h === name || h.startsWith(`${name}/`) || name.startsWith(`${h}/`))

export type WorktreeResult =
  { ok: true; path: string; branch: string } | { ok: false; error: string }

const git = (cwd: string, args: string[]) =>
  run("git", ["-C", cwd, ...args], { timeout: 30_000, maxBuffer: 1 << 20 }).then((r) =>
    r.stdout.trim(),
  )

// From the remote's default branch (else HEAD); the branch tracks nothing, so its first push
// sets its own upstream, never the default's.
/** Make `branch` in a new worktree of `root` under `base`. */
export async function addWorktree(
  root: string,
  branch: string,
  base: string,
  unique = false, // a suggested name: take the next free one (`-2`, `-3`…) instead of failing
): Promise<WorktreeResult> {
  try {
    await git(root, ["check-ref-format", "--branch", branch])
  } catch {
    return { ok: false, error: `"${branch}" isn't a valid branch name.` }
  }
  try {
    const top = await git(root, ["rev-parse", "--show-toplevel"])
    // Taken: the folder, the branch, or a branch it can't sit beside (git keeps refs as files:
    // `hexmap` blocks `hexmap/x`, and `a/b` blocks `a`).
    const heads = (await git(top, ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads/"]))
      .split("\n")
      .filter(Boolean)
    const free = async (b: string) =>
      !fs.existsSync(worktreeDir(base, top, b)) && !refClash(heads, b)
    let name = branch
    if (unique) {
      // (`hexmap/…` blocked by a branch called hexmap: the same names with `hexmap-` instead)
      const alt = branch.replace(/^([^/]+)\//, "$1-")
      const found = await (async () => {
        for (const b of [...branchCandidates(branch), ...branchCandidates(alt)])
          if (await free(b)) return b
        return null
      })()
      if (!found) return { ok: false, error: `No free branch name like ${branch}.` }
      name = found
    } else if (!(await free(branch))) {
      return { ok: false, error: `A branch or worktree named ${branch} already exists.` }
    }
    const dir = worktreeDir(base, top, name)
    const from = await git(top, [
      "symbolic-ref",
      "--quiet",
      "--short",
      "refs/remotes/origin/HEAD",
    ]).catch(() => "HEAD")
    // (best-effort: the default branch as it is now, not as last fetched; offline is fine)
    if (from.startsWith("origin/"))
      await run("git", ["-C", top, "fetch", "--quiet", "origin", from.slice(7)], {
        timeout: 15_000,
        // never a password or passphrase prompt: offline-like instead
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -oBatchMode=yes" },
      }).catch(() => {})
    await git(top, ["worktree", "add", "--no-track", "-b", name, dir, from || "HEAD"])
    // (as git will report it: symlinks resolved, so the renderer's lookups by root match)
    return { ok: true, path: fs.realpathSync(dir), branch: name }
  } catch (e) {
    const msg = (e as { stderr?: string }).stderr?.trim() || String(e)
    return { ok: false, error: msg.split("\n").pop() ?? msg }
  }
}
