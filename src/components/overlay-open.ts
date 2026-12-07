// Whether an overlay has the keyboard (no pane takes it). Its own module: the terminal manager
// and the focus helpers both read it, and must not import each other.
import { useStore } from "../store"
import { useNewSession } from "../lib/new-session-store"

/** An overlay has the keyboard (palette, settings, PR dialog, a preview, the close confirm,
 *  New session): no pane takes it, whatever starts or ends behind. */
export function overlayOpen(): boolean {
  const s = useStore.getState()
  return (
    s.paletteOpen ||
    s.settingsOpen ||
    s.prDialogOpen ||
    !!s.preview ||
    !!s.closeConfirm ||
    useNewSession.getState().open
  )
}
