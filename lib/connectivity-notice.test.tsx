/** @vitest-environment jsdom */
import React from "react"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { ConnectivityNotice } from "./connectivity-notice"

afterEach(() => {
  cleanup()
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true })
})

describe("ConnectivityNotice", () => {
  it("stays silent while the browser reports online", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true })
    const { container } = render(<ConnectivityNotice />)
    expect(screen.queryByRole("status")).toBeNull()
    expect(container.querySelector(".connectivity-notice")?.classList.contains("is-clear")).toBe(true)
  })

  it("announces a non-blocking offline hint and clears it on reconnect", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false })
    render(<ConnectivityNotice />)
    expect(screen.getByRole("status").textContent).toBe("You’re offline. Check your connection and try again.")
    act(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: true })
      window.dispatchEvent(new Event("online"))
    })
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("mounts inside authorised mains and occupies no layout while checking, held, or online", () => {
    const chrome = readFileSync(join(process.cwd(), "apps/customer/app/portal/portal-chrome.tsx"), "utf8")
    const admin = readFileSync(join(process.cwd(), "apps/admin/app/admin-shell.tsx"), "utf8")
    const css = readFileSync(join(process.cwd(), "apps/customer/app/globals.css"), "utf8")
    const adminCss = readFileSync(join(process.cwd(), "apps/admin/app/globals.css"), "utf8")
    const motion = readFileSync(join(process.cwd(), "styles/motion.css"), "utf8")
    expect(chrome).toMatch(/className="portal-private telloya-app-main"[\s\S]*<ConnectivityNotice \/>/)
    expect(chrome).toMatch(/className="portal-private"[\s\S]*<ConnectivityNotice \/>/)
    expect(chrome).not.toContain("{visualFixture ? null : <ConnectivityNotice />}")
    expect(chrome).toContain("{visualFixture ? null : <PortalIdleGuard />}")
    expect(admin).toMatch(/className="login-main"[\s\S]*<ConnectivityNotice \/>/)
    expect(admin).toMatch(/className="admin-main"[\s\S]*<ConnectivityNotice \/>/)
    expect(adminCss).toContain(".login-main {")
    expect(adminCss).toContain("flex-direction: column")
    expect(adminCss).toContain(".login-main > .connectivity-notice")
    expect(css).toContain('html[data-portal-session="checking"] .connectivity-notice')
    expect(css).toContain('html[data-portal-session="held"] .connectivity-notice')
    expect(css).toMatch(/html\[data-portal-session="checking"\] \.connectivity-notice,\s*html\[data-portal-session="held"\] \.connectivity-notice \{\s*display: none;/)
    expect(motion).toContain(".connectivity-notice.is-clear")
    expect(motion).toContain("display: none")
  })
})
