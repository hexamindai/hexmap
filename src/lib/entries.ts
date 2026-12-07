// What a pane entry is. A terminal's entry id is its session id; folders and files
// (docs/architecture/features/WORKDIR_OBJECTS.md) get ids with OBJECT_PREFIX, headless chat
// sessions (docs/plan/active/PR3_HEADLESS_CHAT.md) ids with CHAT_PREFIX: never a session id.

export const OBJECT_PREFIX = "obj-"
export const CHAT_PREFIX = "chat-"

/** A terminal entry (a session id), not a folder, file or chat. */
export const isTerminalEntry = (id: string): boolean =>
  !id.startsWith(OBJECT_PREFIX) && !id.startsWith(CHAT_PREFIX)

/** A headless chat session's entry. */
export const isChatEntry = (id: string): boolean => id.startsWith(CHAT_PREFIX)

/** A new chat entry id. */
export const chatId = (uuid: string) => `${CHAT_PREFIX}${uuid}`
