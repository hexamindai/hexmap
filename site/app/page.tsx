import { CopyCommand } from "@/components/copy-command"
import { AgentMark, GitHubIcon, ToolMark } from "@/components/marks"
import { Story } from "@/components/story"

const GITHUB = "https://github.com/hexamindai/hexmap"
const INSTALL =
  "curl -fsSL https://raw.githubusercontent.com/hexamindai/hexmap/main/install.sh | sh"

export default function Home() {
  return (
    <>
      <div className="wallpaper" aria-hidden="true">
        <i className="w1" />
        <i className="w2" />
        <i className="w3" />
        <i className="w4" />
        <i className="w5" />
      </div>

      <header className="nav">
        <a className="brand" href="#">
          <img src="/icon.png" alt="" width={26} height={26} />
          hexmap
        </a>
        <nav>
          <a href="#story">How it works</a>
          <a href="#demo">Demo</a>
          <a className="gh" href={GITHUB}>
            <GitHubIcon size={16} /> GitHub
          </a>
          <a className="nav-cta" href="#install">
            Install
          </a>
        </nav>
      </header>

      <section className="hero">
        <h1>One map for your team&apos;s coding agents.</h1>
        <p className="lede">
          hexmap connects every agent, task and tool your team works with into one live graph. You
          see who works on what, every link opens the real thing, and every tool call passes your
          rules.
        </p>
        <div className="hero-cta">
          <a className="btn primary" href="#install">
            Install hexmap
          </a>
          <a className="btn" href={GITHUB}>
            <GitHubIcon size={17} /> Star on GitHub
          </a>
        </div>
        <div className="hero-window">
          <video autoPlay muted loop playsInline poster="/media/hexmap-loop-poster.jpg">
            <source src="/media/hexmap-loop.webm" type="video/webm" />
            <source src="/media/hexmap-loop.mp4" type="video/mp4" />
          </video>
        </div>
        <a className="scroll-hint" href="#story">
          Scroll to build the map ↓
        </a>
      </section>

      <div id="story">
        <Story />
      </div>

      <section className="connects">
        <h2>It connects to your tools. It doesn&apos;t replace them.</h2>
        <p>
          Your issues stay in Linear, your designs in Figma, your notes in Obsidian, your sketches
          in Excalidraw, your threads in Slack. hexmap links each task to them, and a click opens
          the real thing.
        </p>
        <div className="tool-row">
          {(
            ["github", "linear", "notion", "figma", "obsidian", "excalidraw", "slack"] as const
          ).map((t) => (
            <span key={t} className="tool-chip">
              <ToolMark tool={t} size={18} /> {t[0]!.toUpperCase() + t.slice(1)}
            </span>
          ))}
        </div>
      </section>

      <section className="demo" id="demo">
        <h2>Watch it run</h2>
        <p>
          The CLI, the team graph, a task and its links, sessions by project, the policy gate. 76
          seconds.
        </p>
        <div className="demo-window">
          <video controls preload="none" poster="/media/hexmap-demo-poster.jpg">
            <source src="/media/hexmap-demo-1080p.mp4" type="video/mp4" />
          </video>
        </div>
      </section>

      <section className="agents">
        <h2>Works with the agents you run</h2>
        <div className="agent-row">
          <span className="agent-chip">
            <AgentMark kind="claude" size={22} /> Claude Code
          </span>
          <span className="agent-chip">
            <AgentMark kind="codex" size={22} /> Codex
          </span>
          <span className="agent-chip">
            <AgentMark kind="opencode" size={22} /> OpenCode
          </span>
          <span className="agent-chip more">and more</span>
        </div>
        <p className="soon">Next: Antigravity, DeepSeek, OpenHands, Hermes, OpenClaw.</p>
      </section>

      <section className="install" id="install">
        <img src="/icon.png" alt="" width={72} height={72} />
        <h2>Put your agents on the map.</h2>
        <p>macOS and Linux. Open source, MIT.</p>
        <CopyCommand cmd={INSTALL} />
        <div className="hero-cta">
          <a className="btn primary" href={`${GITHUB}/releases/latest`}>
            Download
          </a>
          <a className="btn" href={GITHUB}>
            <GitHubIcon size={17} /> View on GitHub
          </a>
        </div>
      </section>

      <footer className="foot">
        <span>hexmap · MIT</span>
        <a className="gh" href={GITHUB}>
          <GitHubIcon size={14} /> github.com/hexamindai/hexmap
        </a>
      </footer>
    </>
  )
}
