// What the app does with a headless chat session beyond its view: start one (New session) and
// carry one over to a terminal (the session header's "Open in terminal").
import { useStore } from "../store"
import { ipc } from "../lib/ipc"
import { resolveDefaultShell } from "../lib/shells"
import { resumeLine } from "../lib/new-session"
import type { ChatEntry } from "../lib/folder-entries"
import { chatBusy, closeChat, isClosingChat, openChat, useChats } from "../lib/chat-store"
import { setSessionTitle } from "../lib/session-view-store"
import { TerminalManager } from "../terminal/terminal-manager"
import { agentInfo } from "../lib/agent-kinds"

/** A new chat session in a tab of its own, its first message sent: its entry id. */
export function startChat(entry: ChatEntry, message: string): string {
  const id = useStore.getState().newChatTab(entry)
  openChat(id, entry, message)
  return id
}

/** Chat `id`'s agent session id, once known (null: it hasn't started one). */
export function chatSessionOf(id: string): string | null {
  const e = useStore.getState().objects[id]
  if (e?.kind !== "chat") return null
  return e.sessionId ?? useChats.getState().chats[id]?.sessionId ?? null
}

// The headless agent is ended first (two processes must never write one session), then the
// same session goes on in the agent's own terminal UI, in the chat's folder.
/** Close chat `id` and resume its session in a new terminal tab. */
export async function openChatInTerminal(tabId: string, id: string): Promise<string> {
  // (once: a second click while the first still waits for the process would resume it twice)
  if (moving.has(id) || isClosingChat(id)) return ""
  moving.add(id)
  try {
    return await moveToTerminal(tabId, id)
  } finally {
    moving.delete(id)
  }
}

const moving = new Set<string>()

async function moveToTerminal(tabId: string, id: string): Promise<string> {
  const s = useStore.getState()
  const e = s.objects[id]
  if (e?.kind !== "chat") return "This isn't a chat session."
  const sid = chatSessionOf(id)
  const shell = resolveDefaultShell(s.shells, s.settings.defaultShell)
  if (!sid) return "It hasn't started a session yet: send it a message first."
  if (!shell) return "No shell found on this computer."
  const agent = (await ipc.agentsInstalled().catch(() => [])).find((a) => a.kind === e.agent)
  const line = agent && resumeLine(agent, sid)
  if (!line) return "Its agent isn't installed on this computer."
  // (at work or waiting on you: ending it here stops that, so ask first, as closing does)
  if (
    chatBusy(id) &&
    !window.confirm(
      `${agentInfo(e.agent).label} is still working in this chat. Continue it in a terminal? Its current turn stops.`,
    )
  )
    return ""
  await closeChat(id) // (once its process is gone: the terminal's resume never writes beside it)
  useStore.getState().newTab(shell, e.cwd)
  const { tabs, activeTabId } = useStore.getState()
  const term = tabs.find((t) => t.id === activeTabId)?.activeSessionId
  if (term) {
    if (e.title) setSessionTitle(term, e.title, e.agent)
    // (a command, a flag and an id: the same line in any shell)
    TerminalManager.launchOnStart(term, line)
  }
  useStore.getState().closeSurface(tabId, id)
  return ""
}
