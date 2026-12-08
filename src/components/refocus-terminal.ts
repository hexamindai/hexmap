import { useStore } from "../store"
import { isChatEntry, isTerminalEntry } from "../lib/entries"
import { focusChat } from "../terminal/chat-shown"
import { TerminalManager } from "../terminal/terminal-manager"
import { overlayOpen } from "./overlay-open"
export { overlayOpen }

// (a terminal: its chat's composer when it's shown as a chat; a headless chat: its composer; a
// folder / file view: its element)
/** Give the keyboard to entry `id`. */
export function focusEntry(id: string): void {
  if (isTerminalEntry(id))
    TerminalManager.focus(id) // (its chat's composer when that's shown)
  else if (isChatEntry(id)) focusChat(id)
  else document.querySelector<HTMLElement>(`[data-entry="${id}"]`)?.focus()
}

/** Entry `id` of tab `tabId` is where the store says the keyboard is. */
export function isFocusedEntry(tabId: string, id: string): boolean {
  const s = useStore.getState()
  if (s.activeView || s.activeTabId !== tabId) return false
  if (overlayOpen()) return false
  return s.tabs.find((t) => t.id === tabId)?.activeEntryId === id
}

/** Give the keyboard to the active tab's focused entry, now. */
export function focusActiveEntry(): void {
  const s = useStore.getState()
  if (s.activeView) return // the panes are parked behind a view: never focus an inert terminal
  const id = s.tabs.find((t) => t.id === s.activeTabId)?.activeEntryId
  if (id) focusEntry(id)
}

/** Give the keyboard back to the active entry (after a rename or a menu) — unless by the
 *  next frame something else took it (a text field, the close dialog, a new split). */
export function refocusActiveTerminal(): void {
  requestAnimationFrame(() => {
    const el = document.activeElement
    if (el && el !== document.body) return
    focusActiveEntry()
  })
}

/** Keys back to the dialog a control is in (the focused button is going away). */
export const toDialog = (el: HTMLElement) => el.closest<HTMLElement>("[role=dialog]")?.focus()

/** Show session `id`: its tab and pane, the keyboard in it (leaving the Map if it's on screen). */
export function openSession(id: string): void {
  const s = useStore.getState()
  const before = s.activeTabId
  s.focusSession(id)
  // (another tab: everything now on screen there is seen, as a tab click does)
  const now = useStore.getState().activeTabId
  if (now && now !== before) useStore.getState().revealTab(now)
  if (s.activeView) s.showTerminals()
  requestAnimationFrame(() => focusEntry(id))
}
