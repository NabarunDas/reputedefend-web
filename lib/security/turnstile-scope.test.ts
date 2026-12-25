import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const files = {
  stripeWebhook: "apps/admin/app/api/webhooks/stripe/route.ts",
  retellWebhook: "apps/admin/app/api/webhooks/retell/route.ts",
  asteriskAdmit: "apps/admin/app/api/telloya/managed-routing/admit-ai/route.ts",
  asteriskIngest: "apps/admin/app/api/telloya/managed-routing/ingest/route.ts",
  actionOtp: "apps/customer/lib/action/http.ts",
  portalVerify: "apps/customer/lib/portal/http.ts",
}

function source(relative: string) {
  return readFileSync(new URL(`../../${relative}`, import.meta.url), "utf8")
}

describe("Turnstile scope", () => {
  it("does not wrap Stripe, Retell, Asterisk or other signed integration endpoints", () => {
    for (const path of [files.stripeWebhook, files.retellWebhook, files.asteriskAdmit, files.asteriskIngest]) {
      expect(source(path), path).not.toMatch(/turnstile/i)
    }
  })

  it("does not challenge action-link OTP, portal verify or sign-out", () => {
    const action = source(files.actionOtp)
    expect(action).toContain("export async function sendOtp")
    expect(action).not.toMatch(/turnstile/i)

    const portal = source(files.portalVerify)
    expect(portal).toMatch(/export async function verifyLogin/)
    expect(portal).toMatch(/export async function startLogin/)
    const verifyBlock = portal.slice(portal.indexOf("export async function verifyLogin"), portal.indexOf("export async function startInvitedLogin"))
    expect(verifyBlock).not.toMatch(/requireTurnstile|verifyTurnstileToken/)
    const invitedVerify = portal.slice(portal.indexOf("export async function verifyInvitedLogin"), portal.indexOf("export async function signOutPortal"))
    expect(invitedVerify).not.toMatch(/requireTurnstile|verifyTurnstileToken/)
    const signOutBlock = portal.slice(portal.indexOf("export async function signOutPortal"))
    expect(signOutBlock).not.toMatch(/requireTurnstile|verifyTurnstileToken/)
  })
})
