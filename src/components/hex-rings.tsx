// A project as hexmap draws it: three rounded hexagons inside each other, the outer ring in its
// status colour (amber: needs you, green: working, grey: idle), the centre for its text.
import { hexPath } from "../lib/hex-path"

export type HexStatus = "waiting" | "working" | "idle"

const RING: Record<HexStatus, string> = {
  waiting: "var(--amber)",
  working: "var(--accent)",
  idle: "var(--border2)",
}

/** Fills its box (absolute): a pointy-top hexagon `w` × `h`, and two more inside it. */
export function HexRings({ status, w, h }: { status: HexStatus; w: number; h: number }) {
  const ring = RING[status]
  const tint = (pct: number) => `color-mix(in srgb, ${ring} ${pct}%, var(--panel))`
  const line = (pct: number) => `color-mix(in srgb, ${ring} ${pct}%, transparent)`
  const layers: [number, string, string, number][] = [
    [1, tint(status === "idle" ? 0 : 16), ring, 2],
    [0.86, tint(status === "idle" ? 0 : 7), line(50), 1.25],
    [0.72, "var(--panel)", line(32), 1],
  ]
  const r = Math.max(4, Math.min(w, h) * 0.08)
  return (
    <svg className="hex-rings" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {layers.map(([k, fill, stroke, sw]) => (
        <path
          key={k}
          d={hexPath(w / 2, h / 2, (w - 3) * k, (h - 3) * k, r * k)}
          fill={fill}
          stroke={stroke}
          strokeWidth={sw}
        />
      ))}
    </svg>
  )
}
