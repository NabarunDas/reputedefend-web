import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("./homepage.module.css", import.meta.url), "utf8")
const page = readFileSync(new URL("./homepage.tsx", import.meta.url), "utf8")
const resources = readFileSync(new URL("../app/resources/resources.module.css", import.meta.url), "utf8")

describe("profile relaunch premium motion", () => {
  it("keeps magnetic travel on the inner homepage CTA label", () => {
    expect(page).toContain("styles.ctaMagnet")
    expect(css).toContain(".ctaMagnet")
    expect(css).toContain("@media (hover: hover) and (pointer: fine)")
    expect(css).toContain(".home .primaryButton:hover .ctaMagnet { transform: translateY(-2px); }")
    expect(css).not.toMatch(/\.home \.primaryButton:hover \{[^}]*transform: translateY\(-2px\)/)
  })

  it("tilts the decorative case visual only for fine hover pointers", () => {
    expect(css).toContain(".caseVisual:hover { transform: rotate(-0.4deg); }")
    expect(css).toContain(".home .primaryButton:hover .ctaMagnet { transform: none !important; }")
    expect(css).toContain(".caseVisual:hover { transform: none !important; }")
  })

  it("glides resource filter chips with the shared duration tokens", () => {
    expect(resources).toContain("transition: background-color var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease), border-color var(--motion-fast) var(--motion-ease)")
  })
})
