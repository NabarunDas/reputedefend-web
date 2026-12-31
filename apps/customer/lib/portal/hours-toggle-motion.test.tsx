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

describe("hours toggle source geometry", () => {
  afterEach(() => {
    document.querySelectorAll("style").forEach(node => node.remove())
    document.body.innerHTML = ""
  })

  it("keeps a 44px hit area in source CSS and does not squash under the reduce-motion cascade", () => {
    expect(hoursRules()).toContain("min-height: 44px")
    expect(hoursRules()).toContain("min-width: 44px")
    expect(hoursRules()).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.setup-q-hours-toggle button:active:not\(:disabled\) \{\s*transform: scale\(0\.97\);/)
    const reduce = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"))
    const reduceBlock = reduce.slice(0, reduce.indexOf("@media (prefers-reduced-motion: no-preference)"))
    expect(reduceBlock).not.toContain(".setup-q-hours-toggle")
    const style = document.createElement("style")
    style.textContent = hoursRules()
    document.head.appendChild(style)
    const wrap = document.createElement("div")
    wrap.className = "setup-q-hours-toggle"
    const button = document.createElement("button")
    button.textContent = "Open"
    wrap.appendChild(button)
    document.body.appendChild(wrap)
    const computed = getComputedStyle(button)
    expect(Number.parseFloat(computed.minHeight)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(computed.minWidth)).toBeGreaterThanOrEqual(44)
  })
})
