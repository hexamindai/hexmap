// Whether a terminal shows its agent's chat over it (lib/session-view-store): then the keyboard
// belongs to the chat's composer, never to the hidden terminal underneath.
import { useStore } from "../store"
import { agentByPane } from "../lib/agent-graph"
import { useSessionView, viewOf } from "../lib/session-view-store"

export function chatShown(id: string): boolean {
  const hasAgent = !!agentByPane(useStore.getState().agents)[id]
  return viewOf(useSessionView.getState().views, id, hasAgent) === "chat"
}

// (its composer, or the chat itself while the agent waits and the composer is disabled)
/** Give terminal `id`'s chat the keyboard; false when nothing took it. */
export function focusChat(id: string): boolean {
  const view = document.querySelector<HTMLElement>(`[data-chat="${CSS.escape(id)}"]`)
  if (!view) return false
  const box = view.querySelector<HTMLTextAreaElement>("textarea")
  const el = box && !box.disabled ? box : view
  el.focus()
  return document.activeElement === el
}
