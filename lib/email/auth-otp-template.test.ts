import { mkdirSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { customerEmailSecurityNote } from "./customer-message"
import { profilerelaunchEmailLogoUrl } from "./profilerelaunch-brand"
import {
  AUTH_OTP_DEV_SUBJECT,
  AUTH_OTP_SUBJECT,
  AUTH_OTP_TOKEN_PLACEHOLDER,
  renderAuthOtpEmail,
  supabaseAuthOtpTemplate,
} from "./auth-otp-template"

describe("Auth OTP branded templates", () => {
  it("renders a shared sign-in mail with the official light logo, a wordmark fallback, and a prominent code", () => {
    const customer = renderAuthOtpEmail({ audience: "customer", token: "847291" })
    const admin = renderAuthOtpEmail({ audience: "admin", token: "847291" })
    expect(customer?.subject).toBe(AUTH_OTP_SUBJECT)
    expect(admin?.subject).toBe(AUTH_OTP_SUBJECT)
    expect(customer?.html).toBe(admin?.html)
    expect(customer?.text).toBe(admin?.text)
    for (const rendered of [customer, admin]) {
      expect(rendered?.html).toContain(profilerelaunchEmailLogoUrl)
      expect(profilerelaunchEmailLogoUrl).toContain("profile-relaunch-logo-light.png")
      expect(rendered?.html).toContain("alt=\"ProfileRelaunch\"")
      expect(rendered?.html).toMatch(/font-size:32px/)
      expect(rendered?.html).toContain("email-otp")
      expect(rendered?.html).toContain("847291")
      expect(rendered?.html).toContain("ProfileRelaunch")
      expect(rendered?.html).toContain("Use this one-time code to sign in to ProfileRelaunch.")
      expect(rendered?.html).not.toContain("Customer Portal")
      expect(rendered?.html).not.toContain("Admin sign-in")
      expect(rendered?.html).not.toContain(">Your code<")
      expect(rendered?.html).not.toContain(">Sign-in code<")
      expect(rendered?.html.match(/For your security/g)).toHaveLength(1)
      expect(rendered?.text).toContain(customerEmailSecurityNote)
      expect(rendered?.text).toContain("847291")
      expect(rendered?.text).toContain("never ask you for a Google password")
      expect(rendered?.html).not.toContain("telloya")
      expect(rendered?.html).not.toContain("cid:telloya-logo")
      expect(rendered?.html.toLowerCase()).not.toContain("password field")
    }
    expect(renderAuthOtpEmail({ audience: "customer", token: "" })).toBeNull()
  })

  it("keeps the Supabase token placeholder unescaped for operator paste and preserves the DEV subject prefix", () => {
    const template = supabaseAuthOtpTemplate("customer")
    const admin = supabaseAuthOtpTemplate("admin")
    expect(template?.subject).toBe(AUTH_OTP_DEV_SUBJECT)
    expect(admin?.subject).toBe(AUTH_OTP_DEV_SUBJECT)
    expect(template?.html).toBe(admin?.html)
    expect(template?.html).toContain(AUTH_OTP_TOKEN_PLACEHOLDER)
    expect(template?.text).toContain(AUTH_OTP_TOKEN_PLACEHOLDER)
    expect(template?.html).toContain("{{ .Token }}")
    expect(template?.html).not.toContain("{{ .Token |")
    expect(template?.html).toContain(profilerelaunchEmailLogoUrl)
    expect(template?.html.match(/For your security/g)).toHaveLength(1)
    expect(supabaseAuthOtpTemplate("customer", "production")?.subject).toBe(AUTH_OTP_SUBJECT)
    const OUT = "/opt/cursor/artifacts/profilerelaunch-managed-review"
    mkdirSync(OUT, { recursive: true })
    writeFileSync(`${OUT}/auth-otp-customer.html`, template?.html ?? "")
    writeFileSync(`${OUT}/auth-otp-admin.html`, admin?.html ?? "")
    writeFileSync(`${OUT}/auth-otp-dev-subject.txt`, `${template?.subject ?? ""}\n`)
    writeFileSync(`${OUT}/auth-otp-deployment.txt`, [
      "Auth OTP operator paste — do not apply from an agent.",
      "",
      "Canonical DEV (shared Admin + Customer Auth template):",
      `  Subject: ${AUTH_OTP_DEV_SUBJECT}`,
      "  HTML: auth-otp-customer.html (identical to auth-otp-admin.html)",
      "  Preserve {{ .Token }} exactly. Do not HTML-escape it.",
      "  Light logo URL must remain https://profilerelaunch.com/brand/profile-relaunch-logo-light.png",
      "  Wordmark fallback is the ProfileRelaunch text under the header image.",
      "",
      "Production (separate operator change, not this PR):",
      `  Subject: ${AUTH_OTP_SUBJECT}`,
      "  Same HTML. Do not copy the [DEV] prefix into Production.",
      "",
      "Do not modify live Supabase templates from this repository.",
      "",
    ].join("\n"))
  })
})
