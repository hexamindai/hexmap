// The sidebar from the design canvas (docs/plan/done/PR2_PROJECTS_SHELL.md): the brand and New
// session, search, the Map, then each project with its chats and terminals, ssh and other
// hexmaps under Remote, and a footer with the agents, theme and settings.
import { useEffect, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { activeTheme, focusedTerminal, useStore } from "../store"
import { ipc } from "../lib/ipc"
import { useApprovals } from "../lib/approvals-store"
import { isMac } from "../lib/platform"
import { allEntryIds } from "../lib/pane-tree"
import { isChatEntry, isTerminalEntry } from "../lib/entries"
import { baseName } from "../lib/file-tree"
import { paneLeads } from "../lib/agent-graph"
import { AGENT_KINDS, type InstalledAgent } from "../lib/agent-kinds"
import { agentSessionTitle, rowStatus, type Project, type RowStatus } from "../lib/projects"
import { useProjects } from "./use-projects"
import { displaySessionTitle } from "../lib/session-label"
import { openNewSession } from "../lib/new-session-store"
import { titleFor, useSessionView } from "../lib/session-view-store"
import { RemoteSection } from "./remote-section"
import { RemoteClients, UpdateBadge } from "./footer-notices"
import { agentIcon } from "./agent-icon"
import { AgentsIcon } from "./agent-marks"
import { focusEntry, openSession } from "./refocus-terminal"
import type { Tab } from "../types"
import {
  CaretDown,
  CaretRight,
  Folder,
  ProjectAddIcon,
  ProjectIcon,
  GearSix,
  GithubLogo,
  MagnifyingGlass,
  ListChecks,
  Pulse,
  ShieldCheck,
  MapIcon,
  Moon,
  Plus,
  SidebarSimple,
  Sun,
  Terminal,
} from "./icons"
import brandIcon from "../assets/icon.png"

const ORDER = Object.keys(AGENT_KINDS) as (keyof typeof AGENT_KINDS)[]

const PAGES = [
  { view: "fleet", label: "Map", Icon: MapIcon },
  { view: "approvals", label: "Approvals", Icon: ShieldCheck },
  { view: "policies", label: "Policies", Icon: ListChecks },
  { view: "activity", label: "Activity", Icon: Pulse },
] as const

/** The sidebar folded: a rail of the pages (the design's), the logo and a button unfold it. */
export function SideRail() {
  const activeView = useStore((s) => s.activeView)
  const [fullScreen, setFullScreen] = useState(false)
  useEffect(() => {
    let pushed = false // (a change pushed before the first read answers wins over it)
    void ipc.isFullScreen().then((f) => !pushed && setFullScreen(f))
    return ipc.onFullScreenChange((f) => {
      pushed = true
      setFullScreen(f)
    })
  }, [])
  const approvals = useApprovals().length
  const unfold = () => useStore.getState().setSidebarCollapsed(false)
  return (
    <aside className="side-rail" aria-label="Pages" data-surface="wallpaper">
      {/* (macOS draws its window buttons over the rail's top: a drag area under them) */}
      {isMac && !fullScreen && <div className="side-rail-drag" />}
      <button
        className="side-rail-logo"
        aria-label="Show sidebar"
        title="Show sidebar"
        onClick={unfold}
      >
        <img src={brandIcon} alt="" width={22} height={22} />
      </button>
      {PAGES.map(({ view, label, Icon }) => (
        <button
          key={view}
          className={`side-rail-btn${activeView === view ? " on" : ""}`}
          aria-label={view === "approvals" && approvals ? `${label}, ${approvals} waiting` : label}
          aria-current={activeView === view ? "page" : undefined}
          title={label}
          onClick={() => useStore.getState().openView(view)}
        >
          <Icon size={18} weight={activeView === view ? "fill" : "regular"} />
          {view === "approvals" && approvals > 0 && (
            <span className="side-rail-badge">{approvals > 9 ? "9+" : approvals}</span>
          )}
        </button>
      ))}
      <span className="side-rail-spacer" />
      <button
        className="side-rail-btn"
        aria-label="Show sidebar"
        title="Show sidebar"
        onClick={unfold}
      >
        <SidebarSimple size={17} />
      </button>
    </aside>
  )
}

export function Sidebar() {
  const sessions = useStore((s) => s.sessions)
  const home = useStore((s) => s.home)
  const activeView = useStore((s) => s.activeView)
  const rightView = useStore((s) => s.rightView)
  const approvals = useApprovals().length
  const profile = useStore((s) => s.profile)
  const scheme = useStore((s) => activeTheme(s).scheme)
  // (the focused terminal, or headless chat: the row that reads "on")
  const focused = useStore((s) => {
    if (s.activeView) return undefined
    const id = s.tabs.find((t) => t.id === s.activeTabId)?.activeEntryId
    return id && isChatEntry(id) ? id : focusedTerminal(s)
  })
  const agentMeta = useStore((s) => s.agentMeta)
  const branches = useStore(
    useShallow((s) => Object.entries(s.paneGit).flatMap(([id, g]) => [id, g.branch ?? ""])),
  )
  const titles = useSessionView((s) => s.titles)
  const { projects, keyOf } = useProjects()
  const activeKey = focused ? keyOf(focused) : null
  // A project opens when you're in it, until you fold or open it yourself.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const isOpen = (p: Project) => toggled[p.key] ?? p.key === activeKey

  const [fullScreen, setFullScreen] = useState(false)
  useEffect(() => {
    void ipc.isFullScreen().then(setFullScreen)
    return ipc.onFullScreenChange(setFullScreen)
  }, [])
  const [installed, setInstalled] = useState<InstalledAgent[] | null>(null)
  useEffect(() => {
    void ipc.agentsInstalled().then(setInstalled, () => setInstalled([]))
  }, [])

  const title = (id: string, agent?: keyof typeof AGENT_KINDS) => {
    if (!agent) return displaySessionTitle(sessions[id], home)
    const i = branches.indexOf(id)
    return agentSessionTitle({
      name: agentMeta[id]?.name,
      firstMessage: titleFor(
        titles,
        id,
        agent,
        paneLeads(useStore.getState().agents)[id]?.sessionId,
      ),
      branch: i >= 0 && i % 2 === 0 ? branches[i + 1] : undefined,
      label: AGENT_KINDS[agent].label,
    })
  }

  const row = (id: string, agent?: keyof typeof AGENT_KINDS, status?: RowStatus) => {
    const Icon = agent ? agentIcon(agent) : null
    return (
      <button
        key={id}
        className={`side-row side-session${id === focused ? " on" : ""}`}
        onClick={() => openSession(id)}
        title={title(id, agent)}
      >
        {Icon ? (
          <span className={`side-agent ${agent}`}>
            <Icon size={12} />
          </span>
        ) : (
          <span className="side-term">
            <Terminal size={14} />
          </span>
        )}
        <span className={`side-name${agent ? "" : " mono"}`}>{title(id, agent)}</span>
        {status && <span className={`side-dot ${status}`} aria-label={STATUS_WORD[status]} />}
      </button>
    )
  }

  // Remote: a tab's terminals (and folders) as rows, under their machine (RemoteSection).
  // A folder (or file) entry: its tab and pane on screen.
  const folderRow = (id: string, tabId: string, path: string, depth = 0) => (
    <button
      key={id}
      className="side-row side-session"
      style={depth ? { marginLeft: depth } : undefined}
      title={path}
      onClick={() => {
        const st = useStore.getState()
        st.setActiveTab(tabId)
        st.setActivePane(tabId, id)
        if (st.activeView) st.showTerminals()
        requestAnimationFrame(() => focusEntry(id))
      }}
    >
      <span className="side-term">
        <Folder size={14} />
      </span>
      <span className="side-name">{baseName(path) || "folder"}</span>
    </button>
  )

  const renderTab = (tab: Tab, depth?: number, skip?: (entryId: string) => boolean) => {
    const { agents, objects } = useStore.getState()
    const leads = paneLeads(agents)
    return (
      <div
        key={tab.id}
        className="side-remote-tab"
        style={depth ? { paddingLeft: depth } : undefined}
      >
        {allEntryIds(tab.root).map((id) => {
          if (skip?.(id)) return null
          if (objects[id]?.kind === "chat") return null // (local only: never under Remote)
          if (!isTerminalEntry(id)) return folderRow(id, tab.id, objects[id]?.path ?? "")
          const lead = leads[id]
          const live = lead && lead.status !== "done"
          return row(id, live ? lead.agent : undefined, live ? rowStatus(lead) : undefined)
        })}
      </div>
    )
  }

  const available = installed?.length ?? 0
  return (
    <aside className="sidebar" data-surface="wallpaper">
      {/* the window buttons' row (macOS draws its own in its left end): brand, fold; drag area */}
      <div className={`side-top${isMac && !fullScreen ? " mac-buttons" : ""}`}>
        <img className="side-logo" src={brandIcon} alt="" width={24} height={24} />
        <span className="side-title">hexmap</span>
        {profile && (
          <span
            className="brand-profile"
            title={`Profile "${profile}": its own settings and layout`}
          >
            {profile}
          </span>
        )}
        <span className="side-top-spacer" />
        <button
          className="side-icon"
          aria-label="Hide sidebar"
          data-tip="Hide sidebar"
          onClick={() => useStore.getState().setSidebarCollapsed(true)}
        >
          <SidebarSimple size={15} />
        </button>
      </div>
      <button className="side-new" onClick={() => openNewSession()}>
        <Plus size={15} />
        <span>New session</span>
      </button>
      <button className="side-search" onClick={() => useStore.getState().setPaletteOpen(true)}>
        <MagnifyingGlass size={14} />
        <span>Search chats and projects</span>
        <span className="kbd">⌘K</span>
      </button>
      <nav className="side-nav">
        <button
          className={`side-row side-link${activeView === "fleet" ? " on" : ""}`}
          onClick={() => useStore.getState().openView("fleet")}
        >
          <MapIcon size={16} weight={activeView === "fleet" ? "fill" : "regular"} />
          <span className="side-name">Map</span>
        </button>
        <button
          className={`side-row side-link${activeView === "approvals" ? " on" : ""}`}
          onClick={() => useStore.getState().openView("approvals")}
        >
          <ShieldCheck size={16} weight={activeView === "approvals" ? "fill" : "regular"} />
          <span className="side-name">Approvals</span>
          {approvals > 0 && <span className="side-badge">{approvals}</span>}
        </button>
        <button
          className={`side-row side-link${activeView === "policies" ? " on" : ""}`}
          onClick={() => useStore.getState().openView("policies")}
        >
          <ListChecks size={16} weight={activeView === "policies" ? "fill" : "regular"} />
          <span className="side-name">Policies</span>
        </button>
        <button
          className={`side-row side-link${activeView === "activity" ? " on" : ""}`}
          onClick={() => useStore.getState().openView("activity")}
        >
          <Pulse size={16} weight={activeView === "activity" ? "fill" : "regular"} />
          <span className="side-name">Activity</span>
        </button>
      </nav>

      <div className="side-scroll">
        <div className="side-head">
          <span>Projects</span>
          <button
            className="side-icon"
            aria-label="New session in a folder"
            data-tip="New session in a folder"
            onClick={() => openNewSession("")}
          >
            <ProjectAddIcon size={15} />
          </button>
        </div>
        {projects.length === 0 && (
          <p className="side-empty">
            No projects yet. Start a session in a folder and it shows here.
          </p>
        )}
        {projects.map((p) => {
          const open = isOpen(p)
          return (
            <div key={p.key} className="side-project">
              <div className={`side-project-row${p.key === activeKey ? " here" : ""}`}>
                <button
                  className="side-caret"
                  aria-label={open ? `Fold ${p.name}` : `Open ${p.name}`}
                  aria-expanded={open}
                  onClick={() => setToggled((t) => ({ ...t, [p.key]: !open }))}
                >
                  {open ? (
                    <CaretDown size={14} className={`side-ring ${p.status}`} />
                  ) : (
                    <>
                      <ProjectIcon
                        size={18}
                        weight={p.key === activeKey ? "fill" : "duotone"}
                        className={`side-ring side-caret-project ${p.status}`}
                      />
                      <CaretRight size={14} className={`side-ring side-caret-open ${p.status}`} />
                    </>
                  )}
                </button>
                <button
                  className="side-project-name"
                  title={p.root}
                  onClick={() => {
                    setToggled((t) => ({ ...t, [p.key]: true }))
                    const first = p.sessions[0]
                    if (first) openSession(first.id)
                  }}
                >
                  <span className="side-name">{p.name}</span>
                  <span className="side-count">{p.sessions.length}</span>
                </button>
              </div>
              {open && (
                <div className="side-children">
                  {p.sessions.map((s) =>
                    s.folder ? folderRow(s.id, s.tabId, s.folder) : row(s.id, s.agent, s.status),
                  )}
                  <button
                    className="side-row side-session side-add"
                    onClick={() => openNewSession(p.root)}
                  >
                    <span className="side-term">
                      <Plus size={13} />
                    </span>
                    <span className="side-name">New chat or terminal</span>
                  </button>
                </div>
              )}
            </div>
          )
        })}
        <RemoteSection renderTab={renderTab} />
      </div>

      <div className="side-notices">
        <RemoteClients />
        <UpdateBadge />
      </div>
      <footer className="side-foot">
        <span
          className="side-agents"
          title={`${available} of ${ORDER.length} agents found on this computer`}
        >
          {ORDER.map((k) => {
            const Icon = agentIcon(k)
            const has = installed?.some((a) => a.kind === k)
            return (
              <span key={k} className={`side-agent ${k}${has ? "" : " off"}`}>
                <Icon size={11} />
              </span>
            )
          })}
          <span className="side-agents-word">
            {installed === null ? "Looking for agents…" : `${available}/${ORDER.length}`}
          </span>
        </span>
        <button
          className={`side-icon${rightView === "agents" && !activeView ? " on" : ""}`}
          aria-label="Agents"
          data-tip="Agents: past and live sessions"
          onClick={() => {
            const s = useStore.getState()
            // (on the Map the panel is set aside: back to the panes, panel open)
            if (s.activeView) {
              s.setRightView("agents")
              s.showTerminals()
            } else s.setRightView(s.rightView === "agents" ? null : "agents")
          }}
        >
          <AgentsIcon size={15} />
        </button>
        <button
          className="side-icon"
          aria-label="Pull requests"
          data-tip="Pull requests"
          onClick={() => useStore.getState().setPrDialogOpen(true)}
        >
          <GithubLogo size={15} />
        </button>
        <button
          className="side-icon"
          aria-label={scheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          data-tip={scheme === "dark" ? "Light theme" : "Dark theme"}
          onClick={() => {
            const st = useStore.getState()
            st.updateSettings({ ...st.settings, appearance: scheme === "dark" ? "light" : "dark" })
          }}
        >
          {scheme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <button
          className="side-icon"
          aria-label="Settings"
          data-tip="Settings"
          data-tip-end=""
          onClick={() => useStore.getState().setSettingsOpen(true)}
        >
          <GearSix size={15} />
        </button>
      </footer>
    </aside>
  )
}

const STATUS_WORD: Record<RowStatus, string> = {
  needs: "Needs you",
  working: "Working",
  idle: "Idle",
}
