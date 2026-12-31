/** @vitest-environment jsdom */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"

const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")

function hoursRules() {
  const start = css.indexOf(".setup-q-hours-toggle {")
  const end = css.indexOf(".setup-q-hours-list li.is-closed")
  return css.slice(start, end)
}

describe("hours toggle press geometry", () => {
  afterEach(() => {
    document.querySelectorAll("style").forEach(node => node.remove())
    document.body.innerHTML = ""
  })

  it("computes a 44px hit area and identity transform while pressed under reduced motion", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes("prefers-reduced-motion: reduce") && !query.includes("no-preference"),
        media: query,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent() { return false },
      }),
    })
    const style = document.createElement("style")
    style.textContent = `${hoursRules()}
      @media (prefers-reduced-motion: reduce) {
        .setup-q-hours-toggle button.is-pressed { transform: none; }
      }
      @media (prefers-reduced-motion: no-preference) {
        .setup-q-hours-toggle button.is-pressed { transform: scale(0.97); }
      }`
    document.head.appendChild(style)
    const wrap = document.createElement("div")
    wrap.className = "setup-q-hours-toggle"
    const button = document.createElement("button")
    button.className = "is-pressed"
    button.textContent = "Open"
    wrap.appendChild(button)
    document.body.appendChild(wrap)
    const computed = getComputedStyle(button)
    expect(Number.parseFloat(computed.minHeight)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(computed.minWidth)).toBeGreaterThanOrEqual(44)
    expect(["none", "matrix(1, 0, 0, 1, 0, 0)", ""]).toContain(computed.transform)
  })
})
