// Whether the New session dialog is open, and for which project (none: the focused terminal's).
import { create } from "zustand"
import { ipc } from "./ipc"
import { pathKey } from "./new-session"

// `worktrees`: each worktree the dialog made → its project (a session there is that project's,
// not a new one). This run only; after a restart hexmap's worktree folders are left out instead.
export const useNewSession = create<{
  open: boolean
  project?: string
  worktrees: Record<string, string>
}>(() => ({ open: false, worktrees: {} }))
export const openNewSession = (project?: string) => useNewSession.setState({ open: true, project })
export const closeNewSession = () => useNewSession.setState({ open: false, project: undefined })
export const rememberWorktree = (worktree: string, project: string) =>
  useNewSession.setState((s) => ({ worktrees: { ...s.worktrees, [worktree]: project } }))

let worktreesDir: Promise<string> | null = null
/** Where hexmap's worktrees are (asked once; "" if main can't say). */
export const hexmapWorktreesDir = (): Promise<string> =>
  (worktreesDir ??= ipc.worktreesDir().catch(() => ""))

// (a worktree from an earlier run: main asks git for its main checkout; this run's are known)
/** Map each root under hexmap's worktrees folder back to its project; capped at `ms`. */
export async function mapWorktrees(roots: Iterable<string>, ms = 800): Promise<void> {
  const dir = await hexmapWorktreesDir()
  if (!dir) return
  const base = `${pathKey(dir)}/`
  const known = new Set(Object.keys(useNewSession.getState().worktrees).map(pathKey))
  const todo = [...new Set(roots)].filter(
    (r) => pathKey(r).startsWith(base) && !known.has(pathKey(r)),
  )
  if (!todo.length) return
  await Promise.race([
    Promise.all(
      todo.map((r) =>
        ipc.mainRepo(r).then(
          (p) => p && rememberWorktree(r, p),
          () => {},
        ),
      ),
    ),
    new Promise((ok) => setTimeout(ok, ms)),
  ])
}
