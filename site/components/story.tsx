"use client"
// The story: one sticky canvas. Scrolling moves the camera along the graph, types the step's
// commands, and adds the nodes they create. Every frame is a function of the scroll position.
import { useCallback, useEffect, useRef, useState } from "react"
import { EDGES, NODES, STEPS, type GraphNode } from "./graph-data"
import { AgentMark, ToolMark, TOOLS } from "./marks"
import { Preview } from "./previews"

const WORLD = { w: 2800, h: 1700 }
const STEP_VH = 1.1 // screens of scroll per step
const GATE = STEPS.findIndex((s) => s.eyebrow.includes("gate")) // the step that shows the ask and policy.yml
const AFTER_GATE = GATE + 1 // where they leave the canvas

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const smooth = (t: number) => t * t * (3 - 2 * t)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** How far the story is: an integer at a step, a fraction while moving to the next. */
function useProgress(ref: React.RefObject<HTMLElement | null>) {
  const [p, setP] = useState(0)
  useEffect(() => {
    let raf = 0
    const read = () => {
      raf = 0
      const el = ref.current
      if (!el) return
      const top = el.getBoundingClientRect().top
      const step = window.innerHeight * STEP_VH
      setP(Math.min(STEPS.length - 1, Math.max(0, -top / step)))
    }
    const on = () => {
      if (!raf) raf = requestAnimationFrame(read)
    }
    read()
    window.addEventListener("scroll", on, { passive: true })
    window.addEventListener("resize", on)
    return () => {
      window.removeEventListener("scroll", on)
      window.removeEventListener("resize", on)
      cancelAnimationFrame(raf)
    }
  }, [ref])
  return p
}

function useViewport(ref: React.RefObject<HTMLElement | null>) {
  const [vp, setVp] = useState({ w: 1440, h: 900 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setVp({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return vp
}

export function Story() {
  const section = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const p = useProgress(section)
  const vp = useViewport(stage)
  const [hover, setHover] = useState<string | null>(null)
  const [answer, setAnswer] = useState<"allowed" | "denied" | null>(null)

  const i = Math.floor(p)
  const f = p - i
  const next = Math.min(i + 1, STEPS.length - 1)
  // the camera holds at a step, then glides to the next
  const cm = smooth(clamp01((f - 0.2) / 0.6))
  const a = STEPS[i]!.cam
  const b = STEPS[next]!.cam
  const cam = {
    x: lerp(a.x, b.x, cm),
    y: lerp(a.y, b.y, cm),
    w: Math.exp(lerp(Math.log(a.w), Math.log(b.w), cm)),
  }
  const wide = vp.w >= 900
  const area = wide ? vp.w * 0.56 : vp.w * 1.5
  const scale = area / cam.w
  const fx = wide ? vp.w * 0.68 : vp.w / 2
  const fy = wide ? vp.h * 0.52 : vp.h * 0.34
  const world = `translate(${fx - cam.x * scale}px, ${fy - cam.y * scale}px) scale(${scale})`

  /** 0..1: how much of a step's additions are on the canvas */
  const shown = (s: number) => (s <= i ? 1 : s === i + 1 ? smooth(clamp01((f - 0.55) / 0.25)) : 0)
  const panel = f > 0.5 ? next : i
  const gateOn =
    GATE < 0 ? 0 : shown(GATE) * (1 - (AFTER_GATE < STEPS.length ? shown(AFTER_GATE) : 0))
  // the ask comes back unanswered when the reader returns to the gate
  useEffect(() => {
    if (panel !== GATE) setAnswer(null)
  }, [panel])
  const step = STEPS[panel]!

  const byId = Object.fromEntries(NODES.map((n) => [n.id, n]))
  // nodes that slide under the text panel step back
  const panelRight = wide ? vp.w * 0.04 + Math.min(520, vp.w * 0.34) + 40 : -1
  const under = (x: number) => {
    const sx = fx + (x - cam.x) * scale
    return sx < panelRight ? 0.18 : 1
  }

  const jump = useCallback((k: number) => {
    const el = section.current
    if (!el) return
    const top = el.getBoundingClientRect().top + window.scrollY
    window.scrollTo({ top: top + k * window.innerHeight * STEP_VH + 2, behavior: "smooth" })
  }, [])

  return (
    <section
      ref={section}
      className="story"
      style={{ height: `${(STEPS.length - 1) * STEP_VH * 100 + 100}vh` }}
    >
      <div ref={stage} className="stage">
        <div className="world" style={{ width: WORLD.w, height: WORLD.h, transform: world }}>
          <svg
            className="edges"
            width={WORLD.w}
            height={WORLD.h}
            viewBox={`0 0 ${WORLD.w} ${WORLD.h}`}
          >
            {EDGES.map((e) => {
              const na = byId[e.a]!
              const nb = byId[e.b]!
              const o = shown(Math.max(e.step, na.step, nb.step))
              if (!o) return null
              const id = `e-${e.a}-${e.b}`
              const d =
                e.kind === "message"
                  ? `M${na.x},${na.y} Q${(na.x + nb.x) / 2},${Math.min(na.y, nb.y) - 220} ${nb.x},${nb.y}`
                  : `M${na.x},${na.y} L${nb.x},${nb.y}`
              return (
                <g key={id} opacity={o}>
                  <path
                    id={id}
                    d={d}
                    className={`edge ${e.kind ?? "solid"}`}
                    fill="none"
                    strokeDasharray={
                      e.kind === "dashed" ? "4 8" : e.kind === "message" ? "2 10" : undefined
                    }
                  />
                  {e.kind === "message" && (
                    <circle r="7" className="msg-dot">
                      <animateMotion dur="2.6s" repeatCount="indefinite">
                        <mpath href={`#${id}`} />
                      </animateMotion>
                    </circle>
                  )}
                </g>
              )
            })}
            <GatePulses on={gateOn} />
          </svg>
          {NODES.map((n) => {
            const o = shown(n.step)
            if (!o) return null
            return (
              <div
                key={n.id}
                className={`node n-${n.type}`}
                style={{
                  left: n.x,
                  top: n.y,
                  opacity: o * under(n.x),
                  zIndex: hover === n.id ? 20 : undefined,
                }}
                onMouseEnter={n.type === "link" ? () => setHover(n.id) : undefined}
                onMouseLeave={n.type === "link" ? () => setHover(null) : undefined}
                onClick={n.type === "link" ? () => setHover(n.id) : undefined}
              >
                <NodeBody n={n} />
                {n.type === "link" && hover === n.id && (
                  <div className="preview-pop">
                    <Preview tool={n.tool} />
                  </div>
                )}
              </div>
            )
          })}
          {gateOn > 0 && (
            <>
              <div className="node ask" style={{ left: 960, top: 690, opacity: gateOn }}>
                <div className="ask-h">
                  <AgentMark kind="claude" size={14} /> Claude Code wants to run
                </div>
                <code>
                  git push --force-with-lease
                  {answer && ` · ${answer} by you`}
                </code>
                {!answer && (
                  <div className="ask-b">
                    <button className="btn-allow" onClick={() => setAnswer("allowed")}>
                      Allow once
                    </button>
                    <button className="btn-deny" onClick={() => setAnswer("denied")}>
                      Deny
                    </button>
                  </div>
                )}
              </div>
              <pre
                className="node policy"
                style={{ left: 790, top: 1040, opacity: gateOn * under(700) }}
              >
                <span className="c"># policy.yml</span>
                {"\n"}- name: Block force pushes{"\n"} match:{" "}
                <span className="s">git push --force*</span>
                {"\n"} on: <span className="s">main</span>
                {"\n"} do: <span className="r">block</span>
                {"\n"}- name: Ask before pushing{"\n"} match: <span className="s">git push*</span>
                {"\n"} do: <span className="a">ask</span>
                {"\n"}- name: Never read secrets{"\n"} match: <span className="s">read .env*</span>
                {"\n"} do: <span className="r">deny</span>
              </pre>
            </>
          )}
        </div>

        <div className="panel">
          <div className="panel-text" key={panel}>
            <div className="eyebrow">{step.eyebrow}</div>
            <h2>{step.title}</h2>
            <p>{step.body}</p>
          </div>
          <Terminal i={i} f={f} />
        </div>

        <nav className="minimap" aria-label="Story steps">
          {STEPS.map((s, k) => (
            <button
              key={k}
              className={k === panel ? "on" : k < panel ? "past" : ""}
              onClick={() => jump(k)}
              aria-label={s.title}
              title={s.title}
            >
              <span />
            </button>
          ))}
        </nav>
      </div>
    </section>
  )
}

/** The terminal: every command so far, the current one typing as you scroll. */
function Terminal({ i, f }: { i: number; f: number }) {
  const lines: { cmd: string; out?: string; typing?: boolean }[] = []
  STEPS.forEach((s, k) => {
    if (k <= i) s.cli.forEach((c) => lines.push({ cmd: c.cmd, out: c.out }))
    else if (k === i + 1) {
      const total = s.cli.reduce((n, c) => n + c.cmd.length, 0)
      let left = Math.round(total * clamp01((f - 0.05) / 0.45))
      for (const c of s.cli) {
        if (left <= 0) break
        const n = Math.min(left, c.cmd.length)
        left -= n
        const done = n === c.cmd.length && f > 0.52
        lines.push({ cmd: c.cmd.slice(0, n), out: done ? c.out : undefined, typing: !done })
      }
    }
  })
  const typing = lines.some((l) => l.typing)
  return (
    <div className="term">
      <div className="term-bar">
        <i />
        <i />
        <i />
        <span>zsh — ~/code/checkout-web</span>
      </div>
      <div className="term-body">
        {lines.slice(-4).map((l, k) => (
          <div key={k}>
            <div className="cmd">
              <span className="pr">$</span> {l.cmd}
              {l.typing && <span className="caret" />}
            </div>
            {l.out && <div className={l.out.startsWith("✗") ? "out bad" : "out"}>{l.out}</div>}
          </div>
        ))}
        {!typing && (
          <div className="cmd">
            <span className="pr">$</span> <span className="caret" />
          </div>
        )}
      </div>
    </div>
  )
}

function NodeBody({ n }: { n: GraphNode }) {
  switch (n.type) {
    case "person":
      return (
        <>
          <span className="avatar" style={{ background: n.color }}>
            {n.initial}
          </span>
          <span className="label">{n.name}</span>
        </>
      )
    case "machine":
      return (
        <>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <rect x="4" y="5" width="16" height="11" rx="1.5" />
            <path d="M2 19h20" />
          </svg>
          {n.name}
        </>
      )
    case "project":
      return (
        <>
          <svg className="hex" viewBox="0 0 200 174" aria-hidden="true">
            <polygon points="50,2 150,2 198,87 150,172 50,172 2,87" />
          </svg>
          <div className="proj-t">
            <b>{n.name}</b>
            <span>{n.sub}</span>
          </div>
        </>
      )
    case "agent":
      return (
        <>
          <AgentMark kind={n.kind} size={18} />
          <span>{n.name}</span>
          <span className={`dot ${n.status}`} />
        </>
      )
    case "task":
      return (
        <>
          <div className="task-h">
            <span className={`kind ${n.key.startsWith("BUG") ? "bug" : "patch"}`}>
              {n.key.split("-")[0]}
            </span>
            <span className="key">{n.key}</span>
          </div>
          <div className="task-t">{n.title}</div>
          <div className="task-s">{n.status}</div>
        </>
      )
    case "link":
      return (
        <>
          <ToolMark tool={n.tool} size={15} />
          <span className="tool">{TOOLS[n.tool].name}</span>
          <span className="lbl">{n.label}</span>
        </>
      )
    case "gate":
      return (
        <svg
          width="34"
          height="34"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      )
  }
}

/** Tool calls as pulses from the agent through the gate: green pass, amber wait, red bounce. */
function GatePulses({ on }: { on: number }) {
  if (!on) return null
  const pass = "M760,860 L1180,860"
  return (
    <g opacity={on} className="pulses">
      <path id="gp-pass" d={pass} fill="none" />
      <circle r="8" className="p-ok">
        <animateMotion dur="2.4s" repeatCount="indefinite" path={pass} />
      </circle>
      <circle r="8" className="p-ok">
        <animateMotion dur="2.4s" begin="1.2s" repeatCount="indefinite" path={pass} />
      </circle>
      <circle r="8" className="p-wait">
        <animateMotion
          dur="3.2s"
          begin="0.6s"
          repeatCount="indefinite"
          path={pass}
          keyPoints="0;0.42;0.42"
          keyTimes="0;0.4;1"
          calcMode="linear"
        />
      </circle>
      <circle r="8" className="p-no">
        <animateMotion
          dur="2.8s"
          begin="1.8s"
          repeatCount="indefinite"
          path={pass}
          keyPoints="0;0.4;0"
          keyTimes="0;0.5;1"
          calcMode="linear"
        />
      </circle>
    </g>
  )
}
