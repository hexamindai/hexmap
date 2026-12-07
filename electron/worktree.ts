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
// (macOS and Windows keep refs as files on a case-insensitive disk: `feature` is `Feature` there)
export const refClash = (heads: string[], name: string, foldCase = FOLD_CASE): boolean => {
  const k = (s: string) => (foldCase ? s.toLowerCase() : s)
  const n = k(name)
  return heads.some((raw) => {
    const h = k(raw)
    return h === n || h.startsWith(`${n}/`) || n.startsWith(`${h}/`)
  })
}
const FOLD_CASE = process.platform === "darwin" || process.platform === "win32"

/** The branch a new worktree starts from: origin's default, fetched now, as near as git can tell. */
async function defaultBase(top: string): Promise<string> {
  const env = await quietGitEnv(top) // (never a password, passphrase or host-key prompt)
  const has = (b: string) =>
    git(top, ["rev-parse", "--verify", "--quiet", b]).then(
      () => true,
      () => false,
    )
  // (best-effort: the branch as it is now, not as last fetched; offline keeps what's there)
  const fetched = async (b: string) => {
    await run("git", ["-C", top, "fetch", "--quiet", "origin", b], {
      timeout: 15_000,
      env,
    }).catch(() => {})
    return has(`origin/${b}`)
  }
  const head = await git(top, [
    "symbolic-ref",
    "--quiet",
    "--short",
    "refs/remotes/origin/HEAD",
  ]).catch(() => "")
  // (origin/HEAD can name a branch the remote renamed and a prune removed: checked, not trusted)
  if (head.startsWith("origin/") && (await fetched(head.slice(7)))) return head
  // not set (a remote added by hand) or stale: ask the remote which branch is its default
  const remote = await run("git", ["-C", top, "ls-remote", "--symref", "origin", "HEAD"], {
    timeout: 10_000,
    env,
  })
    .then((r) => /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(r.stdout)?.[1])
    .catch(() => undefined)
  if (remote && (await fetched(remote))) return `origin/${remote}`
  for (const b of ["origin/main", "origin/master"]) if (await has(b)) return b
  return "HEAD"
}

/** git's env for a network call that must never prompt (the user's own ssh command kept). */
async function quietGitEnv(top: string): Promise<NodeJS.ProcessEnv> {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    // (a GIT_SSH wrapper of the user's: left to run as theirs; GIT_SSH_COMMAND would win)
    ...(process.env.GIT_SSH && !process.env.GIT_SSH_COMMAND
      ? {}
      : { GIT_SSH_COMMAND: `${await sshCommand(top)} -oBatchMode=yes` }),
  }
}

/** The ssh command git would use in `top`: the env's, the repo's core.sshCommand, else ssh. */
async function sshCommand(top: string): Promise<string> {
  if (process.env.GIT_SSH_COMMAND?.trim()) return process.env.GIT_SSH_COMMAND.trim()
  const cfg = await git(top, ["config", "--get", "core.sshCommand"]).catch(() => "")
  return cfg || "ssh"
}

/** The main checkout of a worktree at `dir` (null: not a worktree of a plain repo). */
export async function mainRepo(dir: string): Promise<string | null> {
  const common = await git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).catch(
    () => "",
  )
  if (path.basename(common) !== ".git") return null // (a bare repo's worktree: no checkout)
  return fs.promises.realpath(path.dirname(common)).catch(() => null)
}

export type WorktreeResult =
  { ok: true; path: string; branch: string } | { ok: false; error: string }

// One start at a time per repo: a second start's name check sees the first one's branch, and a
// failed start's cleanup can only touch the folder and branch it made itself.
const repoLocks = new Map<string, Promise<unknown>>()
function withRepoLock<T>(top: string, fn: () => Promise<T>): Promise<T> {
  const prev = repoLocks.get(top) ?? Promise.resolve()
  const next = prev.then(fn, fn)
  const tail = next.catch(() => {})
  repoLocks.set(top, tail)
  void tail.then(() => {
    if (repoLocks.get(top) === tail) repoLocks.delete(top)
  })
  return next
}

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
  // (no repo needed: a failure here is the name, never a moved folder or a missing git)
  const valid = await run("git", ["check-ref-format", "--branch", branch]).then(
    () => true,
    (e: { code?: unknown }) => (e.code === "ENOENT" ? null : false),
  )
  if (valid === null) return { ok: false, error: "git isn't installed (or not on PATH)." }
  if (!valid) return { ok: false, error: `"${branch}" isn't a valid branch name.` }
  if (!fs.existsSync(root)) return { ok: false, error: `${root} isn't there any more.` }
  try {
    const top = await git(root, ["rev-parse", "--show-toplevel"])
    return await withRepoLock(top, () => addLocked(top, branch, base, unique))
  } catch (e) {
    return failure(e)
  }
}

const failure = (e: unknown): WorktreeResult => {
  const msg = (e as { stderr?: string }).stderr?.trim() || String(e)
  return { ok: false, error: msg.split("\n").pop() ?? msg }
}

/** addWorktree's git work, under the repo's lock. */
async function addLocked(
  top: string,
  branch: string,
  base: string,
  unique: boolean,
): Promise<WorktreeResult> {
  try {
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
    // The default branch: origin/HEAD, else origin/main or origin/master, else HEAD (said so).
    const from = await defaultBase(top)
    // (a big checkout, LFS or hooks: far past the usual 30 s; a failure leaves no half-made copy)
    try {
      await run(
        "git",
        ["-C", top, "worktree", "add", "--no-track", "-b", name, dir, from || "HEAD"],
        {
          timeout: 15 * 60_000,
          maxBuffer: 1 << 20,
        },
      )
    } catch (e) {
      // (the folder wasn't there when checked, and no other start runs meanwhile: it's this one's)
      await git(top, ["worktree", "remove", "--force", dir]).catch(() => {})
      // Only a branch this attempt made: never one that was there, in any spelling of its name
      // (deleting `feature` on a case-insensitive disk deletes the user's `Feature`).
      if (!heads.some((h) => h.toLowerCase() === name.toLowerCase()))
        await git(top, ["branch", "-D", name]).catch(() => {})
      throw e
    }
    // (as git will report it: symlinks resolved, so the renderer's lookups by root match)
    return { ok: true, path: fs.realpathSync(dir), branch: name }
  } catch (e) {
    return failure(e)
  }
}
