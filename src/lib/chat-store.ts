// The renderer's side of the headless chat sessions (lib/chat-session): each open chat's state as
// its host in main reports it, apart from the app store (a streamed reply re-renders only its
// chat, never the panes or the layout save). A chat's host opens when its view first shows
// (lazily, after a relaunch too) and closes when its entry leaves the store.
import { create } from "zustand"
import { ipc } from "./ipc"
import {
  applyChatUpdate,
  EMPTY_CHAT,
  type ChatAnswer,
  type ChatState,
  type ChatUpdate,
} from "./chat-session"
import type { ChatEntry, ObjectEntry } from "./folder-entries"
import { setSessionTitle } from "./session-view-store"

export const useChats = create<{ chats: Record<string, ChatState> }>(() => ({ chats: {} }))

/** Is chat `id` at work: mid-turn, or waiting on the user's answer (its host says, not hooks)? */
export const chatBusy = (id: string): boolean => {
  const c = useChats.getState().chats[id]
  return !!c && (c.phase === "working" || !!c.ask)
}

// Opened by this renderer (a reload opens again: main attaches to the live host). While the
// open is under way its updates wait here, then go on top of the host's snapshot.
const opening = new Map<string, ChatUpdate[]>()
const opened = new Set<string>()
// Chats being closed (their agent's process not gone yet): nothing opens them meanwhile, and a
// second close waits on the first. One state every open and close checks.
const closing = new Map<string, Promise<void>>()
// Where a chat's agent session id goes (the store's entry, saved for resume): set by the app.
let sessionSink: (id: string, sid: string) => void = () => {}

/** Is chat `id` being closed (Open in terminal waits on it)? */
export const isClosingChat = (id: string): boolean => closing.has(id)

const put = (id: string, fn: (s: ChatState) => ChatState) =>
  useChats.setState((st) => {
    const cur = st.chats[id] ?? EMPTY_CHAT
    const next = fn(cur)
    return next === cur && st.chats[id] ? st : { chats: { ...st.chats, [id]: next } }
  })

// (one main runs that no entry shows, its layout never saved: closed, never left running unseen)
/** After a renderer reload: attach to every chat main still runs; close the ones no tab holds. */
export async function attachLiveChats(objects: Record<string, unknown>): Promise<void> {
  const ids = await ipc.chatLive().catch(() => [] as string[])
  for (const id of ids) {
    const e = objects[id] as ChatEntry | undefined
    if (e?.kind === "chat") openChat(id, e)
    else void closeChat(id)
  }
}

/** Start (or resume, or attach to) chat `id`'s host; `message`: a new session's first one. */
export function openChat(id: string, entry: ChatEntry, message?: string): void {
  if (opened.has(id) || opening.has(id) || closing.has(id)) return
  opening.set(id, [])
  put(id, (s) => s)
  void ipc
    .chatOpen({
      id,
      agent: entry.agent,
      cwd: entry.cwd,
      ...(entry.sessionId ? { resume: entry.sessionId } : {}),
      ...(message ? { message } : {}),
    })
    .catch(() => null)
    .then((snap) => {
      const queued = opening.get(id)
      opening.delete(id)
      if (!queued) return // closed meanwhile
      opened.add(id)
      // (its session, once known, saved on the entry even with no update to bring it)
      if (snap?.sessionId) sessionSink(id, snap.sessionId)
      put(id, () => {
        let st: ChatState = snap ?? {
          ...EMPTY_CHAT,
          phase: "failed",
          error: "hexmap couldn't start this chat.",
        }
        for (const u of queued) st = applyChatUpdate(st, u)
        return st
      })
    })
}

/** Apply main's pushed updates (one batch per tick). */
export function applyChatUpdates(
  updates: ChatUpdate[],
  onSession: (id: string, sid: string) => void,
) {
  sessionSink = onSession
  const live: ChatUpdate[] = []
  for (const u of updates) {
    const q = opening.get(u.id)
    if (q) q.push(u)
    else if (opened.has(u.id)) live.push(u)
    if (u.sessionId) onSession(u.id, u.sessionId)
  }
  if (!live.length) return
  useChats.setState((st) => {
    let chats = st.chats
    for (const u of live) {
      const cur = chats[u.id] ?? EMPTY_CHAT
      const next = applyChatUpdate(cur, u)
      if (next !== cur) chats = { ...chats, [u.id]: next }
    }
    return chats === st.chats ? st : { chats }
  })
}

export const sendChat = (id: string, text: string): Promise<boolean> =>
  ipc.chatSend(id, text).catch(() => false)

export const stopChat = (id: string) => ipc.chatInterrupt(id)

export const answerChat = (id: string, askId: string, answer: ChatAnswer) => {
  // (the card goes at once; main's update confirms it, or brings the next ask)
  put(id, (s) => (s.ask?.id === askId ? { ...s, ask: null } : s))
  ipc.chatAnswer(id, askId, answer)
}

/** End chat `id`'s host (its entry closed, or it moves to a terminal). */
export function closeChat(id: string): Promise<void> {
  const already = closing.get(id)
  if (already) return already
  opening.delete(id)
  opened.delete(id)
  useChats.setState((st) => {
    if (!(id in st.chats)) return st
    const chats = { ...st.chats }
    delete chats[id]
    return { chats }
  })
  const p = ipc
    .chatClose(id)
    .catch(() => {})
    .finally(() => closing.delete(id))
  closing.set(id, p)
  return p
}

/** Where a chat's session id is saved (the app wires the store's entry). */
export const setChatSessionSink = (fn: (id: string, sid: string) => void) => {
  sessionSink = fn
}

let known: Record<string, ObjectEntry> = {}

/** The store's entries changed: close the hosts of chats that left, name the ones there. */
export function syncChatEntries(objects: Record<string, ObjectEntry>): void {
  if (objects === known) return
  for (const [id, o] of Object.entries(known))
    if (o.kind === "chat" && objects[id]?.kind !== "chat") void closeChat(id)
  for (const [id, o] of Object.entries(objects))
    if (o.kind === "chat" && o.title && known[id] !== o) setSessionTitle(id, o.title, o.agent)
  known = objects
}
