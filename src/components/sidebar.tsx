// The sidebar from the design canvas (docs/plan/active/PR2_PROJECTS_SHELL.md): the brand and New
// session, search, the Map, then each project with its chats and terminals, ssh and other
// hexmaps under Remote, and a footer with the agents, theme and settings.
import { useEffect, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { activeTheme, focusedTerminal, useStore } from "../store"
import { ipc } from "../lib/ipc"
import { isMac } from "../lib/platform"
import { allEntryIds } from "../lib/pane-tree"
import { isTerminalEntry } from "../lib/entries"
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
  FolderPlus,
  GearSix,
  GithubLogo,
  MagnifyingGlass,
  MapIcon,
  Moon,
  Plus,
  Sun,
  Terminal,
} from "./icons"
import brandIcon from "../assets/icon.png"

const ORDER = Object.keys(AGENT_KINDS) as (keyof typeof AGENT_KINDS)[]

export function Sidebar() {
  const sessions = useStore((s) => s.sessions)
  const home = useStore((s) => s.home)
  const activeView = useStore((s) => s.activeView)
  const rightView = useStore((s) => s.rightView)
  const profile = useStore((s) => s.profile)
  const scheme = useStore((s) => activeTheme(s).scheme)
  const focused = useStore((s) => (s.activeView ? undefined : focusedTerminal(s)))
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
      firstMessage: titleFor(titles, id, agent),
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
  const renderTab = (tab: Tab) => {
    const { agents, objects } = useStore.getState()
    const leads = paneLeads(agents)
    return (
      <div key={tab.id} className="side-remote-tab">
        {allEntryIds(tab.root).map((id) => {
          if (!isTerminalEntry(id)) {
            const path = objects[id]?.path ?? ""
            return (
              <button
                key={id}
                className="side-row side-session"
                onClick={() => {
                  const st = useStore.getState()
                  st.setActiveTab(tab.id)
                  st.setActivePane(tab.id, id)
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
          }
          const lead = leads[id]
          const live = lead && lead.status !== "done"
          return row(id, live ? lead.agent : undefined, live ? rowStatus(lead) : undefined)
        })}
      </div>
    )
  }

  const available = installed?.length ?? 0
  return (
    <aside className="sidebar">
      {isMac && !fullScreen && <div className="side-drag" />}
      <div className="side-brand">
        <img className="side-logo" src={brandIcon} alt="" width={28} height={28} />
        <span className="side-title">hexmap</span>
        {profile && (
          <span
            className="brand-profile"
            title={`Profile "${profile}": its own settings and layout`}
          >
            {profile}
          </span>
        )}
        <button
          className="side-new"
          aria-label="New session"
          data-tip="New session"
          onClick={() => openNewSession()}
        >
          <Plus size={16} />
        </button>
      </div>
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
          <MapIcon size={16} />
          <span className="side-name">Map</span>
        </button>
      </nav>

      <div className="side-scroll">
        <div className="side-head">
          <span>Projects</span>
          <button
            className="side-icon"
            aria-label="New session in another folder"
            data-tip="New session in a folder"
            onClick={() => openNewSession("")}
          >
            <FolderPlus size={15} />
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
                  {open ? <CaretDown size={14} /> : <CaretRight size={14} />}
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
                  <span className={`side-ring ${p.status}`} aria-hidden="true" />
                  <span className="side-name">{p.name}</span>
                  <span className="side-count">{p.sessions.length}</span>
                </button>
              </div>
              {open && (
                <div className="side-children">
                  {p.sessions.map((s) => row(s.id, s.agent, s.status))}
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
        <span className="side-agents" title="Agents found on this computer">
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
            {installed === null ? "Looking for agents…" : `${available} of ${ORDER.length} agents`}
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
