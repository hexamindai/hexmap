// A project as hexmap draws it: one rounded hexagon, a hairline tinted only when the project
// needs you (amber); working and idle stay neutral (their state is in the text and dots inside).
// The colours are map-page.css's `--hex-<status>-fill` / `-stroke` (from the semantic tokens).
import { hexPath } from "../lib/hex-path"

export type HexStatus = "waiting" | "working" | "idle"

/** Fills its box (absolute): a pointy-top hexagon `w` × `h`. */
export function HexRings({ status, w, h }: { status: HexStatus; w: number; h: number }) {
  const r = Math.max(4, Math.min(w, h) * 0.08)
  return (
    <svg className="hex-rings" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path
        d={hexPath(w / 2, h / 2, w - 3, h - 3, r)}
        fill={`var(--hex-${status}-fill, var(--card))`}
        stroke={`var(--hex-${status}-stroke, var(--line-strong))`}
        strokeWidth={status === "waiting" ? 1.5 : 1.2}
      />
    </svg>
  )
}
