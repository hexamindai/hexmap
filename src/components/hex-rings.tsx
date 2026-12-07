// A project as hexmap draws it: three rounded hexagons inside each other, the outer ring in its
// status colour (amber: needs you, green: working, grey: idle), the centre for its name.
import { hexHeight, hexPath } from "../lib/hex-path"

export type HexStatus = "waiting" | "working" | "idle"

const RING: Record<HexStatus, string> = {
  waiting: "var(--amber)",
  working: "var(--accent)",
  idle: "var(--border2)",
}

/** Fills the box it's in (absolute): the hexagon is as wide as fits, centred. */
export function HexRings({ status, size }: { status: HexStatus; size: number }) {
  const w = Math.min(size, size * (Math.sqrt(3) / 2)) // fit the hexagon's height in the box
  const h = hexHeight(w)
  const c = size / 2
  const ring = RING[status]
  const layers: [number, string, string, number][] = [
    [1, `color-mix(in srgb, ${ring} 14%, var(--panel))`, ring, 2],
    [
      0.82,
      `color-mix(in srgb, ${ring} 7%, var(--panel))`,
      `color-mix(in srgb, ${ring} 45%, transparent)`,
      1.25,
    ],
    [0.64, "var(--panel)", `color-mix(in srgb, ${ring} 30%, transparent)`, 1],
  ]
  return (
    <svg
      className="hex-rings"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
    >
      {layers.map(([k, fill, stroke, sw]) => (
        <path
          key={k}
          d={hexPath(c, c, (w - 2) * k, (h - 2) * k, Math.max(3, size * 0.09 * k))}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      ))}
    </svg>
  )
}
