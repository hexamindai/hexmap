// The session panel beside a chat (docs/architecture/DESIGN.md, "Session: Chat and Terminal"):
// the folder's changes, its branch's pull request, and the session's facts. Shown only while the
// chat is wide enough; its own git status poll runs only then, throttled, off the terminal path.
import { useEffect, useState } from "react"
import { useStore } from "../store"
import { ipc, type GitStatus } from "../lib/ipc"
import { paneLeads, type AgentKind } from "../lib/agent-graph"
import { AGENT_KINDS } from "../lib/agent-kinds"
import { workCwd } from "../lib/agent-dirs"
import { pathKey } from "../lib/new-session"
import { useNewSession } from "../lib/new-session-store"
import { nextGitPollDelay } from "../lib/git-poll"
import { prStateUi, type PrState } from "../lib/pane-git"
import { findPane } from "../lib/pane-tree"
import { EMPTY_VIEW } from "../lib/folder-entries"
import { formatTokens } from "../lib/tokens"
import { openLink } from "../lib/open-link"
import { wslContext } from "../lib/wsl"
import { GitMerge, GitPullRequest } from "./icons"

const GIT_MS = 5000 // this panel's own git status, at most this often
const LISTED = 8 // changed files listed; the rest as "+N more"

/** The git status of `cwd` while the panel shows (none: a remote session, or unknown yet). */
function useGit(sessionId: string, cwd: string | undefined): GitStatus | null {
  // The focused terminal's status is polled already (the app's status poll): use that one.
  const focused = useStore(
    (s) => s.tabs.find((t) => t.id === s.activeTabId)?.activeSessionId === sessionId,
  )
  const shared = useStore((s) => (focused ? s.git : null))
  const [own, setOwn] = useState<{ cwd: string; git: GitStatus } | null>(null)
  useEffect(() => {
    if (focused || !cwd) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = () => {
      if (document.visibilityState !== "visible") {
        timer = setTimeout(poll, GIT_MS)
        return
      }
      const t0 = performance.now()
      const s = useStore.getState().sessions[sessionId]
      void ipc
        .gitStatus(cwd, s ? wslContext(s.command, s.args) : undefined)
        .then((git) => {
          if (live) setOwn({ cwd, git })
        })
        .catch(() => {})
        .finally(() => {
          if (live)
            timer = setTimeout(poll, Math.max(GIT_MS, nextGitPollDelay(performance.now() - t0)))
        })
    }
    poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [focused, cwd, sessionId])
  // (the app's status follows the focus a poll late: only when it's this session's repo)
  if (focused)
    return shared?.root && cwd && (cwd === shared.root || cwd.startsWith(`${shared.root}/`))
      ? shared
      : null
  return own && own.cwd === cwd ? own.git : null
}

export function ChatSide({ sessionId, kind }: { sessionId: string; kind: AgentKind }) {
  // (a local terminal only: an ssh or another machine's pane has no folder here)
  const cwd = useStore((s) => {
    const se = s.sessions[sessionId]
    if (!se || se.remote || se.peer) return undefined
    return workCwd(s.agents, s.paneGit, sessionId, se.cwd)
  })
  const git = useGit(sessionId, cwd)
  const context = useStore((s) => paneLeads(s.agents)[sessionId]?.tokens?.context)
  const branch = useStore((s) => s.paneGit[sessionId]?.branch)
  const prNumber = useStore((s) => s.paneGit[sessionId]?.pr?.number)
  const prState = useStore((s) => s.paneGit[sessionId]?.pr?.state)
  const prUrl = useStore((s) => s.paneGit[sessionId]?.pr?.url)
  const worktrees = useNewSession((s) => s.worktrees)
  const root = git?.isRepo ? git.root : undefined
  const folder = root ?? cwd
  // A worktree: one hexmap made for a new session, or one the agent laid out in the repo.
  const inWorktree =
    !!folder &&
    (Object.keys(worktrees).some((w) => pathKey(w) === pathKey(folder)) ||
      AGENT_KINDS[kind].worktreeMarkers.some((m) => folder.replace(/\\/g, "/").includes(m)))

  const reviewChanges = () => {
    if (!root) return
    const s = useStore.getState()
    const tab = s.tabs.find((t) => findPane(t.root, sessionId))
    const pane = tab && findPane(tab.root, sessionId)
    const se = s.sessions[sessionId]
    if (!tab || !pane) return
    s.openFolder(root, {
      tabId: tab.id,
      paneId: pane.id,
      wsl: se ? wslContext(se.command, se.args) : undefined,
    })
    // (the folder it opened, or the one already open there: now focused in that tab)
    const after = useStore.getState()
    const id = after.tabs.find((t) => t.id === tab.id)?.activeEntryId
    if (id && after.objects[id]?.kind === "folder")
      after.setFolderView(id, { ...(after.folderViews[id] ?? EMPTY_VIEW), changesOnly: true })
  }

  const files = git?.isRepo ? git.files : []
  const total = git?.isRepo ? (git.total ?? files.length) : 0
  return (
    <aside className="chat-side" aria-label="Session">
      {git?.isRepo && (
        <section className="chat-side-sec">
          <div className="chat-side-head">
            <h2>Changes</h2>
            <span>{total === 0 ? "none" : total === 1 ? "1 file" : `${total} files`}</span>
          </div>
          {files.slice(0, LISTED).map((f) => (
            <div key={f.path} className="chat-side-file" title={f.path}>
              <span className="chat-side-name">
                {f.name}
                {f.isDir ? "/" : ""}
              </span>
              {f.status === "?" && !f.add ? (
                <span className="faint">new</span>
              ) : (
                <>
                  <span className="chat-add">+{f.add}</span>
                  <span className="chat-del">−{f.del}</span>
                </>
              )}
            </div>
          ))}
          {total > LISTED && <div className="chat-side-more">+{total - LISTED} more</div>}
          {total > 0 && (
            <button type="button" className="chat-side-btn" onClick={reviewChanges}>
              Review changes
            </button>
          )}
        </section>
      )}
      {prNumber && prState && prUrl && (
        <section className="chat-side-sec">
          <h2>Pull request</h2>
          <PrCard
            number={prNumber}
            state={prState}
            url={prUrl}
            branch={branch}
            sessionId={sessionId}
          />
        </section>
      )}
      <section className="chat-side-sec facts">
        <h2>Session</h2>
        {!!context && (
          <div>
            <span>Context used</span>
            {formatTokens(context)} tokens
          </div>
        )}
        {folder && (
          <div title={folder}>
            <span>Folder</span>
            <code>{inWorktree ? "worktree" : "project folder"}</code>
          </div>
        )}
        {branch && (
          <div title={branch}>
            <span>Branch</span>
            <code className="chat-side-name">{branch}</code>
          </div>
        )}
        <div>
          <span>Started from</span>hexmap
        </div>
      </section>
    </aside>
  )
}

/** The branch's PR: its number, the branch, its state; opens the pull requests dialog. */
function PrCard(p: {
  number: number
  state: PrState
  url: string
  branch?: string
  sessionId: string
}) {
  const ui = prStateUi(p.state)
  const Icon = p.state === "merged" ? GitMerge : GitPullRequest
  return (
    <button
      type="button"
      className="chat-side-pr"
      title={`${p.url}: show it in the pull requests dialog`}
      onClick={() => openLink(p.url, p.sessionId)}
    >
      <span className="chat-side-pr-title">
        <Icon size={14} color={`var(--${ui.color})`} />
        <span className="faint">#{p.number}</span>
        {p.branch && <span className="chat-side-name">{p.branch}</span>}
      </span>
      <span
        className="chat-side-chip"
        style={{ "--chip": `var(--${ui.color})` } as React.CSSProperties}
      >
        {ui.word}
      </span>
    </button>
  )
}
