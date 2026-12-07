// Whether a terminal shows its agent's chat over it (lib/session-view-store): then the keyboard
// belongs to the chat's composer, never to the hidden terminal underneath.
import { useStore } from "../store"
import { agentByPane } from "../lib/agent-graph"
import { useSessionView, viewOf } from "../lib/session-view-store"

export function chatShown(id: string): boolean {
  const hasAgent = !!agentByPane(useStore.getState().agents)[id]
  return viewOf(useSessionView.getState().views, id, hasAgent) === "chat"
}

/** Focus the chat's composer for terminal `id`; false when its chat isn't on screen. */
export function focusChat(id: string): boolean {
  const el = document.querySelector<HTMLElement>(`[data-chat="${CSS.escape(id)}"] textarea`)
  el?.focus()
  return !!el
}
