import os from "node:os"
import { afterAll, beforeAll } from "vitest"

/** Cuts a test file's real-git calls off from ambient git state, restored after the file.
 *  Run from a git hook (pre-push, often in a linked worktree), git exports GIT_DIR,
 *  GIT_INDEX_FILE and friends pointing at the REAL repo: a scratch `git init` / `commit` /
 *  `worktree add` (and code under test, which inherits process.env) would act on it — once
 *  set core.bare=true and made branches and worktrees in the user's checkout. System and
 *  global config (identity, gpg signing, hooksPath) are ignored too. */
export function isolateGitEnv(): void {
  const saved: Record<string, string | undefined> = {}
  beforeAll(() => {
    for (const k of Object.keys(process.env)) {
      if (k.startsWith("GIT_")) {
        saved[k] = process.env[k]
        delete process.env[k]
      }
    }
    process.env.GIT_CONFIG_NOSYSTEM = "1"
    process.env.GIT_CONFIG_GLOBAL = os.devNull
  })
  afterAll(() => {
    delete process.env.GIT_CONFIG_NOSYSTEM
    delete process.env.GIT_CONFIG_GLOBAL
    for (const [k, v] of Object.entries(saved)) process.env[k] = v
  })
}
