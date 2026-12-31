import { describe, expect, it } from "vitest"
import { TELLOYA_CTA_GREEN, TELLOYA_HEADER_FOREST } from "./telloya-brand"
import { composeTelloyaPaymentConfirmationEmail } from "./telloya-payment"

const portal = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"

describe("Telloya payment confirmation email", () => {
  it("uses the shared forest header, green CTAs, and CID lockup", () => {
    const rendered = composeTelloyaPaymentConfirmationEmail({
      customerName: "Alex Owner",
      planLabel: "Basic",
      planAmount: "£49.00",
      totalAmount: "£49.00",
      receiptRef: "pi_dev_preview",
      setupHref: `${portal}/portal/onboarding/setup`,
      receiptHref: `${portal}/portal/payments`,
    })
    expect(rendered).not.toBeNull()
    const html = rendered!.html
    expect(html).toContain(`bgcolor="${TELLOYA_HEADER_FOREST}"`)
    expect(html).toContain(`bgcolor="${TELLOYA_CTA_GREEN}"`)
    expect(html).toContain('src="cid:telloya-logo"')
    expect(html).toContain('alt="Telloya"')
    expect(html).toMatch(/bgcolor="#10261F"[^>]*>\s*<img[^>]+alt="Telloya"[^>]*>\s*<\/td>/)
    expect(html).toContain("Continue your setup")
    expect(html).toContain("View your receipt")
    expect(html).toContain("The receptionist will not start answering calls")
    expect(rendered!.text.startsWith("Telloya")).toBe(true)
    expect(rendered!.subject).toBe("Your Telloya payment is confirmed")
    expect(rendered!.text).toContain("Thank you for choosing Telloya! Your payment is confirmed.")
    expect(rendered!.text).toContain("Let's get your receptionist ready for your business.")
    expect(html).not.toContain("Telloya — a ProfileRelaunch company")
  })
})
