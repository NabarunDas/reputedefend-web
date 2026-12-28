import { mkdirSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { customerEmailSecurityNote } from "./customer-message"
import { profilerelaunchEmailLogoUrl } from "./profilerelaunch-brand"
import {
  AUTH_OTP_TOKEN_PLACEHOLDER,
  renderAuthOtpEmail,
  supabaseAuthOtpTemplate,
} from "./auth-otp-template"

describe("Auth OTP branded templates", () => {
  it("renders customer and Admin sign-in mail with the official logo and a single security note", () => {
    const customer = renderAuthOtpEmail({ audience: "customer", token: "847291" })
    const admin = renderAuthOtpEmail({ audience: "admin", token: "847291" })
    expect(customer?.subject).toBe("Your ProfileRelaunch verification code")
    expect(admin?.subject).toBe("Your ProfileRelaunch Admin verification code")
    for (const rendered of [customer, admin]) {
      expect(rendered?.html).toContain(profilerelaunchEmailLogoUrl)
      expect(rendered?.html).toContain("alt=\"ProfileRelaunch\"")
      expect(rendered?.html).toContain("847291")
      expect(rendered?.html).toContain("ProfileRelaunch")
      expect(rendered?.html.match(/For your security/g)).toHaveLength(1)
      expect(rendered?.text).toContain(customerEmailSecurityNote)
      expect(rendered?.text).toContain("847291")
      expect(rendered?.text).toContain("never ask you for a Google password")
      expect(rendered?.html).not.toContain("telloya")
      expect(rendered?.html).not.toContain("cid:telloya-logo")
      expect(rendered?.html.toLowerCase()).not.toContain("password field")
    }
    expect(customer?.text).toContain("Customer Portal")
    expect(admin?.text).toContain("Admin")
    expect(renderAuthOtpEmail({ audience: "customer", token: "" })).toBeNull()
  })

  it("keeps the Supabase token placeholder unescaped for operator paste", () => {
    const template = supabaseAuthOtpTemplate("customer")
    expect(template?.html).toContain(AUTH_OTP_TOKEN_PLACEHOLDER)
    expect(template?.text).toContain(AUTH_OTP_TOKEN_PLACEHOLDER)
    expect(template?.html).toContain(profilerelaunchEmailLogoUrl)
    expect(template?.html.match(/For your security/g)).toHaveLength(1)
    const OUT = "/opt/cursor/artifacts/profilerelaunch-managed-review"
    mkdirSync(OUT, { recursive: true })
    writeFileSync(`${OUT}/auth-otp-customer.html`, template?.html ?? "")
    writeFileSync(`${OUT}/auth-otp-admin.html`, supabaseAuthOtpTemplate("admin")?.html ?? "")
  })
})
