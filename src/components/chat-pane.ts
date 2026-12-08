// The pane a chat's cards are in (a terminal's session id, a chat's entry id): its policy
// decisions mark the tool calls a rule blocked (chat-cards).
import { createContext } from "react"

export const ChatPane = createContext<string | null>(null)
