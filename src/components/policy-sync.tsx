// Keeps main's policy host and the renderer's policy store in step (docs/plan/active/
// PR4_POLICY_GATE.md): the projects hexmap knows go to main (it reads their files), the files'
// state comes back. Renders nothing.
import { useEffect, useMemo } from "react"
import { ipc } from "../lib/ipc"
import { useStore } from "../store"
import { useNewSession } from "../lib/new-session-store"
import { usePolicy } from "../lib/policy-store"
import { useProjects } from "./use-projects"

export function PolicySync() {
  const { projects } = useProjects()
  const worktrees = useNewSession((s) => s.worktrees)
  const roots = useMemo(() => projects.map((p) => p.root), [projects])
  const key = `${roots.join("\n")}\u0000${JSON.stringify(worktrees)}`
  useEffect(() => {
    ipc.policyProjects(roots, worktrees)
    // (key: the same projects re-rendered send nothing)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // (a pane gone, a terminal or a chat: its decisions go with it)
  useEffect(
    () =>
      useStore.subscribe((s, prev) => {
        if (s.sessions === prev.sessions && s.objects === prev.objects) return
        const gone = Object.keys(usePolicy.getState().decisions).filter(
          (id) => !s.sessions[id] && !s.objects[id],
        )
        if (gone.length) usePolicy.getState().dropPanes(gone)
      }),
    [],
  )
  useEffect(() => {
    let live = true
    void ipc.policyState().then((s) => live && usePolicy.getState().setState(s))
    const off = ipc.onPolicyState((s) => usePolicy.getState().setState(s))
    return () => {
      live = false
      off()
    }
  }, [])
  return null
}
