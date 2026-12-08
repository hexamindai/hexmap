// Chat or Terminal: how each agent session is shown (docs/architecture/DESIGN.md, "Session: Chat
// and Terminal"). An agent pane shows its chat unless the user switched it to its terminal; a
// plain shell is always its terminal. Not persisted yet (prototype).
import { create } from "zustand"

export type SessionView = "chat" | "terminal"

// `titles`: a terminal's first message from New session, the agent it was typed for and, once
// it starts, that agent's session (a later session in the terminal isn't named after it)
type Title = { text: string; agent: string; session?: string }
export const useSessionView = create<{
  views: Record<string, SessionView>
  titles: Record<string, Title>
}>(() => ({ views: {}, titles: {} }))

/** Tie each title still waiting for its session to the agent session leading its terminal. */
export function bindTitles(leads: Record<string, { agent: string; sessionId: string }>): void {
  useSessionView.setState((s) => {
    let next: Record<string, Title> | null = null
    for (const [id, t] of Object.entries(s.titles)) {
      const lead = leads[id]
      if (t.session || !lead || lead.agent !== t.agent) continue
      next ??= { ...s.titles }
      next[id] = { ...t, session: lead.sessionId }
    }
    return next ? { titles: next } : s
  })
}

export const setSessionTitle = (id: string, text: string, agent: string) =>
  useSessionView.setState((s) =>
    !text || (s.titles[id]?.text === text && s.titles[id]?.agent === agent)
      ? s
      : { titles: { ...s.titles, [id]: { text, agent } } },
  )

/** Terminal `id`'s first message, if `agent` is the one it was typed for. */
export const titleFor = (
  titles: Record<string, Title>,
  id: string,
  agent: string | undefined,
  session?: string, // the session leading the terminal now
): string | undefined => {
  const t = titles[id]
  if (!agent || t?.agent !== agent) return undefined
  return !t.session || !session || t.session === session ? t.text : undefined
}

export const setSessionView = (id: string, view: SessionView) =>
  useSessionView.setState((s) => (s.views[id] === view ? s : { views: { ...s.views, [id]: view } }))

/** What a terminal session shows: its terminal, always. A session's kind is chosen when it
 *  starts (docs/plan/active/PR3_HEADLESS_CHAT.md): a Chat session draws the conversation from
 *  the agent's own stream; a Terminal session is the agent's TUI, never a chat read from its
 *  transcript (which only gets whole messages: no streaming, no thinking). */
export const viewOf = (
  views: Record<string, SessionView>,
  id: string,
  hasAgent: boolean,
): SessionView => {
  void views
  void id
  void hasAgent
  return "terminal"
}
