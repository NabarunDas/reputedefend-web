/**
 * Branded sign-in OTP HTML for Supabase Auth.
 *
 * Auth OTP is not composed by the in-app mailer. Operators paste these
 * templates into the Customer and Admin Supabase Auth email settings.
 * The wrapper matches Recovery transactional mail: forest header, official
 * logo URL, wordmark fallback for image-blocked clients, one primary action
 * (the code itself), and a single security note in the footer.
 */
import { renderCustomerEmail } from "./customer-message"
import { profilerelaunchCustomerEmailBrand } from "./profilerelaunch-brand"

/** Supabase Auth Go template token. Must remain unescaped in the pasted HTML. */
export const AUTH_OTP_TOKEN_PLACEHOLDER = "{{ .Token }}"

export type AuthOtpAudience = "customer" | "admin"

export function authOtpSubject(audience: AuthOtpAudience): string {
  return audience === "admin"
    ? "Your ProfileRelaunch Admin verification code"
    : "Your ProfileRelaunch verification code"
}

export function renderAuthOtpEmail(input: {
  audience: AuthOtpAudience
  token: string
}): { subject: string; html: string; text: string } | null {
  const token = input.token.trim()
  if (!token || token.length > 80 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(token)) return null
  const admin = input.audience === "admin"
  const rendered = renderCustomerEmail({
    title: admin ? "Your Admin sign-in code" : "Your sign-in code",
    previewText: "Enter this one-time code to continue. ProfileRelaunch will never ask for your Google password.",
    brand: profilerelaunchCustomerEmailBrand(),
    blocks: [
      { type: "paragraph", text: "Hello," },
      {
        type: "paragraph",
        text: admin
          ? "Use this one-time code to sign in to ProfileRelaunch Admin."
          : "Use this one-time code to sign in to the ProfileRelaunch Customer Portal.",
      },
      { type: "heading", text: "Your code" },
      { type: "preformatted", title: "Sign-in code", text: token },
      {
        type: "list",
        title: "What you need to know",
        items: [
          "This code expires shortly. Request a new one if it stops working.",
          "ProfileRelaunch will never ask you for a Google password, one-time password, verification code or recovery code.",
          "We will never ask you to forward this email or share this code.",
        ],
      },
    ],
  })
  if (!rendered) return null
  return { subject: authOtpSubject(input.audience), html: rendered.html, text: rendered.text }
}

/** Operator-paste HTML for the named Auth project. Not sent by the in-app mailer. */
export function supabaseAuthOtpTemplate(audience: AuthOtpAudience): { subject: string; html: string; text: string } | null {
  return renderAuthOtpEmail({ audience, token: AUTH_OTP_TOKEN_PLACEHOLDER })
}
