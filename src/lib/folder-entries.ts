// Folder entries (docs/architecture/features/WORKDIR_OBJECTS.md, step 2): a pane tab showing a folder on a
// fixed path. The entry itself lives in the store's `objects`, keyed by its `obj-` id; what the
// view has open lives in `folderViews`, apart from `tabs` (a toggle mustn't re-run the WebGL
// reconcile and the layout save that every `tabs` change does). Pure.
import { OBJECT_PREFIX } from "./entries"
import { samePath } from "./agent-dirs"
import type { WslContext } from "./wsl"
import type { AgentKind } from "./agent-graph"

/** A folder shown in a pane. */
export interface FolderEntry {
  kind: "folder"
  path: string
  wsl?: WslContext // a WSL pane's folder: a Linux path, read through the distro's share
}

/** A file shown in a pane (step 3a). A peek is replaced by the next peek in its pane. */
export interface FileEntry {
  kind: "file"
  path: string
  wsl?: WslContext
  line?: number // where to scroll when it opens (a path click's `:line`)
  seq?: number // bumped when it's asked to go to `line` again (runtime: not saved)
  peek?: true
  // How it shows when not the default (absent: a markdown file's Preview, any other's source).
  // An older build reads only "diff"; it shows a "source" one as source anyway.
  view?: "diff" | "source"
  anchor?: string // a markdown heading to scroll to when it opens (runtime: not saved)
}

/** Whether a path is markdown (its file tab renders it, Preview by default). */
export const isMarkdownPath = (p: string) => /\.(?:md|markdown)$/i.test(p)

/** What a file entry shows, its default filled in. */
export const viewOf = (f: FileEntry): "source" | "diff" | "preview" =>
  f.view ?? (isMarkdownPath(f.path) ? "preview" : "source")

/** A headless chat session (lib/chat-session): the agent runs with no terminal behind it. */
export interface ChatEntry {
  kind: "chat"
  agent: AgentKind
  cwd: string // where the agent works (a project, or its worktree)
  project?: string // the project New session picked it in (a worktree's own project)
  title?: string // its first message
  sessionId?: string // the agent's session, once it confirmed it (resume)
  path?: undefined // (no path of its own: `cwd`)
  wsl?: undefined // (never in WSL: the agent runs on this computer)
}

/** A pane entry that isn't a terminal. */
export type ObjectEntry = FolderEntry | FileEntry | ChatEntry

/** The folder an entry stands in: a folder's own path, a file's parent, a chat's cwd. */
export function placeOf(o: ObjectEntry): { path: string; wsl?: WslContext } {
  if (o.kind === "chat") return { path: o.cwd }
  if (o.kind === "folder") return { path: o.path, ...(o.wsl ? { wsl: o.wsl } : {}) }
  let parent = o.path.replace(/[\\/][^\\/]*$/, "") || (o.path.startsWith("/") ? "/" : o.path)
  if (/^[A-Za-z]:$/.test(parent)) parent += "\\" // a drive's root is C:\, not C: (that's a cwd)
  return { path: parent, ...(o.wsl ? { wsl: o.wsl } : {}) }
}

/** What a folder view has open (folders it expanded, big folders shown in full). */
export interface FolderView {
  expanded: string[]
  showAll: string[]
  changesOnly?: true // the changed files under it, as a flat list (the old Changes panel's job)
}

export const EMPTY_VIEW: FolderView = { expanded: [], showAll: [] }

/** A new object id (never a session id). */
export const objectId = (uuid: string) => `${OBJECT_PREFIX}${uuid}`

/** One of a terminal's folders, labelled like the sidebar's lines. */
export interface FolderChoice {
  label: "from" | "in" | "edits"
  path: string
}

// Distinct, in sidebar order: the shell's folder, the agent's, then the checkouts it edits in.
/** The folders ▤+ / "Open folder in…" offer for a terminal. */
export function folderChoices(
  shellCwd: string | undefined,
  agentCwd: string | undefined,
  edits: { shown?: string; more: string[] } | undefined,
): FolderChoice[] {
  const out: FolderChoice[] = []
  const add = (label: FolderChoice["label"], path: string | undefined) => {
    if (path && !out.some((c) => samePath(c.path, path))) out.push({ label, path })
  }
  add("from", shellCwd)
  add("in", agentCwd)
  add("edits", edits?.shown)
  for (const p of edits?.more ?? []) add("edits", p)
  return out
}

/** `view` with `dir` expanded or collapsed; the same view when nothing changes. */
export function toggleExpanded(view: FolderView, dir: string, open: boolean): FolderView {
  const has = view.expanded.includes(dir)
  if (has === open) return view
  return {
    ...view,
    expanded: open ? [...view.expanded, dir] : view.expanded.filter((d) => d !== dir),
  }
}

/** What a path click asked a file entry to go to (`line:anchor:seq`): a new one goes there once. */
export const goKeyOf = (f: FileEntry | undefined) => `${f?.line}:${f?.anchor ?? ""}:${f?.seq ?? 0}`

const chatMemo = new WeakMap<object, Record<string, ChatSessionLike>>()

/** What the git poll and the Map read of a terminal, for a headless chat: its folder. */
export interface ChatSessionLike {
  id: string
  title: string
  command: string
  args: string[]
  status: "idle"
  unread: false
  cwd: string
}

// (no process, no shell: never in `sessions`; memoized per objects map, so a selector over it
// keeps its reference)
/** The chat entries as session records the git poll and the Map can read (their folder). */
export function chatSessions(
  objects: Record<string, ObjectEntry>,
): Record<string, ChatSessionLike> {
  const hit = chatMemo.get(objects)
  if (hit) return hit
  const out: Record<string, ChatSessionLike> = {}
  for (const [id, o] of Object.entries(objects))
    if (o.kind === "chat")
      out[id] = {
        id,
        title: o.title ?? "",
        command: "",
        args: [],
        status: "idle",
        unread: false,
        cwd: o.cwd,
      }
  chatMemo.set(objects, out)
  return out
}

/** Each open chat entry's saved session as `agent:sessionId` → entry id, flat (a selector's). */
export function chatEntryPairs(objects: Record<string, ObjectEntry>): string[] {
  const out: string[] = []
  for (const [id, o] of Object.entries(objects))
    if (o.kind === "chat" && o.sessionId) out.push(`${o.agent}:${o.sessionId}`, id)
  return out
}
