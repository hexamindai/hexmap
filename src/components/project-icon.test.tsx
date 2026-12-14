import { describe, it, expect } from "vitest"
import { render } from "@testing-library/react"
import { ProjectAddIcon, ProjectIcon } from "./project-icon"

describe("ProjectAddIcon", () => {
  it("draws the hexagon and a plus in the outline weights, Bold at 14 px and under", () => {
    const { container } = render(<ProjectAddIcon size={14} />)
    const paths = container.querySelectorAll("path")
    expect(paths).toHaveLength(2) // outline + plus
    expect(paths[1]!.getAttribute("d")).toBe("M88 128H168M128 88V168")
    expect(paths[1]!.getAttribute("stroke-width")).toBe("24")
  })

  it("cuts the plus out of a solid hexagon when filled, with a mask id of its own", () => {
    const { container } = render(
      <>
        <ProjectAddIcon size={20} weight="fill" />
        <ProjectAddIcon size={20} weight="fill" />
      </>,
    )
    const masks = [...container.querySelectorAll("mask")].map((m) => m.id)
    expect(masks).toHaveLength(2)
    expect(new Set(masks).size).toBe(2)
    const hex = container.querySelector("svg > g > path")!
    expect(hex.getAttribute("mask")).toBe(`url(#${masks[0]})`)
    // (the cut is half again as thick as the stroke: still visible at 15 px)
    expect(container.querySelector("mask path")!.getAttribute("stroke-width")).toBe("24")
  })
})

describe("ProjectIcon", () => {
  it("shares the hexagon: the same outline as the add icon, a dot at its centre", () => {
    const a = render(<ProjectIcon size={18} />).container
    const b = render(<ProjectAddIcon size={18} />).container
    expect(a.querySelector("path")!.getAttribute("d")).toBe(
      b.querySelector("path")!.getAttribute("d"),
    )
    expect(a.querySelector("circle")).not.toBeNull()
    expect(b.querySelector("circle")).toBeNull()
  })
})
