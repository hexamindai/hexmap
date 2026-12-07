// Whether the New session dialog is open, and for which project (none: the focused terminal's).
import { create } from "zustand"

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
