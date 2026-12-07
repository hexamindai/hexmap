import { describe, expect, it } from "vitest"
import { hexHeight, hexPath } from "./hex-path"

describe("hexPath", () => {
  it("draws six rounded corners, closed", () => {
    const d = hexPath(50, 50, 80, 92, 8)
    expect(d.startsWith("M")).toBe(true)
    expect(d.endsWith("Z")).toBe(true)
    expect(d.match(/Q/g)).toHaveLength(6)
  })
  it("stays inside its box", () => {
    const nums = hexPath(50, 50, 80, 92, 8)
      .match(/-?\d+(\.\d+)?/g)!
      .map(Number)
    const xs = nums.filter((_, i) => i % 2 === 0)
    const ys = nums.filter((_, i) => i % 2 === 1)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(10)
    expect(Math.max(...xs)).toBeLessThanOrEqual(90)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(4)
    expect(Math.max(...ys)).toBeLessThanOrEqual(96)
  })
  it("a regular hexagon is 2/√3 as tall as it is wide", () => {
    expect(hexHeight(86.6)).toBeCloseTo(100, 0)
  })
})
