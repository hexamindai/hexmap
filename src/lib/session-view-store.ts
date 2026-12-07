// Chat or Terminal: how each agent session is shown (docs/architecture/DESIGN.md, "Session: Chat
// and Terminal"). An agent pane shows its chat unless the user switched it to its terminal; a
// plain shell is always its terminal. Not persisted yet (prototype).
import { create } from "zustand"

export type SessionView = "chat" | "terminal"

// `titles`: a terminal's first message from New session, and the agent it was typed for (a
// later agent in that terminal isn't named after it)
export const useSessionView = create<{
  views: Record<string, SessionView>
  titles: Record<string, { text: string; agent: string }>
}>(() => ({ views: {}, titles: {} }))

export const setSessionTitle = (id: string, text: string, agent: string) =>
  useSessionView.setState((s) =>
    !text || (s.titles[id]?.text === text && s.titles[id]?.agent === agent)
      ? s
      : { titles: { ...s.titles, [id]: { text, agent } } },
  )

/** Terminal `id`'s first message, if `agent` is the one it was typed for. */
export const titleFor = (
  titles: Record<string, { text: string; agent: string }>,
  id: string,
  agent: string | undefined,
): string | undefined => (agent && titles[id]?.agent === agent ? titles[id]!.text : undefined)

export const setSessionView = (id: string, view: SessionView) =>
  useSessionView.setState((s) => (s.views[id] === view ? s : { views: { ...s.views, [id]: view } }))

/** What a session shows: its chosen view, else chat while an agent runs in it. */
export const viewOf = (
  views: Record<string, SessionView>,
  id: string,
  hasAgent: boolean,
): SessionView => (hasAgent ? (views[id] ?? "chat") : "terminal")
