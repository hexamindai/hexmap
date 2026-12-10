// hexmap's project icon ("Core"): the map's rounded hexagon with a dot at its centre, drawn on
// Phosphor's 256 grid in its weights. Status stays on its colour, never on its shape.
import { useId } from "react"
import { hexPath } from "../lib/hex-path"
import { PHOSPHOR_STROKE, shownWeight, type IconProps } from "../lib/icon-weight"

const R = 104 // circumradius of the stroke's centre line
const OUTLINE = hexPath(128, 128, Math.sqrt(3) * R, 2 * R, 30)

export function ProjectIcon({
  size = 16,
  weight = "regular",
  color,
  mirrored,
  style,
  ...rest
}: IconProps) {
  const mask = `hx-project${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const w = shownWeight(weight, size)
  const sw = PHOSPHOR_STROKE[w]
  const core = <circle cx="128" cy="128" r={sw * 0.6 + 14} stroke="none" />
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      aria-hidden={rest["aria-label"] ? undefined : true}
      style={mirrored ? { transform: "scaleX(-1)", ...style } : style}
      {...rest}
    >
      <g stroke={color ?? "currentColor"} fill={color ?? "currentColor"} strokeLinejoin="round">
        {w === "fill" ? (
          <>
            <mask id={mask}>
              <rect width="256" height="256" fill="#fff" />
              <g fill="#000">{core}</g>
            </mask>
            <path
              d={hexPath(128, 128, Math.sqrt(3) * (R + sw / 2), 2 * (R + sw / 2), 34)}
              stroke="none"
              mask={`url(#${mask})`}
            />
          </>
        ) : (
          <>
            {w === "duotone" && <path d={OUTLINE} stroke="none" opacity="0.2" />}
            <path d={OUTLINE} fill="none" strokeWidth={sw} />
            {core}
          </>
        )}
      </g>
    </svg>
  )
}

ProjectIcon.displayName = "ProjectIcon"
