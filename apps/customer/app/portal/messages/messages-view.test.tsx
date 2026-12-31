// @vitest-environment jsdom
import React from "react"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import PortalLayout from "../layout"
import { MessagesUnavailable, MessagesView, MessageView } from "./messages-view"
import { evidenceButtonLabel, evidenceButtonSentence } from "../../../../../lib/email/evidence-request"
import { messagesReturnStorageKey } from "@/lib/portal/messages/present"
import type { CustomerMessageDetail, CustomerMessagePage, CustomerMessageThread } from "@/lib/portal/messages/parse"

const nav = vi.hoisted(() => ({ pathname: "/portal/messages", search: "" }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => nav.pathname, useRouter: () => ({ push: vi.fn() }) }))

const selector = `mc-${"ab".repeat(32)}`
const secondSelector = `mc-${"cd".repeat(32)}`
const portalContext = "a".repeat(32)
const otherContext = "b".repeat(32)
const at = "2026-09-04T12:00:00Z"
const longSubject = `Subject${"A".repeat(80)}`

function thread(overrides: Partial<CustomerMessageThread> = {}): CustomerMessageThread {
  return {
    selector,
    subject: longSubject,
    caseReference: "PR-26-ABCDEF",
    businessName: "Harbour Bakery",
    locationName: "High Street",
    activityAt: at,
    state: "Open conversation",
    preview: "Plain update for you.",
    actionStatus: null,
    ...overrides,
  }
}

function page(threads: CustomerMessageThread[], next: CustomerMessagePage["nextCursor"] = null): CustomerMessagePage {
  return { threads, complete: next === null, nextCursor: next }
}

afterEach(() => {
  cleanup()
  nav.pathname = "/portal/messages"
  nav.search = ""
  sessionStorage.clear()
  window.location.hash = ""
  window.history.replaceState(null, "", "/portal/messages")
})

describe("messages page", () => {
  it("gives the case accordion a neutral hover without restyling primary buttons", async () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    expect(css).toMatch(/button:hover:not\(:disabled\) \{\s*background: var\(--green-dark\);\s*transform: translateY\(-1px\);\s*box-shadow: var\(--shadow-button\);\s*\}/)
    const rest = css.match(/button\.message-group-toggle \{[^}]+\}/)?.[0] ?? ""
    expect(rest).toContain("background: var(--surface)")
    expect(rest).toContain("color: var(--ink)")
    expect(rest).toContain("border-radius: var(--radius-md)")
    expect(rest).toContain("box-shadow: none")
    expect(rest).toContain("transform: none")
    const hover = css.match(/button\.message-group-toggle:hover:not\(:disabled\) \{[^}]+\}/)?.[0] ?? ""
    expect(hover).toContain("background: var(--paper)")
    expect(hover).toContain("color: var(--ink)")
    expect(hover).toContain("box-shadow: none")
    expect(hover).toContain("transform: none")
    expect(hover).not.toMatch(/green|translateY|shadow-button/)
    expect(css).toContain("button.message-group-toggle:focus-visible")
    expect(css).toContain("button.message-group-toggle .message-group-title")
    expect(css).toContain("button.message-group-toggle .message-group-business")
    expect(css).toContain("button.message-group-toggle .message-group-meta")
  })

  it("lists one expanded case without repeating the case on the message row", async () => {
    render(await PortalLayout({ children: <MessagesView portalContext={portalContext} page={page([thread()])} earlier={false} />}))
    expect(screen.getByRole("heading", { level: 1, name: "Messages" })).toBeTruthy()
    const group = screen.getByRole("button", { name: /Case PR-26-ABCDEF/ })
    expect(group).toHaveAttribute("aria-expanded", "true")
    expect(group).toHaveAttribute("type", "button")
    expect(group).toHaveTextContent("Harbour Bakery")
    expect(group).toHaveTextContent("1 message")
    expect(group).not.toHaveTextContent("on this page")
    expect(group).toHaveTextContent("4 Sept 2026, 13:00")
    const row = screen.getByRole("link", { name: new RegExp(longSubject) })
    expect(row).toHaveAttribute("href", `/portal/messages/${selector}`)
    expect(row).toHaveTextContent("View message")
    expect(row.querySelector(".message-chevron")).toBeTruthy()
    expect(row.querySelector("a, button")).toBeNull()
    expect(row).not.toHaveTextContent("Open conversation")
    expect(row).not.toHaveTextContent("Case PR-26-ABCDEF")
    expect(row).not.toHaveTextContent("Harbour Bakery")
    expect(row).not.toHaveTextContent("Plain update for you.")
    expect(row).toHaveTextContent("4 Sept 2026, 13:00")
    expect(screen.queryByText("Plain update for you.")).toBeNull()
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("aria-current", "page")
    expect(screen.queryByText(/email you sent/i)).toBeNull()
    expect(screen.queryByText(/This page does not send messages/)).toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.queryByRole("button", { name: /reply|send/i })).toBeNull()
    expect(document.body.innerHTML).not.toContain("dangerouslySetInnerHTML")
    group.focus()
    expect(group).toHaveFocus()
    fireEvent.click(group)
    expect(group).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByRole("link", { name: new RegExp(longSubject) })).toBeNull()
    fireEvent.click(group)
    expect(screen.getByRole("link", { name: new RegExp(longSubject) })).toBeTruthy()
  })

  it("opens the latest case and keeps another case collapsed until it is chosen", async () => {
    render(<MessagesView portalContext={portalContext} page={page([
      thread({ activityAt: "2026-09-06T12:00:00Z", caseReference: "PR-26-ABCDEF", subject: "Latest update" }),
      thread({
        selector: secondSelector,
        activityAt: "2026-09-01T12:00:00Z",
        caseReference: "RV-26-ZYXWVU",
        businessName: "North Cafe",
        subject: "Older case update",
        preview: "Do not show this excerpt.",
      }),
    ])} earlier={false} />)
    const latest = screen.getByRole("button", { name: /Case PR-26-ABCDEF/ })
    const older = screen.getByRole("button", { name: /Case RV-26-ZYXWVU/ })
    expect(latest.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(latest).toHaveAttribute("aria-expanded", "true")
    expect(older).toHaveAttribute("aria-expanded", "false")
    expect(older).toHaveTextContent("North Cafe")
    expect(older).toHaveTextContent("1 message")
    expect(screen.getByRole("link", { name: /Latest update/ })).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Older case update/ })).toBeNull()
    expect(screen.queryByText("Do not show this excerpt.")).toBeNull()
    fireEvent.click(older)
    expect(older).toHaveAttribute("aria-expanded", "true")
    expect(latest).toHaveAttribute("aria-expanded", "true")
    const olderRow = screen.getByRole("link", { name: /Older case update/ })
    expect(olderRow).toHaveAttribute("href", `/portal/messages/${secondSelector}`)
    expect(olderRow).not.toHaveTextContent("North Cafe")
    expect(olderRow).not.toHaveTextContent("RV-26-ZYXWVU")
  })

  it("opens the case named in the return hash and leaves the latest case collapsed", async () => {
    window.location.hash = "#case-RV-26-ZYXWVU"
    render(<MessagesView portalContext={portalContext} page={page([
      thread({ activityAt: "2026-09-06T12:00:00Z", subject: "Latest update" }),
      thread({
        selector: secondSelector,
        activityAt: "2026-09-01T12:00:00Z",
        caseReference: "RV-26-ZYXWVU",
        businessName: "North Cafe",
        subject: "Older case update",
      }),
    ])} earlier={false} />)
    expect(screen.getByRole("button", { name: /Case RV-26-ZYXWVU/ })).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByRole("button", { name: /Case PR-26-ABCDEF/ })).toHaveAttribute("aria-expanded", "false")
    expect(screen.getByRole("link", { name: /Older case update/ })).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Latest update/ })).toBeNull()
  })

  it("keeps messages without a case in a separate group and omits a missing business name", async () => {
    render(<MessagesView portalContext={portalContext} page={page([
      thread({
        selector: `mm-${"ef".repeat(32)}`,
        activityAt: "2026-09-06T12:00:00Z",
        caseReference: null,
        businessName: null,
        locationName: null,
        subject: "Account note",
      }),
      thread({ businessName: null, subject: "Case note" }),
    ])} earlier={false} />)
    expect(screen.getByRole("button", { name: /Other messages/ })).toHaveAttribute("aria-expanded", "true")
    const caseGroup = screen.getByRole("button", { name: /Case PR-26-ABCDEF/ })
    expect(caseGroup).not.toHaveTextContent("Harbour Bakery")
    expect(caseGroup).toHaveTextContent("1 message")
    expect(screen.getByRole("link", { name: /Account note/ })).not.toHaveTextContent("ProfileRelaunch")
  })

  it("uses the empty state only when the read succeeded and there is nothing to show", async () => {
    render(<MessagesView portalContext={portalContext} page={page([])} earlier={false} />)
    expect(screen.getByText("You don't have any messages yet.")).toBeTruthy()
    expect(screen.getByText("Case updates and document requests will appear here.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Contact support" })).toHaveAttribute("href", "https://profilerelaunch.com/contact")
    expect(screen.queryByText(portalContext)).toBeNull()
    expect(screen.queryByText("We couldn't load your messages")).toBeNull()
  })

  it("uses Telloya empty copy without inventing a case inbox", async () => {
    nav.search = "product=telloya"
    render(<MessagesView portalContext={portalContext} page={page([])} earlier={false} />)
    expect(screen.getByText("You don't have any messages yet.")).toBeTruthy()
    expect(screen.getByText("Telloya updates and support replies will appear here.")).toBeTruthy()
    expect(screen.queryByText("Case updates and document requests will appear here.")).toBeNull()
  })

  it("says when an earlier page is empty and when the current page is not the whole history", async () => {
    const { rerender } = render(<MessagesView portalContext={portalContext} page={page([])} earlier />)
    expect(screen.getByText("No earlier messages.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Back to messages" })).toHaveAttribute("href", "/portal/messages")
    const next = { activityAt: at, selector }
    rerender(<MessagesView portalContext={portalContext} page={{ threads: [thread(), thread({ selector: secondSelector, subject: "Second update" })], complete: false, nextCursor: next }} earlier={false} />)
    expect(screen.getByRole("button", { name: /Case PR-26-ABCDEF/ })).toHaveTextContent("2 messages on this page")
    expect(screen.getByText("Older messages are not shown on this page.")).toBeTruthy()
    expect(screen.getByText("Counts are for the messages on this page.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Earlier messages" }).getAttribute("href")).toContain(`selector=${selector}`)
  })

  it("shows a read failure instead of an empty inbox", async () => {
    render(<MessagesUnavailable />)
    expect(screen.getByRole("heading", { name: "We couldn't load your messages" })).toBeTruthy()
    expect(screen.queryByText("You don't have any messages yet.")).toBeNull()
  })

  it("remembers the list page when a message row is opened", async () => {
    render(<MessagesView portalContext={portalContext} page={page([thread()])} earlier={false} />)
    const row = screen.getByRole("link", { name: new RegExp(longSubject) })
    row.addEventListener("click", event => event.preventDefault())
    fireEvent.click(row)
    const key = messagesReturnStorageKey(portalContext, selector)
    expect(key).toBeTruthy()
    expect(sessionStorage.getItem(key!)).toBe("/portal/messages#case-PR-26-ABCDEF")
    expect(sessionStorage.getItem("pr-messages-return")).toBeNull()
  })

  it("renders message text as text, including markup, and does not claim the thread was read", async () => {
    const detail: CustomerMessageDetail = {
      ...thread({ state: "Previous conversation" }),
      complete: false,
      entries: [
        {
          role: "ProfileRelaunch",
          at,
          subject: "About your case",
          body: "Hello <strong>there</strong>",
          delivery: "Accepted by the email provider. Delivery is not confirmed.",
        },
        {
          role: "From your verified email address",
          at: "2026-09-05T12:00:00Z",
          subject: null,
          body: "Thanks, this is my reply.",
          delivery: null,
        },
      ],
    }
    render(<MessageView portalContext={portalContext} thread={detail} />)
    expect(screen.getByRole("heading", { level: 1, name: longSubject })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Back to messages" })).toHaveAttribute("href", "/portal/messages#case-PR-26-ABCDEF")
    expect(screen.getByText("Previous conversation")).toBeTruthy()
    expect(screen.getByText("Hello <strong>there</strong>")).toBeTruthy()
    expect(document.querySelector("strong")).toBeNull()
    expect(screen.getByText("Accepted by the email provider. Delivery is not confirmed.")).toBeTruthy()
    expect(screen.queryByText("Delivered by email")).toBeNull()
    expect(screen.getByRole("heading", { level: 2, name: "From your verified email address" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "You" })).toBeNull()
    expect(screen.getByText("Thanks, this is my reply.")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/authenticated sender|confirmed sender|confirmed customer|verified sender|sent by you|MATCHES_VERIFIED_CONTACT/i)
    expect(screen.getByText("To reply, use the email ProfileRelaunch sent you.")).toBeTruthy()
    expect(screen.getByText("Earlier messages in this conversation are not shown here.")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\b(read|seen|opened)\b/i)
  })

  it("keeps the stored subject and body on the message page", async () => {
    const stored = "Payment received for your ProfileRelaunch Guided Relaunch — PR-26-GHNLB9 — SO-26-GHHRGY"
    const requested = "Payment requested for your ProfileRelaunch Guided Relaunch — PR-26-GHNLB9 — SO-26-GHHRGY"
    const payments = "https://customer.profilerelaunch.com/portal/cases/PR-26-GHNLB9/payments"
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({ subject: stored, state: "Message from ProfileRelaunch" }),
      complete: true,
      entries: [{
        role: "ProfileRelaunch",
        at,
        subject: stored,
        body: `We recorded your payment of £99.00.\n\nThis message is the full stored text.\n\n${payments}`,
        delivery: "Delivered by email",
      }],
    }} />)
    expect(screen.getByRole("heading", { level: 1, name: "Payment received" })).toBeTruthy()
    expect(screen.getByText(stored)).toBeTruthy()
    expect(screen.getAllByText(/We recorded your payment of £99\.00/).length).toBeGreaterThan(0)
    expect(screen.getAllByText("This message is the full stored text.").length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "Open payments for this case" })).toHaveAttribute("href", payments)
    expect(screen.getByText("Delivered by email")).toBeTruthy()
    expect(screen.getByText("4 Sept 2026, 13:00")).toBeTruthy()
    expect(screen.queryByRole("textbox")).toBeNull()
    cleanup()
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({ subject: requested, state: "Message from ProfileRelaunch" }),
      complete: true,
      entries: [{ role: "ProfileRelaunch", at, subject: requested, body: "A payment is requested.", delivery: null }],
    }} />)
    expect(screen.getByRole("heading", { level: 1, name: "Your payment link" })).toBeTruthy()
    expect(screen.getByText(requested)).toBeTruthy()
    expect(screen.queryByText(stored)).toBeNull()
    expect(screen.queryByText("Delivered by email")).toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
  })

  it("returns to the list page that opened the message", async () => {
    const stored = `/portal/messages?before=${at}&selector=${selector}#case-PR-26-ABCDEF`
    const key = messagesReturnStorageKey(portalContext, selector)
    sessionStorage.setItem(key!, stored)
    render(<MessageView portalContext={portalContext} thread={{
      ...thread(),
      complete: true,
      entries: [{ role: "ProfileRelaunch", at, subject: null, body: "Hello.", delivery: null }],
    }} />)
    expect(screen.getByRole("link", { name: "Back to messages" })).toHaveAttribute("href", stored)
  })

  it("keeps page two and the opened case, and does not reuse that destination for another message", async () => {
    window.history.replaceState(null, "", `/portal/messages?before=${at}&selector=${selector}`)
    render(<MessagesView portalContext={portalContext} page={page([
      thread({ activityAt: "2026-09-06T12:00:00Z", subject: "Latest update" }),
      thread({
        selector: secondSelector,
        activityAt: "2026-09-01T12:00:00Z",
        caseReference: "RV-26-ZYXWVU",
        businessName: "North Cafe",
        subject: "Older case update",
      }),
    ])} earlier />)
    fireEvent.click(screen.getByRole("button", { name: /Case RV-26-ZYXWVU/ }))
    const older = screen.getByRole("link", { name: /Older case update/ })
    older.addEventListener("click", event => event.preventDefault())
    fireEvent.click(older)
    const stored = `/portal/messages?before=${at}&selector=${selector}#case-RV-26-ZYXWVU`
    expect(sessionStorage.getItem(messagesReturnStorageKey(portalContext, secondSelector)!)).toBe(stored)
    expect(sessionStorage.getItem(messagesReturnStorageKey(portalContext, selector)!)).toBeNull()
    cleanup()
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({ selector: secondSelector, caseReference: "RV-26-ZYXWVU", businessName: "North Cafe", subject: "Older case update" }),
      complete: true,
      entries: [{ role: "ProfileRelaunch", at, subject: null, body: "Opened from page two.", delivery: null }],
    }} />)
    expect(screen.getByRole("link", { name: "Back to messages" })).toHaveAttribute("href", stored)
    cleanup()
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({ subject: "Opened directly" }),
      complete: true,
      entries: [{ role: "ProfileRelaunch", at, subject: null, body: "Direct link.", delivery: null }],
    }} />)
    expect(screen.getByRole("link", { name: "Back to messages" })).toHaveAttribute("href", "/portal/messages#case-PR-26-ABCDEF")
  })

  it("does not restore another account's list page or a destination saved before the session ended", async () => {
    const stored = `/portal/messages?before=${at}&selector=${selector}#case-RV-26-ZYXWVU`
    sessionStorage.setItem(messagesReturnStorageKey(otherContext, selector)!, stored)
    sessionStorage.setItem("pr-messages-return", stored)
    const detail = {
      ...thread({ caseReference: "PR-26-ABCDEF", subject: "Direct message" }),
      complete: true,
      entries: [{ role: "ProfileRelaunch" as const, at, subject: null, body: "Hello.", delivery: null }],
    }
    render(<MessageView portalContext={portalContext} thread={detail} />)
    expect(screen.getByRole("link", { name: "Back to messages" })).toHaveAttribute("href", "/portal/messages#case-PR-26-ABCDEF")
    cleanup()
    render(<MessageView portalContext="" thread={detail} />)
    expect(screen.getByRole("link", { name: "Back to messages" })).toHaveAttribute("href", "/portal/messages#case-PR-26-ABCDEF")
    cleanup()
    render(<MessagesView portalContext="" page={page([thread({ subject: "Still signed out" })])} earlier={false} />)
    const row = screen.getByRole("link", { name: /Still signed out/ })
    row.addEventListener("click", event => event.preventDefault())
    fireEvent.click(row)
    expect(sessionStorage.getItem(messagesReturnStorageKey(portalContext, selector)!)).toBeNull()
    expect(sessionStorage.length).toBe(2)
  })

  function messageThread(body: string, role: CustomerMessageDetail["entries"][number]["role"] = "ProfileRelaunch") {
    return {
      ...thread({ subject: "A longer update", state: "Message from ProfileRelaunch" }),
      complete: true,
      entries: [{ role, at, subject: null, body, delivery: null }],
    }
  }

  it("renders bullet paragraphs as a list instead of flattening them", async () => {
    const OUT = "/opt/cursor/artifacts/profilerelaunch-consolidated"
    mkdirSync(OUT, { recursive: true })
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    render(<MessageView portalContext={portalContext} thread={messageThread("Please send:\n\n- Shop licence\n- Suspension notice")} />)
    expect(document.querySelectorAll(".message-list li")).toHaveLength(2)
    expect(screen.getByText("Shop licence")).toBeTruthy()
    expect(screen.getByText("Suspension notice")).toBeTruthy()
    writeFileSync(`${OUT}/customer-message-list-390.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>customer-message-list — 390px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:390px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
    writeFileSync(`${OUT}/customer-message-list-1440.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>customer-message-list — 1440px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:1440px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
  })

  it("shows a secure service action button and keeps the original email expandable", async () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-QATEST/service"
    const body = [
      "Please review and accept the case-management permission for this case.",
      "Review case-management permission",
      service,
      "For your security, please never share passwords, verification codes or sign-in credentials.",
    ].join("\n\n")
    render(<MessageView portalContext={portalContext} thread={messageThread(body)} />)
    expect(screen.getByRole("link", { name: "Open service and permissions" })).toHaveAttribute("href", service)
    expect(screen.getByText("Original email")).toBeTruthy()
    expect(screen.queryByRole("link", { name: service })).toBeNull()
    expect(document.body.innerHTML).not.toContain("dangerouslySetInnerHTML")
  })

  it("shows completion status and View details from the linked completed action, not a closed conversation", async () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/service"
    const body = [
      "Please review and accept the case-management permission for this case.",
      "This operational request is separate from the paid-service agreement accepted with the quotation.",
      service,
    ].join("\n\n")
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({
        selector: `mm-${"ef".repeat(32)}`,
        subject: "ProfileRelaunch — Your case-management permission is ready · Case RV-26-ZEPMNB",
        state: "Message from ProfileRelaunch",
        caseReference: "RV-26-ZEPMNB",
        actionStatus: "complete",
      }),
      complete: true,
      entries: [{ role: "ProfileRelaunch", at, subject: null, body, delivery: "Delivered by email", actionStatus: "complete" }],
    }} />)
    expect(screen.getByText("This action is complete.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute("href", "/portal/cases/RV-26-ZEPMNB/service")
    expect(screen.queryByRole("link", { name: "Open service and permissions" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Open this secure action" })).toBeNull()
    expect(screen.getByRole("link", { name: "View details" }).getAttribute("href")).not.toContain("/quotation")
    expect(screen.getByText("Original email")).toBeTruthy()
    const OUT = "/opt/cursor/artifacts/profilerelaunch-consolidated"
    mkdirSync(OUT, { recursive: true })
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    writeFileSync(`${OUT}/customer-message-complete-390.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>customer-message-complete — 390px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:390px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
  })

  it("does not treat a closed conversation as a completed action", async () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/service"
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({
        state: "Previous conversation",
        caseReference: "RV-26-ZEPMNB",
        actionStatus: null,
      }),
      complete: true,
      entries: [{
        role: "ProfileRelaunch",
        at,
        subject: null,
        body: `Please review this note.\n\n${service}`,
        delivery: "Delivered by email",
      }],
    }} />)
    expect(screen.getByText("Previous conversation")).toBeTruthy()
    expect(screen.queryByText("This action is complete.")).toBeNull()
    expect(screen.getByRole("link", { name: "Open service and permissions" })).toHaveAttribute("href", service)
    expect(screen.queryByRole("link", { name: "View details" })).toBeNull()
  })

  it("keeps pending, declined, expired and cancelled linked actions accurate", async () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/service"
    const body = `Please review and accept the service agreement for this case.\n\n${service}`
    const cases: Array<{ actionStatus: "pending" | "declined" | "expired" | "cancelled"; notice: string | null; label: string }> = [
      { actionStatus: "pending", notice: null, label: "Open service and permissions" },
      { actionStatus: "declined", notice: "You declined this action.", label: "View details" },
      { actionStatus: "expired", notice: "This action has expired.", label: "View details" },
      { actionStatus: "cancelled", notice: "This action was cancelled.", label: "View details" },
    ]
    for (const item of cases) {
      cleanup()
      render(<MessageView portalContext={portalContext} thread={{
        ...thread({
          selector: `mm-${item.actionStatus.padEnd(64, "0")}`,
          subject: "ProfileRelaunch — Your service agreement is ready · Case RV-26-ZEPMNB",
          state: "Message from ProfileRelaunch",
          caseReference: "RV-26-ZEPMNB",
          actionStatus: item.actionStatus,
        }),
        complete: true,
        entries: [{ role: "ProfileRelaunch", at, subject: null, body, delivery: "Delivered by email", actionStatus: item.actionStatus }],
      }} />)
      expect(screen.getByRole("link", { name: item.label })).toHaveAttribute(
        "href",
        item.actionStatus === "pending" ? service : "/portal/cases/RV-26-ZEPMNB/service",
      )
      if (item.notice) expect(screen.getByText(item.notice)).toBeTruthy()
      else expect(screen.queryByText("This action is complete.")).toBeNull()
    }
  })

  it("shows complete View details for a Harbour QA Two agreement message that is not a conversation", async () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/service"
    const overlap = "This operational request is separate from the paid-service agreement accepted with the quotation."
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({
        selector: `mm-${"aa".repeat(32)}`,
        subject: "ProfileRelaunch — Your service agreement is ready · Case RV-26-ZEPMNB",
        state: "Message from ProfileRelaunch",
        caseReference: "RV-26-ZEPMNB",
        actionStatus: "complete",
      }),
      complete: true,
      entries: [{
        role: "ProfileRelaunch",
        at,
        subject: null,
        body: [
          "Please review and accept the operational service agreement for this case.",
          overlap,
          "Review service agreement",
          service,
        ].join("\n\n"),
        delivery: "Delivered by email",
        actionStatus: "complete",
      }],
    }} />)
    expect(screen.getByText("This action is complete.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute("href", "/portal/cases/RV-26-ZEPMNB/service")
    expect(screen.queryByRole("link", { name: "Open service and permissions" })).toBeNull()
    const reading = document.querySelector("article.message-entry > .message-body.message-reading")
    expect(reading?.textContent).toContain(overlap)
    expect(screen.getByRole("link", { name: "View details" }).getAttribute("href")).not.toContain("/quotation")
  })

  it("routes a completed Harbour quotation View details to the case quotation page, not the retired action link", async () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({
        selector: `mm-${"bb".repeat(32)}`,
        subject: "Your quotation is ready — Case RV-26-ZEPMNB",
        state: "Message from ProfileRelaunch",
        caseReference: "RV-26-ZEPMNB",
        actionStatus: "complete",
      }),
      complete: true,
      entries: [{
        role: "ProfileRelaunch",
        at,
        subject: "Your quotation is ready — Case RV-26-ZEPMNB",
        body: [
          "The quotation has already been accepted.",
          "Open the secure link below to review your quotation.",
          "Open this secure action",
          action,
          "Quotation number QT-26-ZEPM01. Valid until 12 January 2026. Your full quotation and service agreement are available through the secure link.",
        ].join("\n\n"),
        delivery: "Delivered by email",
        actionStatus: "complete",
      }],
    }} />)
    expect(screen.getByText("This action is complete.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute("href", "/portal/cases/RV-26-ZEPMNB/quotation")
    expect(screen.queryByRole("link", { name: "Open this secure action" })).toBeNull()
    const reading = document.querySelector("article.message-entry > .message-body.message-reading")
    expect(reading?.textContent).toContain("The quotation has already been accepted.")
    expect(reading?.textContent).toContain("Quotation number QT-26-ZEPM01")
    expect(reading?.textContent).toContain("Valid until 12 January 2026")
    expect(reading?.textContent).not.toContain("Open the secure link below to review your quotation.")
    expect(reading?.textContent).not.toContain("through the secure link")
    expect(screen.queryByRole("link", { name: action })).toBeNull()
    fireEvent.click(screen.getByText("Original email"))
    expect(screen.getByText(action)).toBeTruthy()
    expect(screen.queryByRole("link", { name: action })).toBeNull()
    expect(screen.getAllByRole("link", { name: "View details" })).toHaveLength(1)
    expect(document.querySelectorAll(".message-original a")).toHaveLength(0)
    const OUT = "/opt/cursor/artifacts/profilerelaunch-post-664-qa"
    mkdirSync(OUT, { recursive: true })
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")
    for (const width of [320, 390, 768, 1024, 1440]) {
      writeFileSync(`${OUT}/customer-quotation-complete-${width}.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>customer-quotation-complete — ${width}px</title><style>${css}</style>
<style>html,body{margin:0;background:#f7f8f3}.preview-frame{width:${width}px;margin:0 auto;padding:1.5rem}</style>
</head><body><div class="preview-frame">${document.body.innerHTML}</div></body></html>`)
    }
  })

  it("routes fulfilled, expired and cancelled evidence requests to the case documents page", async () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const body = [
      "Documents requested\n- Shop licence\n- Suspension notice",
      evidenceButtonSentence,
      evidenceButtonLabel,
      action,
    ].join("\n\n")
    const cases: Array<{ actionStatus: "complete" | "expired" | "cancelled"; notice: string }> = [
      { actionStatus: "complete", notice: "This action is complete." },
      { actionStatus: "expired", notice: "This action has expired." },
      { actionStatus: "cancelled", notice: "This action was cancelled." },
    ]
    for (const item of cases) {
      cleanup()
      render(<MessageView portalContext={portalContext} thread={{
        ...thread({
          selector: `mm-${item.actionStatus.padEnd(64, "0")}`,
          subject: "ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB",
          state: "Message from ProfileRelaunch",
          caseReference: "RV-26-ZEPMNB",
          actionStatus: item.actionStatus,
        }),
        complete: true,
        entries: [{
          role: "ProfileRelaunch",
          at,
          subject: "ProfileRelaunch — Documents needed · Case RV-26-ZEPMNB",
          body,
          delivery: "Delivered by email",
          actionStatus: item.actionStatus,
        }],
      }} />)
      expect(screen.getByText(item.notice)).toBeTruthy()
      expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute("href", "/portal/cases/RV-26-ZEPMNB/documents")
      expect(screen.queryByRole("link", { name: "Open this secure action" })).toBeNull()
      const reading = document.querySelector("article.message-entry > .message-body.message-reading")
      expect(reading?.textContent).toContain("Shop licence")
      expect(reading?.textContent).toContain("Suspension notice")
      expect(reading?.textContent).not.toContain(evidenceButtonSentence)
      expect(reading?.textContent).not.toContain(evidenceButtonLabel)
      fireEvent.click(screen.getByText("Original email"))
      expect(document.querySelector(".message-original")?.textContent).toContain(evidenceButtonSentence)
      expect(document.querySelector(".message-original")?.textContent).toContain("Shop licence")
    }
    cleanup()
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({
        selector: `mm-${"ee".repeat(32)}`,
        subject: "ProfileRelaunch — Documents needed · Case RV-26-QATEST",
        state: "Message from ProfileRelaunch",
        caseReference: "RV-26-QATEST",
        actionStatus: "pending",
      }),
      complete: true,
      entries: [{
        role: "ProfileRelaunch",
        at,
        subject: "ProfileRelaunch — Documents needed · Case RV-26-QATEST",
        body,
        delivery: "Delivered by email",
        actionStatus: "pending",
      }],
    }} />)
    expect(screen.getByRole("link", { name: "Open this secure action" })).toHaveAttribute("href", action)
    expect(screen.queryByRole("link", { name: "View details" })).toBeNull()
    const pendingReading = document.querySelector("article.message-entry > .message-body.message-reading")
    expect(pendingReading?.textContent).toContain(evidenceButtonSentence)
    expect(pendingReading?.textContent).toContain("Shop licence")
  })

  it("keeps a pending quotation on the secure-action URL and does not share status across mixed entries", async () => {
    const pendingAction = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const laterAction = "https://customer.profilerelaunch.com/action/660e8400-e29b-41d4-a716-446655440000"
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({
        subject: "Your quotation is ready — Case RV-26-ZEPMNB",
        state: "Open conversation",
        caseReference: "RV-26-ZEPMNB",
        actionStatus: "pending",
      }),
      complete: true,
      entries: [
        {
          role: "ProfileRelaunch",
          at,
          subject: "Your quotation is ready — Case RV-26-ZEPMNB",
          body: `Open the secure link below to review your quotation.\n\n${pendingAction}`,
          delivery: "Delivered by email",
          actionStatus: "complete",
        },
        {
          role: "ProfileRelaunch",
          at: "2026-09-05T12:00:00Z",
          subject: "Your service agreement is ready",
          body: `Please review and accept the service agreement for this case.\n\n${laterAction}`,
          delivery: "Delivered by email",
          actionStatus: "pending",
        },
        {
          role: "ProfileRelaunch",
          at: "2026-09-06T12:00:00Z",
          subject: null,
          body: "A later case update with no linked action.",
          delivery: "Delivered by email",
        },
      ],
    }} />)
    expect(screen.getByText("This action is complete.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute("href", "/portal/cases/RV-26-ZEPMNB/quotation")
    expect(screen.getByRole("link", { name: "Open this secure action" })).toHaveAttribute("href", laterAction)
    expect(screen.queryByRole("link", { name: pendingAction })).toBeNull()
    expect(screen.getByText("A later case update with no linked action.")).toBeTruthy()
  })

  it("shows declined, expired and cancelled notices without a retired action button when the case is unknown", async () => {
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    const cases: Array<{ actionStatus: "declined" | "expired" | "cancelled"; notice: string }> = [
      { actionStatus: "declined", notice: "You declined this action." },
      { actionStatus: "expired", notice: "This action has expired." },
      { actionStatus: "cancelled", notice: "This action was cancelled." },
    ]
    for (const item of cases) {
      cleanup()
      render(<MessageView portalContext={portalContext} thread={{
        ...thread({
          selector: `mm-${item.actionStatus.padEnd(64, "0")}`,
          subject: "A note without a case",
          state: "Message from ProfileRelaunch",
          caseReference: null,
          actionStatus: item.actionStatus,
        }),
        complete: true,
        entries: [{
          role: "ProfileRelaunch",
          at,
          subject: null,
          body: `Please finish this step.\n\n${action}`,
          delivery: "Delivered by email",
          actionStatus: item.actionStatus,
        }],
      }} />)
      expect(screen.getByText(item.notice)).toBeTruthy()
      expect(screen.queryByRole("link", { name: "View details" })).toBeNull()
      expect(screen.queryByRole("link", { name: "Open this secure action" })).toBeNull()
    }
  })

  it("keeps a completed request on its own entry when a later unrelated update follows", async () => {
    const service = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/service"
    const laterService = "https://customer.profilerelaunch.com/portal/cases/RV-26-ZEPMNB/service"
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({
        state: "Open conversation",
        caseReference: "RV-26-ZEPMNB",
        actionStatus: "pending",
      }),
      complete: true,
      entries: [
        {
          role: "ProfileRelaunch",
          at: "2026-09-04T12:00:00Z",
          subject: null,
          body: `Please review and accept the service agreement for this case.\n\n${service}`,
          delivery: "Delivered by email",
          actionStatus: "complete",
        },
        {
          role: "ProfileRelaunch",
          at: "2026-09-05T12:00:00Z",
          subject: null,
          body: `Please review and accept the case-management permission for this case.\n\n${laterService}`,
          delivery: "Delivered by email",
          actionStatus: "pending",
        },
        {
          role: "ProfileRelaunch",
          at: "2026-09-06T12:00:00Z",
          subject: null,
          body: "A later case update with no linked action.",
          delivery: "Delivered by email",
        },
      ],
    }} />)
    expect(screen.getByText("This action is complete.")).toBeTruthy()
    expect(screen.getAllByRole("link", { name: "View details" })).toHaveLength(1)
    expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute("href", "/portal/cases/RV-26-ZEPMNB/service")
    expect(screen.getByRole("link", { name: "Open service and permissions" })).toHaveAttribute("href", laterService)
    expect(screen.queryByText("A later case update with no linked action.")).toBeTruthy()
    expect(screen.getAllByRole("link", { name: /Open service and permissions|View details/ })).toHaveLength(2)
  })

  it("keeps a short message fully visible, including markup-like text", async () => {
    render(<MessageView portalContext={portalContext} thread={messageThread("Hello <strong>there</strong><script>alert(1)</script>")} />)
    expect(screen.getByText("Hello <strong>there</strong><script>alert(1)</script>")).toBeTruthy()
    expect(document.querySelector(".messages-page strong, .messages-page script")).toBeNull()
    expect(screen.queryByRole("button", { name: /expand message|collapse message/i })).toBeNull()
    expect(document.body.innerHTML).not.toContain("dangerouslySetInnerHTML")
  })

  it("shows a long message in full, including every paragraph and line break", async () => {
    const first = `Alpha ${"word ".repeat(90)}`.trim()
    const second = `Beta ${"word ".repeat(90)}end.`.trim()
    const body = `${first}\n\n${second}\nStill in the second.`
    render(<MessageView portalContext={portalContext} thread={messageThread(body)} />)
    expect(screen.queryByRole("button", { name: /expand message|collapse message/i })).toBeNull()
    const text = document.querySelector(".message-body")?.textContent ?? ""
    expect(text).toContain(first)
    expect(text).toContain("end.")
    expect(text).toContain("Still in the second.")
    expect(document.querySelector(".message-entry-team")).toBeTruthy()
    expect(screen.getByText("To reply, use the email ProfileRelaunch sent you.")).toBeTruthy()
  })

  it("shows one long entry and a short neighbour together, and keeps hostile text as text", async () => {
    const hostile = `<script>alert("xss")</script> ${"paragraph ".repeat(80)} <img src=x onerror=alert(1)>`
    const shortReply = "Thanks, this is my reply."
    const action = "https://customer.profilerelaunch.com/action/550e8400-e29b-41d4-a716-446655440000"
    render(<MessageView portalContext={portalContext} thread={{
      ...thread({ subject: "A longer update", state: "Open conversation" }),
      complete: true,
      entries: [
        { role: "ProfileRelaunch", at, subject: null, body: `${hostile}\n\n${action}`, delivery: null },
        { role: "From your verified email address", at: "2026-09-05T12:00:00Z", subject: null, body: shortReply, delivery: null },
      ],
    }} />)
    expect(screen.getByText(shortReply)).toBeTruthy()
    expect(document.querySelector(".message-body")?.textContent).toContain(hostile)
    expect(screen.getByRole("link", { name: "Open this secure action" })).toHaveAttribute("href", action)
    expect(screen.queryByRole("button", { name: /expand message|collapse message/i })).toBeNull()
    expect(document.querySelector(".messages-page script, .messages-page img")).toBeNull()
    expect(document.querySelector(".messages-page script, .messages-page img, .messages-page strong")).toBeNull()
    expect(document.body.textContent).not.toMatch(/\b(read|seen|opened)\b/i)
    expect(document.body.innerHTML).not.toContain("dangerouslySetInnerHTML")
  })
})
