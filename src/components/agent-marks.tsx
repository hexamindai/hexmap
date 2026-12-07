// The agents' own icons, from LobeHub (@lobehub/icons-static-svg: claudecode-color, codex-color,
// opencode): each stands in for the terminal icon while that agent runs. They keep their own
// colours; status shows beside them (dots, labels), never by tinting the logo.
import { useId } from "react"

export type MarkProps = {
  size?: number
  color?: string
  weight?: string // accepted so a mark swaps in for a phosphor icon; marks have one weight
}

/** One single-path mark in a 24×24 box: `fill` its own colour, else currentColor (`color`). */
export function Mark({
  kind,
  d,
  size = 14,
  color,
  fill = "currentColor",
}: MarkProps & { kind: string; d: string; fill?: string }) {
  return (
    <svg
      data-icon={kind}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      fillRule="evenodd"
      style={{ color, flex: "none" }}
      aria-hidden="true"
    >
      <path clipRule="evenodd" d={d} />
    </svg>
  )
}

const CODEX_SQUARE =
  "M19.503 0H4.496A4.496 4.496 0 000 4.496v15.007A4.496 4.496 0 004.496 24h15.007A4.496 4.496 0 0024 19.503V4.496A4.496 4.496 0 0019.503 0z"
const CODEX_GLYPH =
  "M9.064 3.344a4.578 4.578 0 012.285-.312c1 .115 1.891.54 2.673 1.275.01.01.024.017.037.021a.09.09 0 00.043 0 4.55 4.55 0 013.046.275l.047.022.116.057a4.581 4.581 0 012.188 2.399c.209.51.313 1.041.315 1.595a4.24 4.24 0 01-.134 1.223.123.123 0 00.03.115c.594.607.988 1.33 1.183 2.17.289 1.425-.007 2.71-.887 3.854l-.136.166a4.548 4.548 0 01-2.201 1.388.123.123 0 00-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838-1.187-.006-2.239-.44-3.157-1.302a.107.107 0 00-.105-.024c-.388.125-.78.143-1.204.138a4.441 4.441 0 01-1.945-.466 4.544 4.544 0 01-1.61-1.335c-.152-.202-.303-.392-.414-.617a5.81 5.81 0 01-.37-.961 4.582 4.582 0 01-.014-2.298.124.124 0 00.006-.056.085.085 0 00-.027-.048 4.467 4.467 0 01-1.034-1.651 3.896 3.896 0 01-.251-1.192 5.189 5.189 0 01.141-1.6c.337-1.112.982-1.985 1.933-2.618.212-.141.413-.251.601-.33.215-.089.43-.164.646-.227a.098.098 0 00.065-.066 4.51 4.51 0 01.829-1.615 4.535 4.535 0 011.837-1.388zm3.482 10.565a.637.637 0 000 1.272h3.636a.637.637 0 100-1.272h-3.636zM8.462 9.23a.637.637 0 00-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 101.095.649l1.454-2.455a.636.636 0 00.005-.64L8.462 9.23z"
const OPENCODE_D = "M16 6H8v12h8V6zm4 16H4V2h16v20z"

/** OpenAI Codex's icon (LobeHub codex-color): its white tile and gradient glyph. */
export function CodexIcon({ size = 14 }: MarkProps) {
  const id = `codex-grad-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`
  return (
    <svg
      data-icon="codex"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ flex: "none" }}
      aria-hidden="true"
    >
      <path d={CODEX_SQUARE} fill="#fff" stroke="rgba(0,0,0,0.12)" strokeWidth={0.75} />
      <path d={CODEX_GLYPH} fill={`url(#${id})`} />
      <defs>
        <linearGradient gradientUnits="userSpaceOnUse" id={id} x1="12" x2="12" y1="3" y2="21">
          <stop stopColor="#B1A7FF" />
          <stop offset=".5" stopColor="#7A9DFF" />
          <stop offset="1" stopColor="#3941FF" />
        </linearGradient>
      </defs>
    </svg>
  )
}

/** OpenCode's icon (LobeHub opencode, monochrome): in the text colour, not a status tint. */
export const OpenCodeIcon = ({ size, weight }: MarkProps) => (
  <Mark kind="opencode" d={OPENCODE_D} size={size} weight={weight} />
)

// hexmap's own mark for agents of every kind: a terminal window with a face, the prompt's >
// winking and a spark for the other eye, its _ the mouth. Phosphor's grid (256 box, 16 stroke,
// round ends; the spark's sides bow in like Phosphor's Sparkle), to sit with the icons beside it.
const AGENTS_D = [
  "M64 44h128a40 40 0 0 1 40 40v88a40 40 0 0 1-40 40H64a40 40 0 0 1-40-40V84a40 40 0 0 1 40-40Z", // window
  "M67 93l22 19-22 19", // > (winking)
  "M178 78Q178 112 212 112Q178 112 178 146Q178 112 144 112Q178 112 178 78Z", // ✦
  "M112 168h32", // _
]

/** The agents panel's icon (a stroke icon, so it sits with the Phosphor ones beside it). */
export function AgentsIcon({ size = 16, color }: MarkProps) {
  return (
    <svg
      data-icon="agents"
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      stroke="currentColor"
      strokeWidth={16}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ color, flex: "none" }}
      aria-hidden="true"
    >
      {AGENTS_D.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}
