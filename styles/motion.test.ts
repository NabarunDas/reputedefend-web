import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const motion = readFileSync(new URL("./motion.css", import.meta.url), "utf8")
const marketingLayout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8")

describe("shared motion contract", () => {
  it("keeps durations inside 120–220ms and disables motion when reduced", () => {
    expect(motion).toContain("--motion-fast: 140ms")
    expect(motion).toContain("--motion-base: 180ms")
    expect(motion).toContain("--motion-slow: 220ms")
    expect(motion).toContain("--motion-ease: cubic-bezier(0.2, 0.7, 0.2, 1)")
    expect(motion).toContain("@media (prefers-reduced-motion: reduce)")
    expect(motion).toContain("--motion-fast: 0.01ms")
    expect(motion).toContain("@keyframes motion-menu-in")
    expect(motion).toContain("@keyframes motion-button-progress")
    expect(motion).toContain("@keyframes motion-skeleton-pulse")
    expect(motion).toContain('form[aria-busy="true"] button[type="submit"]')
    expect(motion).toContain(".connectivity-notice")
    expect(motion).not.toContain("cursor:")
  })

  it("is loaded by the marketing layout before app globals", () => {
    expect(marketingLayout).toContain('import "../styles/motion.css"')
    expect(marketingLayout.indexOf('import "../styles/motion.css"')).toBeLessThan(
      marketingLayout.indexOf('import "./globals.css"'),
    )
  })
})
