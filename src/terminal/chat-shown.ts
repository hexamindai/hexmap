// Whether a terminal shows its agent's chat over it (lib/session-view-store): then the keyboard
// belongs to the chat's composer, never to the hidden terminal underneath.
import { useStore } from "../store"
import { agentByPane } from "../lib/agent-graph"
import { useSessionView, viewOf } from "../lib/session-view-store"

export function chatShown(id: string): boolean {
  const hasAgent = !!agentByPane(useStore.getState().agents)[id]
  return viewOf(useSessionView.getState().views, id, hasAgent) === "chat"
}

/** Give terminal `id`'s chat the keyboard: its composer, or (disabled while the agent waits)
 *  the chat itself. False when the chat isn't mounted yet or nothing took the focus. */
export function focusChat(id: string): boolean {
  const view = document.querySelector<HTMLElement>(`[data-chat="${CSS.escape(id)}"]`)
  if (!view) return false
  const box = view.querySelector<HTMLTextAreaElement>("textarea")
  const el = box && !box.disabled ? box : view
  el.focus()
  return document.activeElement === el
}
