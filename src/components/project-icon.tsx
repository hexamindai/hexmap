// hexmap's project icon ("Core"): the map's rounded hexagon with a dot at its centre, drawn on
// Phosphor's 256 grid in its weights. Status stays on its colour, never on its shape. Its "new
// project" form puts a plus where the dot is.
import { useId, type ReactNode } from "react"
import { hexPath } from "../lib/hex-path"
import { PHOSPHOR_STROKE, shownWeight, type IconProps } from "../lib/icon-weight"

const R = 104 // circumradius of the stroke's centre line
const OUTLINE = hexPath(128, 128, Math.sqrt(3) * R, 2 * R, 30)
const PLUS_ARM = 40 // half the plus's length, from the centre

/** The project hexagon around a centre mark (drawn for stroke width `sw`); filled, it's cut out. */
function HexIcon({
  centre,
  size = 16,
  weight = "regular",
  color,
  mirrored,
  style,
  ...rest
}: IconProps & { centre: (sw: number, filled: boolean) => ReactNode }) {
  const mask = `hx-project${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  const w = shownWeight(weight, size)
  const sw = PHOSPHOR_STROKE[w]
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
              <g fill="#000" stroke="#000">
                {centre(sw, true)}
              </g>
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
            {centre(sw, false)}
          </>
        )}
      </g>
    </svg>
  )
}

const dot = (sw: number) => <circle cx="128" cy="128" r={sw * 0.6 + 14} stroke="none" />

// (filled, the plus is cut half again as thick: a 16-unit cut is under 1px at 15px)
const plus = (sw: number, filled: boolean) => (
  <path
    d={`M${128 - PLUS_ARM} 128H${128 + PLUS_ARM}M128 ${128 - PLUS_ARM}V${128 + PLUS_ARM}`}
    fill="none"
    strokeWidth={filled ? sw * 1.5 : sw}
    strokeLinecap="round"
  />
)

export function ProjectIcon(props: IconProps) {
  return <HexIcon {...props} centre={dot} />
}

ProjectIcon.displayName = "ProjectIcon"

/** "New project": the project hexagon with a plus at its centre, in Phosphor's weights. */
export function ProjectAddIcon(props: IconProps) {
  return <HexIcon {...props} centre={plus} />
}

ProjectAddIcon.displayName = "ProjectAddIcon"
