// Icon weights and props shared by the Phosphor wrapper and hexmap's own icons.
import type { AriaAttributes, CSSProperties } from "react"

export type IconWeight = "thin" | "light" | "regular" | "bold" | "fill" | "duotone"

export interface IconProps extends AriaAttributes {
  size?: number | string
  weight?: IconWeight
  color?: string
  className?: string
  style?: CSSProperties
  mirrored?: boolean
  role?: string
}

/** Regular strokes vanish at small sizes: draw them Bold at 14 px and under. */
export function shownWeight(weight: IconWeight, size: number | string): IconWeight {
  return weight === "regular" && typeof size === "number" && size <= 14 ? "bold" : weight
}

/** Phosphor's stroke width on its 256 grid, per weight. */
export const PHOSPHOR_STROKE: Record<IconWeight, number> = {
  thin: 8,
  light: 12,
  regular: 16,
  bold: 24,
  fill: 16,
  duotone: 16,
}
