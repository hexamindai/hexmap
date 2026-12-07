// Whether the New session dialog is open, and for which project (none: the focused terminal's).
import { create } from "zustand"

export const useNewSession = create<{ open: boolean; project?: string }>(() => ({ open: false }))
export const openNewSession = (project?: string) => useNewSession.setState({ open: true, project })
export const closeNewSession = () => useNewSession.setState({ open: false, project: undefined })
