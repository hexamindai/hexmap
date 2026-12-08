// The pane a chat's cards are in (a terminal's session id, a chat's entry id): its policy
// decisions mark the tool calls a rule blocked (chat-cards).
import { createContext } from "react"

export const ChatPane = createContext<string | null>(null)

/** The tool call the chat is waiting on the user for (its ask's id): its step shows it. */
export const ChatWaiting = createContext<string | null>(null)
