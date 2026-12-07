// The last update check, kept for the app's run (the sidebar's badge mounts again each time the
// sidebar shows: it never asks GitHub again for that).
import type { UpdateStatus } from "./version"

export const updateCheck: { at: number; status: UpdateStatus | null } = { at: 0, status: null }

/** Forget the last check (tests). */
export const resetUpdateCheck = () => {
  updateCheck.at = 0
  updateCheck.status = null
}
