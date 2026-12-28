// @vitest-environment jsdom
import React from "react"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import PortalLayout from "../layout"
import { AccountUnavailable, AccountView } from "./account-view"
import type { CustomerAccount } from "@/lib/portal/account/parse"

const nav = vi.hoisted(() => ({ pathname: "/portal/account" }))
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(),
  usePathname: () => nav.pathname, useRouter: () => router }))

const account: CustomerAccount = {
  name: "Alex Customer",
  email: "alex@example.com",
  phone: "+447700900111",
  emailVerified: true,
  phoneVerified: false,
}

afterEach(() => {
  cleanup()
  nav.pathname = "/portal/account"
})

describe("account page", () => {
  it("shows the signed-in customer's contact details and a keyboard sign-out control", async () => {
    render(await PortalLayout({ children: <AccountView account={account} />}))
    expect(screen.getByRole("heading", { level: 1, name: "Account" })).toBeTruthy()
    expect(screen.getByText("Alex Customer")).toBeTruthy()
    expect(screen.getByText("alex@example.com")).toBeTruthy()
    expect(screen.getByText("Verified")).toBeTruthy()
    expect(screen.getByText("+447700900111")).toBeTruthy()
    expect(screen.getByText("Not verified")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Need to update your details?" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "contact@profilerelaunch.com" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    const buttons = screen.getAllByRole("button", { name: "Sign out" })
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) expect(button.tagName).toBe("BUTTON")
    expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByText(/Sign-in uses a one-time code, not a password/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/does not change your password/)
    expect(document.querySelector("input, textarea, select")).toBeNull()
    expect(document.body.textContent).not.toMatch(/customer id|auth user|record version|portal actor|verification row/i)
  })

  it("omits phone when the customer has none", async () => {
    render(<AccountView account={{ ...account, phone: null, phoneVerified: false }} />)
    expect(screen.queryByText("Phone")).toBeNull()
    expect(screen.queryByText("Phone verification")).toBeNull()
    expect(screen.getByText("Verified")).toBeTruthy()
  })

  it("uses the shared account page design for ProfileRelaunch and Telloya", () => {
    const recovery = render(<AccountView account={account} />)
    expect(recovery.container.querySelector(".account-page")).toBeTruthy()
    expect(recovery.container.querySelector(".account-facts")).toBeTruthy()
    expect(recovery.container.querySelector(".account-help")).toBeTruthy()
    expect(recovery.container.querySelector(".status-badge")).toBeTruthy()
    expect(recovery.container.innerHTML).not.toMatch(/transaction_module|styles_page|styles_profile/)
    const OUT = "/opt/cursor/artifacts/profilerelaunch-consolidated"
    mkdirSync(OUT, { recursive: true })
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    writeFileSync(`${OUT}/account-390.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>account — 390px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:390px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
    writeFileSync(`${OUT}/account-1440.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>account — 1440px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:1440px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
    recovery.unmount()
    render(<AccountView account={account} product="telloya" />)
    expect(document.querySelector(".account-page")).toBeTruthy()
    expect(document.querySelector(".account-facts")).toBeTruthy()
  })

  it("uses Telloya copy when the account is opened from the Telloya workspace", async () => {
    render(<AccountView account={account} product="telloya" />)
    expect(screen.getByText("These are the contact details on your Telloya account.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.queryByText("These are the contact details on your ProfileRelaunch account.")).toBeNull()
    expect(screen.queryByRole("link", { name: "Contact ProfileRelaunch" })).toBeNull()
    const OUT = "/opt/cursor/artifacts/profilerelaunch-consolidated"
    mkdirSync(OUT, { recursive: true })
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    writeFileSync(`${OUT}/telloya-account-390.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>telloya-account — 390px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:390px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
    writeFileSync(`${OUT}/telloya-account-1440.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>telloya-account — 1440px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:1440px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
  })

  it("shows a load failure without inventing an empty profile", async () => {
    render(<AccountUnavailable />)
    expect(screen.getByRole("heading", { name: "We couldn't load your account" })).toBeTruthy()
    expect(screen.queryByText("Alex Customer")).toBeNull()
  })
})
