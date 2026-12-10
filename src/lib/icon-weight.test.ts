import { describe, expect, it } from "vitest"
import { shownWeight } from "./icon-weight"

describe("shownWeight", () => {
  it("draws Regular as Bold at 14 px and under", () => {
    expect(shownWeight("regular", 14)).toBe("bold")
    expect(shownWeight("regular", 12)).toBe("bold")
    expect(shownWeight("regular", 16)).toBe("regular")
  })
  it("keeps every other weight, and sizes given as strings", () => {
    expect(shownWeight("fill", 12)).toBe("fill")
    expect(shownWeight("light", 12)).toBe("light")
    expect(shownWeight("regular", "1em")).toBe("regular")
  })
})
