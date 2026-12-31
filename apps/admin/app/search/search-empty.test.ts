import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8")
const workspace = readFileSync(new URL("./search-workspace.ts", import.meta.url), "utf8")

describe("admin search empty and incomplete sources", () => {
  it("echoes the query, offers a reset, and does not claim a complete miss when a source failed", () => {
    expect(page).toContain("No matching records for")
    expect(page).toContain("Clear search")
    expect(page).toContain("Try a business or customer name")
    expect(page).toContain("Some search sources could not be read")
    expect(page).toContain("None of the search sources could be read")
    expect(page).toContain("This is not a complete search result")
    expect(page).toContain("Try search again")
    expect(page).toContain("in the sources that were searched")
    expect(page).toContain("setupServiceLabel(item)")
    expect(workspace).toContain("sourcesUnavailable")
    expect(workspace).toContain("allSourcesUnavailable")
    expect(workspace).toContain("completeMiss")
    expect(page).not.toContain("No matching records in the allowed fields.")
  })
})
