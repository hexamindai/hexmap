// hexmap's generic agent icon: Lucide's bot shape drawn on Phosphor's 256 grid, in its weights
// (agents with a logo keep their LobeHub icon; this one marks one agent of no known kind, e.g.
// a subagent. agent-marks' AgentsIcon is a different thing: the agents panel, a list of them).
import { useId } from "react"
import { PHOSPHOR_STROKE, shownWeight, type IconProps } from "../lib/icon-weight"

/** hexmap's agent icon ("Calm"): rounded head, two eye strokes, ears, an antenna with a ball. */
export function BotIcon({
  size = 16,
  weight = "regular",
  color,
  mirrored,
  style,
  ...rest
}: IconProps) {
  const mask = `hx-bot${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const w = shownWeight(weight, size)
  const sw = PHOSPHOR_STROKE[w]
  const eyes = <path d="M100 134V162M156 134V162" fill="none" strokeWidth={sw + 4} />
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      aria-hidden={rest["aria-label"] ? undefined : true}
      style={mirrored ? { transform: "scaleX(-1)", ...style } : style}
      {...rest}
    >
      <g
        stroke={color ?? "currentColor"}
        fill={color ?? "currentColor"}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M128 88V64" fill="none" strokeWidth={sw} />
        <circle cx="128" cy="44" r={Math.max(14, sw)} stroke="none" />
        <path d="M16 148H40M216 148H240" fill="none" strokeWidth={sw} />
        {w === "fill" ? (
          <>
            <mask id={mask}>
              <rect width="256" height="256" fill="#fff" />
              <g stroke="#000" strokeLinecap="round">
                {eyes}
              </g>
            </mask>
            <rect
              x={40 - sw / 2}
              y={88 - sw / 2}
              width={176 + sw}
              height={120 + sw}
              rx={40 + sw / 2}
              stroke="none"
              mask={`url(#${mask})`}
            />
          </>
        ) : (
          <>
            {w === "duotone" && (
              <rect x="40" y="88" width="176" height="120" rx="40" stroke="none" opacity="0.2" />
            )}
            <rect x="40" y="88" width="176" height="120" rx="40" fill="none" strokeWidth={sw} />
            {eyes}
          </>
        )}
      </g>
    </svg>
  )
}

BotIcon.displayName = "Robot"
