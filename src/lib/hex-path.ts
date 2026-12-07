// hexmap's project shape: a pointy-top hexagon with rounded corners, as an SVG path. Pure.

/** A rounded pointy-top hexagon centred on (cx, cy), `w` wide and `h` tall, corners of radius `r`. */
export function hexPath(cx: number, cy: number, w: number, h: number, r: number): string {
  const v: [number, number][] = [
    [cx, cy - h / 2],
    [cx + w / 2, cy - h / 4],
    [cx + w / 2, cy + h / 4],
    [cx, cy + h / 2],
    [cx - w / 2, cy + h / 4],
    [cx - w / 2, cy - h / 4],
  ]
  const f = (n: number) => String(Math.round(n * 10) / 10)
  const toward = (a: [number, number], b: [number, number], d: number): [number, number] => {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    return [a[0] + (dx / len) * d, a[1] + (dy / len) * d]
  }
  const parts = v.map((p, i) => {
    const [ax, ay] = toward(p, v[(i + 5) % 6]!, r)
    const [bx, by] = toward(p, v[(i + 1) % 6]!, r)
    return `${i === 0 ? "M" : "L"}${f(ax)} ${f(ay)} Q${f(p[0])} ${f(p[1])} ${f(bx)} ${f(by)}`
  })
  return `${parts.join(" ")} Z`
}

/** Height of a regular pointy-top hexagon `w` wide. */
export const hexHeight = (w: number) => (w * 2) / Math.sqrt(3)
