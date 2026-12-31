import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8")
const layout = readFileSync(new URL("../../app/layout.tsx", import.meta.url), "utf8")
const loading = readFileSync(new URL("../../app/portal/loading.tsx", import.meta.url), "utf8")

describe("customer premium motion", () => {
  it("imports the shared motion contract", () => {
    expect(layout).toContain('import "../../../styles/motion.css"')
  })

  it("glides the hours toggle thumb and squashes only the pressed control", () => {
    expect(css).toContain(".setup-q-hours-toggle::before")
    expect(css).toContain(".setup-q-hours-toggle:has(button:last-of-type.is-active)::before")
    expect(css).toContain("transform: translateX(calc(100% + 0.25rem))")
    expect(css).toContain(".setup-q-hours-toggle button:active:not(:disabled)")
    expect(css).toContain("transform: scale(0.97)")
    expect(css).toContain("min-height: 44px")
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.setup-q-hours-toggle button:active:not\(:disabled\) \{\s*transform: scale\(0\.97\);/)
    const reduce = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"))
    const reduceBlock = reduce.slice(0, reduce.indexOf("@media (prefers-reduced-motion: no-preference)"))
    expect(reduceBlock).not.toContain(".setup-q-hours-toggle")
    expect(css).not.toContain(".setup-q-hours-toggle button:active:not(:disabled) { transform: none; }")
  })

  it("opens account and product menus from the top-right anchor", () => {
    expect(css).toContain(".products-account-menu")
    expect(css).toContain("transform-origin: top right")
    expect(css).toContain("animation: motion-menu-in var(--motion-base) var(--motion-ease)")
    expect(css).toContain(".portal-switch-menu")
    expect(css).toContain(".portal-more-menu.is-open")
  })

  it("keeps portal loading placeholders stable and announced", () => {
    expect(loading).toContain("portal-content-pending")
    expect(loading).toContain("Loading this page…")
    expect(css).toContain(".portal-content-pending::before")
    expect(css).toContain(".state-loading")
    expect(css).toContain("min-height: 10rem")
    expect(css).toContain("animation: motion-skeleton-pulse 1.6s ease-in-out infinite")
  })

  it("announces a checking-session overlay without revealing private content", () => {
    expect(css).toContain(".portal-session-checking")
    expect(css).not.toContain('content: "Checking your session')
  })
})
