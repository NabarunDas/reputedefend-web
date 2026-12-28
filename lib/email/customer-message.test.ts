import { describe, expect, it } from "vitest"
import { brandColors, brandName, brandSiteUrl } from "@/lib/brand"
import {
  customerEmailSecurityNote,
  renderCustomerEmail,
  trustedActionUrl,
  trustedConfirmationLink,
  trustedCustomerLink,
} from "@/lib/email/customer-message"
import { profilerelaunchEmailLogoUrl } from "@/lib/email/profilerelaunch-brand"

const upload = "https://customer.profilerelaunch.com/action/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

describe("shared customer email", () => {
  it("renders a responsive branded message with a text fallback for a blocked logo", () => {
    const rendered = renderCustomerEmail({
      title: "Supporting documents",
      caseRef: "PR-1042",
      blocks: [
        { type: "paragraph", text: "Hello," },
        { type: "list", title: "Documents requested", items: ["Shop licence", "Proof of operating location"] },
        { type: "button", label: "Upload your documents securely", url: upload },
      ],
    })
    expect(rendered).not.toBeNull()
    const html = rendered?.html ?? ""
    const text = rendered?.text ?? ""
    expect(html).toContain(profilerelaunchEmailLogoUrl)
    expect(html).toContain(`alt="${brandName}"`)
    expect(html).toContain('bgcolor="#10261F"')
    expect(html).toContain(brandColors.forest)
    expect(html).toContain(brandColors.green)
    expect(html).toContain('role="presentation"')
    expect(html).toMatch(/max-width:\s*600px/)
    expect(html).toContain("@media only screen and (max-width:620px)")
    expect(html).toContain("<ul")
    expect(html).toContain("<li")
    expect(html).toContain(`href="${upload}"`)
    expect(html.match(new RegExp(upload, "g"))).toHaveLength(1)
    expect(html).toContain("Upload your documents securely")
    expect(html).toContain("Case reference: PR-1042")
    expect(html).toContain(customerEmailSecurityNote)
    expect(html).not.toMatch(/<script|javascript:|data:|display\s*:\s*flex|display\s*:\s*grid/i)
    expect(text).toContain("- Shop licence")
    expect(text).toContain("- Proof of operating location")
    expect(text).toContain(upload)
    expect(text.match(new RegExp(upload, "g"))).toHaveLength(1)
    expect(text).toContain("Case reference: PR-1042")
    expect(text).toContain(brandSiteUrl)
    expect(html).not.toContain("DEV isolated test email")
  })

  it("shows an isolated DEV notice in HTML and text when the brand sets one", () => {
    const rendered = renderCustomerEmail({
      title: "Your service agreement",
      caseRef: "RV-26-QATEST",
      brand: {
        name: brandName,
        tagline: "Restore visibility. Protect your reputation.",
        siteUrl: brandSiteUrl,
        isolatedNotice: "DEV isolated test email. This is not a production customer communication and is not production terms.",
      },
      blocks: [{ type: "paragraph", text: "Hello," }],
    })
    expect(rendered?.html).toContain("DEV isolated test email")
    expect(rendered?.text.startsWith("DEV isolated test email")).toBe(true)
    expect(renderCustomerEmail({
      title: "Your service agreement",
      blocks: [{ type: "paragraph", text: "Hello," }],
    })?.html).not.toContain("DEV isolated test email")
  })

  it("escapes customer text and refuses an untrusted button address", () => {
    const rendered = renderCustomerEmail({
      title: "Update",
      blocks: [{ type: "paragraph", text: `<script>alert("x")</script>` }],
    })
    expect(rendered?.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;")
    expect(rendered?.html).not.toContain("<script>alert")
    expect(trustedActionUrl(`${upload}#t=secret`)).toBe(false)
    expect(renderCustomerEmail({
      title: "Update",
      blocks: [{ type: "button", label: "Open", url: "javascript:alert(1)" }],
    })).toBeNull()
    expect(renderCustomerEmail({
      title: "Update",
      blocks: [{ type: "button", label: "Open", url: `${upload}#t=abcdef` }],
    })).toBeNull()
    const confirmation = `https://reputedefend-web-git-develop.example.com/confirm-email/11111111-1111-4111-8111-111111111111#t=${"ab".repeat(32)}`
    expect(trustedCustomerLink(confirmation)).toBe(false)
    expect(trustedCustomerLink(confirmation.replace("#t=", "?t="))).toBe(false)
    expect(trustedConfirmationLink(confirmation)).toBe(true)
    expect(trustedConfirmationLink(confirmation.replace("#t=", "?t="))).toBe(false)
    // Structural only. Origin binding is usableConfirmationUrl, which the composer calls first.
    expect(trustedConfirmationLink(`https://attacker.example/confirm-email/11111111-1111-4111-8111-111111111111#t=${"ab".repeat(32)}`)).toBe(true)
    expect(renderCustomerEmail({
      title: "Confirm",
      blocks: [{ type: "button", label: "Confirm my email address", url: confirmation }],
    })).toBeNull()
    expect(renderCustomerEmail({
      title: "Confirm",
      blocks: [{ type: "button", label: "Confirm my email address", url: confirmation, trust: "confirmation" }],
    })?.html).toContain(confirmation)
  })

  it("trusts invitation and Telloya offer review links without changing the default ProfileRelaunch chrome", () => {
    const invite = "https://customer.profilerelaunch.com/login/invite/ready"
    const offer = "https://customer.profilerelaunch.com/portal/onboarding/offer/VC-26-W6WUPJ"
    expect(trustedCustomerLink(invite)).toBe(true)
    expect(trustedCustomerLink(offer)).toBe(true)
    expect(trustedCustomerLink(`${offer}?x=1`)).toBe(false)
    const enquiry = `https://customer.profilerelaunch.com/portal/telloya/enquiries/te-${"ab".repeat(32)}`
    expect(trustedCustomerLink(enquiry)).toBe(true)
    expect(trustedCustomerLink(`${enquiry}?x=1`)).toBe(false)
    const setup = "https://customer.profilerelaunch.com/portal/onboarding/setup"
    const payments = "https://customer.profilerelaunch.com/portal/payments"
    const receptionist = "https://customer.profilerelaunch.com/portal/onboarding/setup/VC-26-W6WUPJ/receptionist"
    expect(trustedCustomerLink(setup)).toBe(true)
    expect(trustedCustomerLink(payments)).toBe(true)
    expect(trustedCustomerLink(receptionist)).toBe(true)
    const dashboard = "https://customer.profilerelaunch.com/portal/telloya"
    expect(trustedCustomerLink(dashboard)).toBe(true)
    expect(trustedCustomerLink(`${dashboard}?x=1`)).toBe(false)
    expect(trustedCustomerLink(`${setup}?x=1`)).toBe(false)
    expect(trustedCustomerLink(`${payments}?x=1`)).toBe(false)
    expect(trustedCustomerLink(`${receptionist}?x=1`)).toBe(false)
    expect(trustedCustomerLink("/portal/onboarding/setup/VC-26-W6WUPJ/receptionist")).toBe(false)
    expect(trustedCustomerLink("https://customer.profilerelaunch.com/portal/cases/RV-26-QATEST/service")).toBe(true)
    expect(trustedCustomerLink("https://customer.profilerelaunch.com/portal/cases/RV-26-QATEST/service#t=secret")).toBe(false)
    const rendered = renderCustomerEmail({
      title: "Your quotation",
      blocks: [{ type: "paragraph", text: "Hello," }],
    })
    expect(rendered?.html).toContain(profilerelaunchEmailLogoUrl)
    expect(rendered?.html).toContain(`alt="${brandName}"`)
    expect(rendered?.html).toContain('bgcolor="#10261F"')
  })

  it("keeps a preformatted summary block additive without changing default enquiry chrome", () => {
    const summary = "Caller: Sam Rivera\nFollow-up requested.\nLeak & \"pipe\""
    const rendered = renderCustomerEmail({
      title: "Your Telloya receptionist test was successful",
      blocks: [{ type: "preformatted", title: "Captured during the test", text: summary }],
    })
    expect(rendered?.text).toContain(summary)
    expect(rendered?.html).toContain("white-space:pre-line")
    expect(rendered?.html).toContain("Caller: Sam Rivera")
    expect(rendered?.html).toContain("Follow-up requested.")
    expect(rendered?.html).toContain("Leak &amp; &quot;pipe&quot;")
    expect(rendered?.html).toContain(profilerelaunchEmailLogoUrl)
    const enquiry = renderCustomerEmail({
      title: "Your quotation",
      blocks: [{ type: "paragraph", text: "Hello," }],
    })
    expect(enquiry?.html).not.toContain("white-space:pre-line")
  })

  it("renders an OTP code at 32px without a duplicate heading", () => {
    const rendered = renderCustomerEmail({
      title: "Your verification code",
      previewText: "Enter this one-time code to continue.",
      blocks: [{ type: "preformatted", text: "847291", emphasis: "otp" }],
    })
    expect(rendered?.html).toContain("font-size:32px")
    expect(rendered?.html).toContain("email-otp")
    expect(rendered?.html).toContain("847291")
    expect(rendered?.html).not.toContain(">Sign-in code<")
    expect(rendered?.html).not.toContain(">Your code<")
    expect(rendered?.text).toContain("847291")
  })

  it("omits the extra header wordmark on a dark branded header when the logo is present", () => {
    const rendered = renderCustomerEmail({
      title: "Your Telloya proposal",
      blocks: [{ type: "paragraph", text: "Hello," }],
      brand: {
        name: "Telloya",
        tagline: "Your AI Receptionist — operated by ProfileRelaunch Ltd",
        siteUrl: "https://telloya.com",
        logoUrl: "cid:telloya-logo",
        logoWidth: 180,
        logoHeight: 88,
        headerTone: "dark",
        colors: {
          forest: "#10261F",
          green: "#0A6E3C",
          paper: "#F7F8F3",
          muted: "#5D6D66",
          mist: "#A8B8B0",
          headerBackground: "#10261F",
          headerForeground: "#FFFFFF",
        },
      },
    })
    expect(rendered?.html).toContain('bgcolor="#10261F"')
    expect(rendered?.html).toContain('src="cid:telloya-logo"')
    expect(rendered?.html).toContain('alt="Telloya"')
    expect(rendered?.html).toMatch(/bgcolor="#10261F"[^>]*>\s*<img[^>]+alt="Telloya"[^>]*>\s*<\/td>/)
    expect(rendered?.text.startsWith("Telloya\n\n")).toBe(true)
  })

  it("keeps a visible ProfileRelaunch wordmark on a dark header when the hosted logo is blocked", () => {
    const rendered = renderCustomerEmail({
      title: "Your quotation",
      blocks: [{ type: "paragraph", text: "Hello," }],
    })
    expect(rendered?.html).toContain('alt="ProfileRelaunch"')
    expect(rendered?.html).toMatch(/alt="ProfileRelaunch"[^>]*>\s*<p[^>]*>ProfileRelaunch<\/p>/)
  })

  it("renders pay-today and success-fee figures for both HTML and plain text", () => {
    const rendered = renderCustomerEmail({
      title: "Your quotation is ready to review",
      headerKicker: "Your Managed Review quotation",
      blocks: [
        { type: "paragraph", text: "Hello," },
        {
          type: "figures",
          items: [
            { label: "Pay today", value: "£0.00", tone: "pay-today" },
            { label: "Success fee", value: "£149.00 GBP", tone: "success-fee" },
          ],
        },
        { type: "button", label: "Review your quotation", url: upload, fullWidth: true },
      ],
    })
    expect(rendered?.text).toContain("Your Managed Review quotation")
    expect(rendered?.text).toContain("Pay today: £0.00")
    expect(rendered?.text).toContain("Success fee: £149.00 GBP")
    expect(rendered?.html).toContain("Your Managed Review quotation")
    expect(rendered?.html).toContain("Pay today")
    expect(rendered?.html).toContain("£0.00")
    expect(rendered?.html).toContain("Success fee")
    expect(rendered?.html).toContain("£149.00 GBP")
    expect(rendered?.html).toContain("email-figure")
    expect(rendered?.html).toContain("display:block")
    expect(rendered?.html).not.toMatch(/display\s*:\s*flex|display\s*:\s*grid/i)
  })

  it("hides inbox preview text that does not repeat the subject", () => {
    const repeated = renderCustomerEmail({
      title: "Your Telloya payment is confirmed",
      previewText: "Your Telloya payment is confirmed",
      blocks: [{ type: "paragraph", text: "Hello," }],
    })
    expect(repeated).toBeNull()
    const rendered = renderCustomerEmail({
      title: "Your Telloya payment is confirmed",
      previewText: "Your payment is recorded. Setup still needs to be completed.",
      blocks: [{ type: "paragraph", text: "Hello," }],
    })
    expect(rendered?.html).toContain("display:none")
    expect(rendered?.html).toContain("Your payment is recorded. Setup still needs to be completed.")
    expect(rendered?.text).not.toContain("Your payment is recorded. Setup still needs to be completed.")
  })
})
