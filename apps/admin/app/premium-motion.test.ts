import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8")
const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8")

describe("admin premium motion", () => {
  it("imports the shared motion contract", () => {
    expect(layout).toContain('import "../../../styles/motion.css"')
  })

  it("expands desktop search on focus without changing the compact rest width", () => {
    expect(css).toMatch(/@media \(min-width: 481px\) \{[\s\S]*\.header-search \{ flex: 0 1 12rem; width: 12rem; max-width: 12rem; \}/)
    expect(css).toContain("@media (min-width: 1024px) and (hover: hover) and (pointer: fine)")
    expect(css).toContain(".header-search:is(:hover, :focus-within)")
    expect(css).toContain("width: min(20rem, 100%)")
    expect(css).toContain("max-width: 20rem")
    expect(css).toMatch(/@media \(min-width: 1024px\) \{[\s\S]*\.header-crumbs ol \{ flex-wrap: nowrap; overflow: hidden; \}/)
    expect(css).toMatch(/@media \(max-width: 480px\) \{[\s\S]*\.header-search \{ flex: 1 1 100%; width: 100%; max-width: none; \}/)
  })

  it("glides section and record tabs and respects reduced motion", () => {
    expect(css).toContain("transition: background-color var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease), border-color var(--motion-fast) var(--motion-ease)")
    expect(css).toContain("@media (prefers-reduced-motion: reduce)")
    expect(css).toContain("animation: none !important")
    expect(css).toContain("transition: none !important")
  })

  it("keeps admin route loading placeholders on the workspace page", () => {
    expect(css).toContain(".admin-loading-skeleton")
    expect(css).toContain("animation: motion-skeleton-pulse 1.6s ease-in-out infinite")
  })
})
