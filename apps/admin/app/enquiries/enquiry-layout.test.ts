import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

function mediaBodies(css: string, query: string): string[] {
  const needle = `@media (${query}) {`
  const bodies: string[] = []
  let from = 0
  while (from < css.length) {
    const start = css.indexOf(needle, from)
    if (start < 0) break
    let i = start + needle.length
    let depth = 1
    while (i < css.length && depth > 0) {
      if (css[i] === "{") depth += 1
      else if (css[i] === "}") depth -= 1
      i += 1
    }
    bodies.push(css.slice(start + needle.length, i - 1))
    from = i
  }
  return bodies
}

describe("Enquiry presentation layout", () => {
  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8")

  it("restores a single-column enquiry definition list at the 900px breakpoint", () => {
    expect(css).toMatch(/\.enquiry-requirements dl,\s*\.enquiry-facts \{ grid-template-columns: minmax\(11rem, 15rem\) minmax\(0, 1fr\)/)
    const mobile = mediaBodies(css, "max-width: 900px").join("\n")
    expect(mobile).toMatch(/\.enquiry-facts,\s*\.enquiry-requirements dl \{ grid-template-columns: 1fr; \}/)
    expect(mediaBodies(css, "max-width: 640px").join("\n")).not.toMatch(/\.enquiry-facts/)
    expect(mediaBodies(css, "max-width: 800px").join("\n")).not.toMatch(/\.enquiry-facts,\s*\.enquiry-requirements dl/)
  })

  it("wraps long emails, URLs and requirement values instead of overflowing", () => {
    expect(css).toMatch(/\.enquiry-facts dt, \.enquiry-facts dd,\s*\.enquiry-requirements dt, \.enquiry-requirements dd \{[\s\S]*?overflow-wrap: anywhere;/)
  })
})
