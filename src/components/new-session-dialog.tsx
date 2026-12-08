// The New session dialog (docs/architecture/DESIGN.md, "New session"): start Claude Code, Codex,
// OpenCode or a plain terminal in a project, in its own git worktree or the project folder, with
// a first message. The agent is typed at the new terminal's first prompt (launchOnStart).
import { useEffect, useRef, useState } from "react"
import { focusedTerminal, useStore } from "../store"
import { ipc } from "../lib/ipc"
import { resolveDefaultShell } from "../lib/shells"
import { isPosixShell } from "../lib/resume"
import { wslContext } from "../lib/wsl"
import { AGENT_KINDS, defaultAgent, type InstalledAgent } from "../lib/agent-kinds"
import type { AgentKind } from "../lib/agent-graph"
import {
  absoluteFolder,
  branchFromText,
  knownProjects,
  launchLine,
  promptText,
  takesPrompt,
} from "../lib/new-session"
import { TerminalManager } from "../terminal/terminal-manager"
import {
  closeNewSession,
  hexmapWorktreesDir,
  mapWorktrees,
  rememberWorktree,
  useNewSession,
} from "../lib/new-session-store"
import { setSessionTitle, setSessionView, type SessionView } from "../lib/session-view-store"
import { agentIcon } from "./agent-icon"
import { startChat } from "./chat-actions"
import { refocusActiveTerminal } from "./refocus-terminal"
import { TerminalWindow, X } from "./icons"

// Dismissed (Escape, Cancel, the scrim): the keyboard goes back to the pane it came from.
const close = () => {
  closeNewSession()
  refocusActiveTerminal()
}

type Start = AgentKind | "terminal"
const ORDER = Object.keys(AGENT_KINDS) as AgentKind[]

export function NewSessionDialog() {
  const { open, project: asked } = useNewSession()
  // Where hexmap's worktrees are, then a terminal in one of them from an earlier run mapped back
  // to its project, first: the default project is picked once, and never one of them.
  const [worktreesDir, setWorktreesDir] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return setWorktreesDir(null)
    let live = true
    const roots = Object.values(useStore.getState().paneGit).flatMap((g) =>
      g.root ? [g.root] : [],
    )
    void mapWorktrees(roots)
      .then(hexmapWorktreesDir)
      .then((d) => live && setWorktreesDir(d))
    return () => {
      live = false
    }
  }, [open])
  return open && worktreesDir !== null ? (
    <Dialog asked={asked} worktreesDir={worktreesDir || undefined} />
  ) : null
}

function Dialog({ asked, worktreesDir }: { asked?: string; worktreesDir?: string }) {
  const paneGit = useStore((s) => s.paneGit)
  const shells = useStore((s) => s.shells)
  const shellPref = useStore((s) => s.settings.defaultShell)
  const focused = useStore((s) => focusedTerminal(s))
  const tabCount = useStore((s) => s.tabs.length) // (a branch name's fallback number)
  const sessions = useStore((s) => s.sessions)
  const worktrees = useNewSession((s) => s.worktrees)
  const home = useStore((s) => s.home)
  // (local terminals only: an ssh or WSL pane's paths mean nothing to this computer's git)
  // Taken once, as the dialog opens: a terminal moving meanwhile (an agent going into a worktree)
  // never changes the project, or drops "its own copy", under the user's choice.
  const [projects] = useState(() =>
    knownProjects(
      paneGit,
      focused,
      (id) => {
        const t = sessions[id]
        return !!t && !t.remote && !wslContext(t.command, t.args ?? [])
      },
      worktrees,
      worktreesDir,
    ),
  )
  const [project, setProject] = useState(asked ?? projects[0] ?? "")
  const formRef = useRef<HTMLFormElement>(null)
  // "Another folder…" picked (or nothing to pick): the typed folder stays a typed folder
  const [otherFolder, setOtherFolder] = useState(asked === "" || (!asked && projects.length === 0))
  const [installed, setInstalled] = useState<InstalledAgent[] | null>(null)
  const [start, setStartState] = useState<Start>(ORDER[0]!)
  const startPicked = useRef(false)
  const pickStart = (k: Start) => {
    startPicked.current = true
    setStartState(k)
  }
  // Closed (Escape, Cancel, the scrim) while starting: the start stops at its next step.
  const cancelled = useRef(false)
  const starting = useRef(false) // a start is under way (busy's state is a render late)
  useEffect(
    () => () => {
      cancelled.current = true
    },
    [],
  )
  const [where, setWhere] = useState<"worktree" | "folder">("worktree")
  const [view, setView] = useState<SessionView>("chat")
  const [message, setMessage] = useState("")
  const [branch, setBranch] = useState("")
  const [branchEdited, setBranchEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const first = useRef<HTMLSelectElement | HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    ipc
      .agentsInstalled()
      .then((a) => {
        if (!live) return
        setInstalled(a)
        // (the user's own pick, made while the list loaded, stays)
        if (!startPicked.current) setStartState(defaultAgent(a) ?? "terminal")
      })
      .catch(() => live && setInstalled([]))
    first.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close()
      if (e.key !== "Tab") return
      // Modal: Tab and Shift+Tab cycle inside it, never out to a terminal behind the scrim.
      const items = [
        ...(formRef.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), select, input:not(:disabled), textarea",
        ) ?? []),
      ].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)) // page order
      if (!items.length) return
      const at = items.indexOf(document.activeElement as HTMLElement)
      const last = items.length - 1
      const next = at < 0 ? 0 : e.shiftKey ? (at === 0 ? last : at - 1) : at === last ? 0 : at + 1
      if (at < 0 || (e.shiftKey && at === 0) || (!e.shiftKey && at === last)) {
        e.preventDefault()
        items[next]?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => {
      live = false
      window.removeEventListener("keydown", onKey)
    }
  }, [])

  const isRepo = !otherFolder && projects.includes(project)
  const worktree = isRepo && where === "worktree"
  const agent = installed?.find((a) => a.kind === start)
  // (Chat runs the agent headless: Claude only for now; the others open as Terminal)
  const canChat = start !== "terminal" && !!AGENT_KINDS[start].headless
  const asChat = canChat && view === "chat"
  const shownBranch = branchEdited ? branch : branchFromText(message, tabCount + 1)

  const go = async () => {
    const shell = resolveDefaultShell(shells, shellPref)
    // (not before the agents are known: an agent picked but not yet found would open a bare shell)
    if (!project.trim() || busy || starting.current || installed === null) return
    if (!shell && !asChat) {
      setError("No shell found on this computer yet: try again in a moment.")
      return
    }
    if (start !== "terminal" && !agent) {
      setError(`${AGENT_KINDS[start].label} isn't installed on this computer.`)
      return
    }
    starting.current = true // (synchronous: a second ⌘↵ before the next render finds it)
    setBusy(true)
    setError("")
    // (a typed folder: absolute, `~` and relative ones against home, and a folder, not a file —
    // the spawn would otherwise fall back to home without a word)
    let cwd = isRepo ? project.trim() : absoluteFolder(project.trim(), home)
    // (a listed project too: the list is taken as the dialog opens, and a spawn in a folder
    // that's gone falls back to home without a word)
    const isDir = await ipc.pathIsDir(cwd).catch(() => false)
    if (cancelled.current) return
    if (!isDir) {
      setBusy(false)
      starting.current = false
      setError(`There's no folder at ${cwd}.`)
      return
    }
    if (worktree) {
      const r = await ipc.worktreeAdd(cwd, shownBranch, !branchEdited)
      if (cancelled.current) return // (a worktree made meanwhile stays: git lists it, nothing runs)
      if (!r.ok) {
        setBusy(false)
        starting.current = false
        setError(r.error)
        return
      }
      cwd = r.path
      rememberWorktree(r.path, project.trim())
    }
    if (asChat && agent) {
      // A headless chat session: its own tab, the first message sent as it starts.
      const title = promptText(message).slice(0, 80)
      startChat(
        {
          kind: "chat",
          agent: agent.kind,
          cwd,
          ...(isRepo ? { project: project.trim() } : {}),
          ...(title ? { title } : {}),
        },
        message.trim(),
      )
      close()
      return
    }
    if (!shell) return
    useStore.getState().newTab(shell, cwd)
    const { tabs, activeTabId } = useStore.getState()
    const id = tabs.find((t) => t.id === activeTabId)?.activeSessionId
    if (id && agent) {
      setSessionView(id, "terminal") // (Terminal picked, or Chat not offered for this agent yet)
      setSessionTitle(id, promptText(message).slice(0, 80), agent.kind)
      TerminalManager.launchOnStart(id, launchLine(agent, message, isPosixShell(shell.command)))
    }
    close()
  }

  const name = (p: string) => p.split(/[\\/]/).pop() || p
  return (
    <>
      <div className="ns-scrim" onMouseDown={close} />
      <form
        ref={formRef}
        className="ns-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ns-title"
        onSubmit={(e) => {
          e.preventDefault()
          void go()
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            void go()
          }
        }}
      >
        <header className="ns-head">
          <h1 id="ns-title">New session</h1>
          <button type="button" className="iconbtn" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
        </header>

        <div className="ns-body">
          <label className="ns-field">
            Project
            {projects.length ? (
              <select
                ref={first as React.RefObject<HTMLSelectElement>}
                value={isRepo ? project : ""}
                onChange={(e) => {
                  setOtherFolder(e.target.value === "")
                  setProject(e.target.value)
                }}
              >
                {projects.map((p) => (
                  <option key={p} value={p}>
                    {name(p)} — {p}
                  </option>
                ))}
                <option value="">Another folder…</option>
              </select>
            ) : null}
            {!isRepo && (
              <input
                ref={projects.length ? undefined : (first as React.RefObject<HTMLInputElement>)}
                className="ns-mono"
                placeholder="/path/to/a/folder"
                value={project}
                onChange={(e) => setProject(e.target.value)}
              />
            )}
          </label>

          <fieldset className="ns-field">
            <legend>Start</legend>
            <div className="ns-starts">
              {ORDER.map((k) => {
                const Icon = agentIcon(k)
                const have = installed?.some((a) => a.kind === k)
                return (
                  <label
                    key={k}
                    className={`ns-start${start === k ? " on" : ""}${have ? "" : " off"}`}
                  >
                    <input
                      type="radio"
                      name="ns-start"
                      checked={start === k}
                      disabled={!have}
                      onChange={() => pickStart(k)}
                    />
                    <span className="ns-avatar">
                      <Icon size={22} />
                    </span>
                    <span className="ns-start-name">{AGENT_KINDS[k].label}</span>
                    {installed && !have && <span className="ns-start-note">not installed</span>}
                  </label>
                )
              })}
              <label className={`ns-start${start === "terminal" ? " on" : ""}`}>
                <input
                  type="radio"
                  name="ns-start"
                  checked={start === "terminal"}
                  onChange={() => pickStart("terminal")}
                />
                <span className="ns-avatar dark">
                  <TerminalWindow size={18} />
                </span>
                <span className="ns-start-name">Terminal</span>
              </label>
            </div>
          </fieldset>

          {start !== "terminal" && (
            <fieldset className="ns-field">
              <legend>Open as</legend>
              <div className="ns-row">
                <div className="view-switch big" role="radiogroup" aria-label="Open as">
                  {(["chat", "terminal"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={(v === "chat") === asChat}
                      className={(v === "chat") === asChat ? "on" : ""}
                      disabled={v === "chat" && !canChat}
                      onClick={() => setView(v)}
                    >
                      {v === "chat" ? "Chat" : "Terminal"}
                    </button>
                  ))}
                </div>
                <span className="ns-sub">
                  {!canChat
                    ? `Chat for ${AGENT_KINDS[start].label} is coming next: it opens in its terminal.`
                    : asChat
                      ? `${AGENT_KINDS[start].label} runs here with no terminal: you answer its asks with clicks.`
                      : `${AGENT_KINDS[start].label}'s own terminal UI, with a chat view over it.`}
                </span>
              </div>
            </fieldset>
          )}

          {isRepo && (
            <fieldset className="ns-field">
              <legend>Where it works</legend>
              <label className={`ns-where${where === "worktree" ? " on" : ""}`}>
                <input
                  type="radio"
                  name="ns-where"
                  checked={where === "worktree"}
                  onChange={() => setWhere("worktree")}
                />
                <span>
                  <b>
                    Its own copy of the project <span className="ns-badge">Recommended</span>
                  </b>
                  <span className="ns-sub">
                    A git worktree from origin&apos;s default branch (else your current branch), so
                    it never touches your other sessions&apos; files.
                  </span>
                </span>
              </label>
              <label className={`ns-where${where === "folder" ? " on" : ""}`}>
                <input
                  type="radio"
                  name="ns-where"
                  checked={where === "folder"}
                  onChange={() => setWhere("folder")}
                />
                <span>
                  <b>The project folder</b>
                  <span className="ns-sub">On the branch that&apos;s checked out now.</span>
                </span>
              </label>
              {worktree && (
                <label className="ns-field">
                  Branch name
                  <input
                    className="ns-mono"
                    value={shownBranch}
                    onChange={(e) => {
                      setBranchEdited(true)
                      setBranch(e.target.value)
                    }}
                  />
                </label>
              )}
            </fieldset>
          )}

          {start !== "terminal" && (
            <label className="ns-field">
              First message
              <textarea
                rows={3}
                value={message}
                placeholder={`What should ${AGENT_KINDS[start].label} do?`}
                onChange={(e) => setMessage(e.target.value)}
              />
              {agent &&
                !asChat &&
                (!takesPrompt(agent) ||
                  !isPosixShell(resolveDefaultShell(shells, shellPref)?.command ?? "")) &&
                message.trim() && (
                  <span className="ns-sub">
                    {AGENT_KINDS[start].label} starts first: paste your message once it&apos;s up.
                  </span>
                )}
            </label>
          )}
          {error && (
            <p className="ns-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer className="ns-foot">
          <span className="ns-sub">
            {worktree
              ? `Creates ${shownBranch} in a copy kept in hexmap's worktrees folder`
              : name(project)}
          </span>
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn primary"
            disabled={
              busy ||
              !project.trim() ||
              installed === null ||
              (!asChat && !resolveDefaultShell(shells, shellPref))
            }
          >
            {busy ? "Starting…" : "Start session"} <span className="ns-kbd">⌘↵</span>
          </button>
        </footer>
      </form>
    </>
  )
}
