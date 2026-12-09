import { openNewSession } from "../lib/new-session-store"
import { useProjects } from "./use-projects"
import { useShallow } from "zustand/react/shallow"
import { paneLeads, type AgentKind } from "../lib/agent-graph"
import { agentSessionTitle } from "../lib/projects"
import { titleFor, useSessionView } from "../lib/session-view-store"
import { useEffect, useMemo, useState } from "react"
import { useTabDrag } from "./use-tab-drag"
import { useTabRename } from "./use-tab-rename"
import {
  Plus,
  CaretDown,
  Bell,
  Minus,
  Square,
  X,
  Copy,
  CornersIn,
  SidebarSimple,
  Globe,
  Plugs,
  Desktop,
  Terminal,
} from "./icons"
import { activeTheme, useStore } from "../store"
import { ipc } from "../lib/ipc"
import { agentIcon } from "./agent-icon"
import type { ChatEntry } from "../lib/folder-entries"
import { AGENT_KINDS, agentColor, launchCommand, type InstalledAgent } from "../lib/agent-kinds"
import { wslContext } from "../lib/wsl"
import { allSessionIds } from "../lib/pane-tree"
import { aggregateBadge } from "../lib/session-status"
import { countWaitingRemote, tabRemoteBadge } from "../lib/remote-connect"
import { hostColor, hostColorCss } from "../lib/ssh-hosts-ui"
import { tabTitleParts } from "../lib/session-label"
import { resolveDefaultShell } from "../lib/shells"
import { envTitle } from "../lib/ssh-hosts-ui"
import { hostSections, visibleHosts } from "../lib/ssh-host-list"
import { TerminalManager } from "../terminal/terminal-manager"
import { isMac } from "../lib/platform"
import type { ShellOption } from "../types"

/** How many hosts the new-tab menu lists before "All hosts…". */
const QUICK_HOSTS = 6

/** The mux top bar: brand · session tabs · search pill · window controls. */
/** gh isn't installed: on the host's PATH (checked on start and when the window comes back),
 *  for the focused pane's environment (its sidebar lookup), or as the dialog last found. */
function useGhMissing(): boolean {
  const sid = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId)?.activeSessionId)
  const paneMissing = useStore((s) => (sid ? s.paneGit[sid]?.gh === "missing" : false))
  // A WSL pane's gh is the distro's: the host's PATH says nothing about it.
  const inWsl = useStore((s) => {
    const session = sid ? s.sessions[sid] : undefined
    return !!session && !session.remote && !!wslContext(session.command, session.args)
  })
  const hostMissing = useStore((s) => s.ghMissing)
  useEffect(() => {
    const check = () =>
      void ipc
        .ghInstalled()
        .then((ok) => useStore.getState().setGhMissing(!ok))
        .catch(() => {})
    check()
    window.addEventListener("focus", check) // installed it meanwhile
    return () => window.removeEventListener("focus", check)
  }, [])
  return paneMissing || (!inWsl && hostMissing)
}

export function TopBar() {
  const tabDrag = useTabDrag("x") // reorder sessions by dragging a tab
  useGhMissing() // (keeps the store's gh check: the PR dialog reads it)
  const tabs = useStore((s) => s.tabs)
  // The terminal tab on screen (none while a view covers the panes): its highlight, and the
  // "driving" rule below (a hidden pane isn't being driven).
  const activeTabId = useStore((s) => (s.activeView ? null : s.activeTabId))
  const activeView = useStore((s) => s.activeView)
  const shells = useStore((s) => s.shells)
  const sshHosts = useStore((s) => s.sshHosts)
  const sshPinned = useStore((s) => s.settings.ssh.pinned)
  const sshRecent = useStore((s) => s.sshRecent)
  // The new-tab menu's short list: the picker's order (pinned, recent, config), first few.
  const quickHosts = useMemo(
    () =>
      hostSections(sshHosts, { pinned: sshPinned, recent: sshRecent })
        .flatMap((s) => s.hosts)
        .slice(0, QUICK_HOSTS),
    [sshHosts, sshPinned, sshRecent],
  )
  const sessions = useStore((s) => s.sessions)
  const remotePhase = useStore((s) => s.remotePhase)
  const remoteDetail = useStore((s) => s.remoteDetail)
  const windowFocused = useStore((s) => s.windowFocused)
  const hostColors = useStore((s) => s.settings.ssh.colors)
  // ssh panes waiting at a Connect prompt (a relaunch under on-focus): one click connects all.
  const waitingSsh = useStore((s) =>
    countWaitingRemote(s.sessions, s.remotePhase, s.settings.ssh.restore),
  )
  const home = useStore((s) => s.home)
  const defaultShellPref = useStore((s) => s.settings.defaultShell)
  const sidebarCollapsed = useStore((s) => s.sidebarCollapsed)
  const scheme = useStore((s) => activeTheme(s).scheme)
  const [maximized, setMaximized] = useState(false)
  const [fullScreen, setFullScreen] = useState(false)
  const [shellMenu, setShellMenu] = useState(false)
  // The menu's "Agents" group: the agents installed here, asked again per open (main caches).
  const [installed, setInstalled] = useState<InstalledAgent[]>([])
  useEffect(() => {
    if (!shellMenu) return
    let live = true
    ipc
      .agentsInstalled()
      .then((kinds) => live && setInstalled(kinds))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [shellMenu])

  // The strip holds the tabs of the project on screen (the sidebar lists every project).
  const { projects, keyOf, rootOf } = useProjects()
  const current =
    tabs.find((t) => t.id === activeTabId) ??
    tabs.find((t) => t.id === useStore.getState().activeTabId)
  const focusedId = current?.activeSessionId
  // (a tab of folders only has no terminal: its project is the one listing it)
  const project = current
    ? focusedId
      ? projects.find((p) => p.key === keyOf(focusedId))
      : projects.find((p) => p.tabIds.includes(current.id))
    : undefined
  // (a remote tab: the other remote tabs, as each machine's terminals have no project here)
  const stripTabs = !current
    ? []
    : project
      ? tabs.filter((t) => project.tabIds.includes(t.id))
      : tabs.filter((t) => !projects.some((p) => p.tabIds.includes(t.id)))
  const projectRoot = focusedId ? rootOf(focusedId) : (project?.root ?? null)

  // Each strip tab's agent and name (flat: a hook event re-renders only when these change)
  const agentsFlat = useStore(
    useShallow((s) => {
      const leads = paneLeads(s.agents)
      return s.tabs.flatMap((t) => {
        const n = leads[t.activeSessionId]
        return n && n.status !== "done" ? [t.activeSessionId, n.agent] : []
      })
    }),
  )
  // (a tab showing a headless chat: the chat's agent, from its entry)
  const chatAgentsFlat = useStore(
    useShallow((s) =>
      s.tabs.flatMap((t) => {
        const o = s.objects[t.activeEntryId] as ChatEntry | undefined
        return o?.kind === "chat" ? [t.id, o.agent] : []
      }),
    ),
  )
  const chatAgents: Record<string, AgentKind> = {}
  for (let i = 0; i < chatAgentsFlat.length; i += 2)
    chatAgents[chatAgentsFlat[i]!] = chatAgentsFlat[i + 1] as AgentKind
  const tabAgents: Record<string, string> = {}
  for (let i = 0; i < agentsFlat.length; i += 2) tabAgents[agentsFlat[i]!] = agentsFlat[i + 1]!
  const agentMeta = useStore((s) => s.agentMeta)
  const titles = useSessionView((v) => v.titles)
  const paneGit = useStore((s) => s.paneGit)
  const paneBranch = (id: string) => paneGit[id]?.branch

  const rename = useTabRename()
  const editingId = rename.editingId

  // Window state: the first read, then pushes — a push beats a read still in flight.
  useEffect(() => {
    let maxPushes = 0 // a read started before the latest push is stale
    let fullPushed = false
    const readMax = () => {
      const at = maxPushes
      void ipc.isMaximized().then((m) => at === maxPushes && setMaximized(m))
    }
    readMax()
    void ipc.isFullScreen().then((f) => !fullPushed && setFullScreen(f))
    const offMax = ipc.onMaximizeChange((m) => {
      maxPushes++
      setMaximized(m)
    })
    const offFull = ipc.onFullScreenChange((f) => {
      fullPushed = true
      setFullScreen(f)
      readMax() // a full-screen round trip may not report (un)maximize: ask again
    })
    return () => {
      offMax()
      offFull()
    }
  }, [])

  const defaultShell = resolveDefaultShell(shells, defaultShellPref)

  const openTab = (shell = defaultShell) => {
    if (shell) useStore.getState().newTab(shell)
    setShellMenu(false)
  }

  // A new tab (default shell) that starts the agent at its first prompt.
  const openAgent = (shell: ShellOption, agent: InstalledAgent) => {
    setShellMenu(false)
    useStore.getState().newTab(shell)
    const { tabs, activeTabId } = useStore.getState()
    const id = tabs.find((t) => t.id === activeTabId)?.activeSessionId
    if (id) TerminalManager.launchOnStart(id, launchCommand(agent))
  }

  // Sessions awaiting the user, in tab order — drives the bell count + jump.
  const waiting: { tabId: string; sessionId: string }[] = []
  for (const tab of tabs) {
    for (const id of allSessionIds(tab.root)) {
      // Needs you: attention, or an ssh pane at a password / host-key prompt — unless it's the
      // pane you're looking at (the attention rule: never nag the pane you're driving).
      const driving = windowFocused && tab.id === activeTabId && tab.activeEntryId === id
      if (sessions[id]?.status === "attention" || (remotePhase[id] === "prompt" && !driving)) {
        waiting.push({ tabId: tab.id, sessionId: id })
      }
    }
  }

  const jumpToWaiting = () => {
    if (waiting.length === 0) return
    const cur = tabs.find((t) => t.id === activeTabId)?.activeEntryId
    const idx = waiting.findIndex((w) => w.tabId === activeTabId && w.sessionId === cur)
    const target = waiting[(idx + 1) % waiting.length]! // idx === -1 → first
    const store = useStore.getState()
    store.setActiveTab(target.tabId)
    store.setActivePane(target.tabId, target.sessionId)
    requestAnimationFrame(() => TerminalManager.focus(target.sessionId))
  }

  return (
    // macOS: room for its own window buttons — none in full screen, where they hide
    // (on the Map the strip hides: its header is the drag area; kept while the sidebar is
    // folded, as its button is the way back)
    // (macOS: on the Map the header is the drag area, so the strip goes; elsewhere it holds the
    // window buttons. Folded sidebar: room for macOS's own buttons, which sit over the strip.)
    <div
      className={`topbar${isMac && activeView && !sidebarCollapsed ? " on-view" : ""}${
        isMac && !fullScreen && sidebarCollapsed ? " mac-buttons" : ""
      }`}
    >
      {sidebarCollapsed && (
        <button
          className="iconbtn"
          title="Show sidebar"
          onClick={() => useStore.getState().setSidebarCollapsed(false)}
        >
          <SidebarSimple size={15} />
        </button>
      )}
      <div className="tabs">
        <div className="tab-list" {...tabDrag.listProps}>
          {tabDrag.target && (
            <span className="tab-drop-line x" style={{ left: tabDrag.target.offset - 1 }} />
          )}
          {stripTabs.map((tab) => {
            const ids = allSessionIds(tab.root)
            const badge = aggregateBadge(
              ids.flatMap((id) => {
                const s = sessions[id]
                return s ? [{ status: s.status, unread: s.unread }] : []
              }),
            )
            // An ssh pane at a prompt reads as needing input; a dropped one, red (after attention).
            const remote = tabRemoteBadge(
              ids.map((id) => ({ phase: remotePhase[id], detail: remoteDetail[id] })),
            )
            const pulse = badge === "working" && !remote
            const dotClass =
              badge === "attention" || remote === "prompt"
                ? "amber"
                : remote === "down"
                  ? "red"
                  : badge === "working"
                    ? "accent"
                    : "faint"
            return (
              <div
                key={tab.id}
                {...tabDrag.itemProps(tab.id, editingId !== tab.id)}
                className={`tab${tab.id === activeTabId ? " active" : ""}${
                  tabDrag.dragging === tab.id ? " dragging" : ""
                }${tabDrag.joinId === tab.id ? " drop-join" : ""}`}
                // The focused pane's host colour, as an underline (a prod tab reads as prod).
                style={(() => {
                  const r = sessions[tab.activeSessionId]?.remote
                  const c = r ? hostColor(r.target, hostColors) : undefined
                  return c ? { boxShadow: `inset 0 -2px 0 ${hostColorCss(c)}` } : undefined
                })()}
                onMouseDown={() => useStore.getState().setActiveTab(tab.id)}
                // The name only: the live "+N" must not be pinned into a manual title.
                onDoubleClick={() => rename.start(tab.id, tabTitleParts(tab, sessions, home).base)}
              >
                {editingId === tab.id ? (
                  <input className="tab-rename" aria-label="Session name" {...rename.inputProps} />
                ) : (
                  (() => {
                    const { base, more } = tabTitleParts(tab, sessions, home)
                    // (an agent's tab: its icon and the session's name, as in the sidebar)
                    const kind =
                      chatAgents[tab.id] ??
                      (tabAgents[tab.activeSessionId] as AgentKind | undefined)
                    const Icon = kind ? agentIcon(kind) : null
                    // (a chat's tab is titled by the chat already: its base)
                    const label =
                      kind && !chatAgents[tab.id]
                        ? agentSessionTitle({
                            name: agentMeta[tab.activeSessionId]?.name,
                            firstMessage: titleFor(
                              titles,
                              tab.activeSessionId,
                              kind,
                              paneLeads(useStore.getState().agents)[tab.activeSessionId]?.sessionId,
                            ),
                            branch: paneBranch(tab.activeSessionId),
                            label: AGENT_KINDS[kind].label,
                          })
                        : base
                    return (
                      <>
                        {Icon ? (
                          <span className={`side-agent ${kind}`}>
                            <Icon size={12} />
                          </span>
                        ) : (
                          <span className="side-term">
                            <Terminal size={15} />
                          </span>
                        )}
                        {sessions[tab.activeSessionId]?.peer && (
                          <Desktop
                            size={12}
                            className="tab-peer"
                            aria-label={`On ${sessions[tab.activeSessionId]!.peer!.machine}`}
                          />
                        )}
                        <span className={`tab-title${Icon ? "" : " mono"}`}>{label}</span>
                        {more && (
                          <span className="tab-more" title="Panes here run on other places too">
                            {more}
                          </span>
                        )}
                      </>
                    )
                  })()
                )}
                {(badge || remote) && (
                  <span
                    className={`dot ${dotClass}${pulse ? " pulse" : ""}`}
                    title={remote === "down" ? "An ssh session here is disconnected" : undefined}
                  />
                )}
                {ids.length > 1 && <span className="tab-count">{ids.length}</span>}
                <button
                  className="tab-close"
                  title="Close tab"
                  onMouseDown={(e) => {
                    e.stopPropagation()
                    e.preventDefault() // keep focus off this button: the dialog focuses its own
                    useStore.getState().requestCloseTab(tab.id) // asks first when it'd kill work
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            )
          })}
        </div>
        <div className="newtab">
          <button
            className="iconbtn"
            title="New chat or terminal here"
            onClick={() => openNewSession(projectRoot ?? undefined)}
          >
            <Plus size={14} />
          </button>
          <button
            className="iconbtn newtab-caret"
            title="New tab in…"
            disabled={shells.length === 0 && quickHosts.length === 0}
            onClick={() => setShellMenu((v) => !v)}
          >
            <CaretDown size={11} />
          </button>
          {shellMenu && (
            <>
              <div className="menu-backdrop" onMouseDown={() => setShellMenu(false)} />
              <div className="shell-menu">
                <button
                  className="shell-menu-item"
                  onMouseDown={() => {
                    setShellMenu(false)
                    openNewSession()
                  }}
                >
                  <span>New session…</span>
                </button>
                <div className="shell-menu-group">Shells</div>
                {shells.map((sh) => (
                  <button key={sh.id} className="shell-menu-item" onMouseDown={() => openTab(sh)}>
                    <span>{sh.label}</span>
                    {sh.id === defaultShell?.id && <span className="shell-menu-def">default</span>}
                  </button>
                ))}
                {defaultShell && installed.length > 0 && (
                  <div className="shell-menu-group">Agents</div>
                )}
                {defaultShell &&
                  installed.map((agent) => {
                    const kind = agent.kind
                    const Icon = agentIcon(kind)
                    return (
                      <button
                        key={kind}
                        className="shell-menu-item"
                        title={`New tab running ${launchCommand(agent)}`}
                        onMouseDown={() => openAgent(defaultShell, agent)}
                      >
                        <span className="shell-menu-host">
                          <Icon size={12} color={agentColor(kind, scheme)} />
                          <span>{AGENT_KINDS[kind].label}</span>
                        </span>
                      </button>
                    )
                  })}
                {quickHosts.length > 0 && <div className="shell-menu-group">SSH</div>}
                {quickHosts.map((h) => (
                  <button
                    key={h.hostId}
                    className="shell-menu-item"
                    title={h.detail}
                    onMouseDown={() => {
                      setShellMenu(false)
                      useStore.getState().openHost(h, "tab")
                    }}
                  >
                    <span className="shell-menu-host">
                      <Globe size={12} />
                      <span className="shell-menu-host-name">{h.label}</span>
                    </span>
                    {h.env !== "native" && (
                      <span className="shell-menu-def">{envTitle(h.env)}</span>
                    )}
                  </button>
                ))}
                {visibleHosts(sshHosts).length > quickHosts.length && (
                  <button
                    className="shell-menu-item shell-menu-more"
                    onMouseDown={(e) => {
                      e.preventDefault() // the picker's input keeps the focus it takes
                      setShellMenu(false)
                      useStore.getState().setHostPickerOpen(true)
                    }}
                  >
                    All hosts ({visibleHosts(sshHosts).length})…
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="topbar-right">
        {waitingSsh >= 2 && (
          <button
            className="connect-all"
            title="Connect every ssh pane that's waiting"
            onClick={() => TerminalManager.connectAll()}
          >
            <Plugs size={13} />
            Connect all ({waitingSsh})
          </button>
        )}
        <button
          className={`iconbtn bell${waiting.length ? " has" : ""}`}
          data-tip={waiting.length ? `${waiting.length} waiting — jump` : "No sessions waiting"}
          aria-label={waiting.length ? `${waiting.length} waiting — jump` : "No sessions waiting"}
          disabled={waiting.length === 0}
          onClick={jumpToWaiting}
        >
          <Bell size={15} weight={waiting.length ? "fill" : "regular"} />
          {waiting.length > 0 && <span className="bell-count">{waiting.length}</span>}
        </button>
        {/* macOS draws its own (red / yellow / green) */}
        {!isMac && (
          <>
            <div className="vdivider" />
            <div className="wincontrols">
              <button className="winbtn" title="Minimize" onClick={() => ipc.minimizeWindow()}>
                <Minus size={11} />
              </button>
              {fullScreen ? (
                <button
                  className="winbtn"
                  title="Exit full screen"
                  onClick={() => ipc.toggleFullScreen()}
                >
                  <CornersIn size={12} />
                </button>
              ) : (
                <button
                  className="winbtn"
                  title={maximized ? "Restore" : "Maximize"}
                  onClick={() => ipc.maximizeWindow()}
                >
                  {maximized ? <Copy size={11} /> : <Square size={11} />}
                </button>
              )}
              <button className="winbtn close" title="Close" onClick={() => ipc.closeWindow()}>
                <X size={12} />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
