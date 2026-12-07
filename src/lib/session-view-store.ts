// Chat or Terminal: how each agent session is shown (docs/architecture/DESIGN.md, "Session: Chat
// and Terminal"). An agent pane shows its chat unless the user switched it to its terminal; a
// plain shell is always its terminal. Not persisted yet (prototype).
import { create } from "zustand"

export type SessionView = "chat" | "terminal"

// `titles`: a session's name from its first message (New session), until the agent names it
export const useSessionView = create<{
  views: Record<string, SessionView>
  titles: Record<string, string>
}>(() => ({ views: {}, titles: {} }))

export const setSessionTitle = (id: string, title: string) =>
  useSessionView.setState((s) =>
    !title || s.titles[id] === title ? s : { titles: { ...s.titles, [id]: title } },
  )

export const setSessionView = (id: string, view: SessionView) =>
  useSessionView.setState((s) => (s.views[id] === view ? s : { views: { ...s.views, [id]: view } }))

/** What a session shows: its chosen view, else chat while an agent runs in it. */
export const viewOf = (
  views: Record<string, SessionView>,
  id: string,
  hasAgent: boolean,
): SessionView => (hasAgent ? (views[id] ?? "chat") : "terminal")
