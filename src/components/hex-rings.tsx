// A project as hexmap draws it: three rounded hexagons inside each other, the outer ring in its
// status colour (amber: needs you, green: working, grey: idle), the centre for its text. The
// colours are map-page.css's `--hex-<status>-*` (the design's in light, the theme's in dark).
import { hexPath } from "../lib/hex-path"

export type HexStatus = "waiting" | "working" | "idle"

const FALLBACK: Record<HexStatus, string> = {
  waiting: "var(--amber)",
  working: "var(--accent)",
  idle: "var(--border2)",
}

/** Fills its box (absolute): a pointy-top hexagon `w` × `h`, and two more inside it. */
export function HexRings({ status, w, h }: { status: HexStatus; w: number; h: number }) {
  const v = (name: string, fallback: string) => `var(--hex-${status}-${name}, ${fallback})`
  const ring = FALLBACK[status]
  // [scale, fill, stroke, stroke width]: the design's rings sit 8% and 16% in
  const layers: [number, string, string, number][] = [
    [1, v("f1", "var(--panel)"), v("s1", ring), 2],
    [0.84, v("f2", "var(--panel)"), v("s2", ring), 1.5],
    [0.68, v("f3", "var(--panel)"), v("s3", ring), 1],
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
