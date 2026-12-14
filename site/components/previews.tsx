// What a link opens: a small window in the tool's own look. hexmap links to the real thing; it
// never rebuilds the tool, and these previews show that.
import type { Tool } from "./graph-data"
import { ToolMark } from "./marks"

const URLS: Record<Tool, string> = {
  linear: "linear.app/acme/issue/ACME-88",
  notion: "notion.so/acme/Checkout-v2-spec",
  figma: "figma.com/design/acme-checkout?node=card-form",
  obsidian: "publish.obsidian.md/acme/card-focus",
  excalidraw: "excalidraw.com/#room=acme-checkout",
  slack: "acme.slack.com/archives/checkout",
  github: "github.com/acme/checkout-web/pull/212",
}

export function Preview({ tool }: { tool: Tool }) {
  return (
    <div className="pv">
      <div className="pv-bar">
        <i />
        <i />
        <i />
        <span className="pv-url">
          <ToolMark tool={tool} size={11} /> {URLS[tool]}
        </span>
      </div>
      <div className={`pv-body pv-${tool}`}>{BODIES[tool]}</div>
    </div>
  )
}

const BODIES: Record<Tool, React.ReactNode> = {
  linear: (
    <>
      <div className="li-side">
        <b>acme</b>
        <span>Inbox</span>
        <span>My issues</span>
        <span className="on">Checkout</span>
      </div>
      <div className="li-main">
        <div className="li-id">ACME-88</div>
        <div className="li-t">Focus jumps on submit</div>
        <div className="li-props">
          <span>
            <i className="li-st" /> In Progress
          </span>
          <span>▲ High</span>
          <span>Linh</span>
        </div>
        <div className="li-d">
          After a failed card check, focus moves to Pay instead of the field that failed.
        </div>
        <div className="li-act">⟲ linked to BUG-31 by hexmap · PR #212</div>
      </div>
    </>
  ),
  notion: (
    <>
      <div className="no-ic">📄</div>
      <div className="no-t">Checkout v2 spec</div>
      <div className="no-m">Owner: Linh · Last edited today</div>
      <div className="no-b">▸ Goals</div>
      <div className="no-b">▾ Card form</div>
      <div className="no-li">• Errors stay on the field that failed</div>
      <div className="no-li">• One announcement per error</div>
      <div className="no-cb">☐ Paste a full number → focus Expiry</div>
    </>
  ),
  figma: (
    <>
      <div className="fi-layers">
        <span>Card form</span>
        <span className="sub">Number</span>
        <span className="sub">Expiry</span>
        <span className="sub">CVC</span>
        <span className="sub on">Pay</span>
      </div>
      <div className="fi-canvas">
        <div className="fi-frame">
          <div className="fi-lbl">Card form</div>
          <div className="fi-f w">4242 4242 4242 4242</div>
          <div className="fi-row">
            <div className="fi-f">MM / YY</div>
            <div className="fi-f">CVC</div>
          </div>
          <div className="fi-pay">Pay €48.00</div>
        </div>
      </div>
    </>
  ),
  obsidian: (
    <>
      <div className="ob-t">Card focus, edge cases</div>
      <div className="ob-l">
        Notes from the review of <a>[[BUG-31]]</a> <span className="ob-tag">#a11y</span>
      </div>
      <div className="ob-li">- Focus stays on the field that failed</div>
      <div className="ob-li">
        - Paste moves focus to <code>Expiry</code>
      </div>
      <div className="ob-li">
        - See <a>[[Focus flow sketch]]</a>
      </div>
      <svg className="ob-g" width="90" height="70" viewBox="0 0 90 70">
        <g stroke="#555" strokeWidth="1">
          <line x1="45" y1="35" x2="15" y2="14" />
          <line x1="45" y1="35" x2="78" y2="18" />
          <line x1="45" y1="35" x2="20" y2="58" />
          <line x1="45" y1="35" x2="74" y2="56" />
        </g>
        <circle cx="45" cy="35" r="6" fill="#A78BFA" />
        <circle cx="15" cy="14" r="3.5" fill="#888" />
        <circle cx="78" cy="18" r="3.5" fill="#888" />
        <circle cx="20" cy="58" r="3.5" fill="#888" />
        <circle cx="74" cy="56" r="3.5" fill="#888" />
      </svg>
    </>
  ),
  excalidraw: (
    <svg viewBox="0 0 300 170" width="100%" height="100%" className="ex-svg">
      <g fill="none" stroke="#1E1E1E" strokeWidth="1.6" strokeLinecap="round">
        <path d="M20 22 C80 20 120 24 160 21 C162 40 160 52 162 64 C120 66 80 62 21 65 C18 50 21 36 20 22Z" />
        <path d="M20 80 C45 79 60 81 85 80 C86 96 85 106 86 118 C60 119 45 117 21 119 C19 104 21 92 20 80Z" />
        <path d="M95 80 C120 79 140 81 160 80 C161 96 160 106 161 118 C140 119 120 117 96 119 C94 104 96 92 95 80Z" />
        <path
          d="M20 132 C80 130 120 134 160 131 C161 142 160 150 161 158 C120 160 80 156 21 159 C19 150 21 140 20 132Z"
          fill="#E7F5FF"
          stroke="#1971C2"
        />
        <path d="M172 40 C210 38 230 70 220 102" stroke="#E03131" />
        <path d="M213 95 L220 104 L228 96" stroke="#E03131" />
        <path d="M205 120 L230 104 L255 120 L230 136 Z" fill="#FFE8CC" stroke="#E8590C" />
      </g>
      <g className="hand" fill="#1E1E1E">
        <text x="30" y="40" fontSize="11">
          Card number
        </text>
        <text x="30" y="98" fontSize="10">
          Expiry
        </text>
        <text x="105" y="98" fontSize="10">
          CVC
        </text>
        <text x="80" y="149" fontSize="11" fill="#1971C2">
          Pay
        </text>
        <text x="176" y="30" fontSize="10" fill="#E03131">
          paste → jump
        </text>
        <text x="218" y="124" fontSize="8" fill="#E8590C">
          valid?
        </text>
      </g>
      <g>
        <rect
          x="228"
          y="16"
          width="62"
          height="44"
          fill="#FFF3BF"
          stroke="#E8B70F"
          strokeWidth="1.2"
        />
        <text x="234" y="32" fontSize="9" className="hand" fill="#5C4813">
          BUG-31
        </text>
        <text x="234" y="46" fontSize="8" className="hand" fill="#5C4813">
          focus → Pay
        </text>
      </g>
    </svg>
  ),
  slack: (
    <>
      <div className="sl-side">
        <b>acme</b>
        <span># general</span>
        <span className="on"># checkout</span>
        <span># design</span>
      </div>
      <div className="sl-main">
        <div className="sl-h">Thread · # checkout</div>
        <div className="sl-m">
          <i style={{ background: "#2E86C1" }}>L</i>
          <div>
            <b>Linh</b> Focus jumps to Pay after a failed check. Sketch in Excalidraw.
          </div>
        </div>
        <div className="sl-m">
          <i style={{ background: "#D97757" }}>C</i>
          <div>
            <b>Claude Code</b> <em>via hexmap</em> PR #212 is up, 27 tests pass.
          </div>
        </div>
      </div>
    </>
  ),
  github: (
    <>
      <div className="gh-t">
        fix(card-form): keep focus on the failed field <span>#212</span>
      </div>
      <div className="gh-st">
        <span className="gh-open">Open</span> claude-code wants to merge into <code>main</code> from{" "}
        <code>fix/card-focus</code>
      </div>
      <div className="gh-ck">✓ build · ✓ test (27) · ✓ lint</div>
      <div className="gh-ck dim">Linked: BUG-31 · ACME-88</div>
    </>
  ),
}
