/**
 * Branded sign-in OTP HTML for Supabase Auth.
 *
 * Auth OTP is not composed by the in-app mailer. Operators paste these
 * templates into the shared Customer and Admin Supabase Auth email settings.
 * The wrapper matches Recovery transactional mail: forest header, official
 * light logo URL, wordmark fallback for image-blocked clients, one primary
 * action (the code itself), and a single security note in the footer.
 *
 * Do not paste this into live Supabase from an agent. Operators review the
 * rendered HTML, then paste it. Canonical DEV already uses the branded
 * template; keep the DEV subject prefix when replacing it.
 */
import { renderCustomerEmail } from "./customer-message"
import { profilerelaunchCustomerEmailBrand } from "./profilerelaunch-brand"

/** Supabase Auth Go template token. Must remain unescaped in the pasted HTML. */
export const AUTH_OTP_TOKEN_PLACEHOLDER = "{{ .Token }}"

export const AUTH_OTP_SUBJECT = "Your ProfileRelaunch verification code"
/** Canonical DEV Auth subject. Production paste uses AUTH_OTP_SUBJECT without this prefix. */
export const AUTH_OTP_DEV_SUBJECT_PREFIX = "[DEV] "
export const AUTH_OTP_DEV_SUBJECT = `${AUTH_OTP_DEV_SUBJECT_PREFIX}${AUTH_OTP_SUBJECT}`

export type AuthOtpAudience = "customer" | "admin"

export function authOtpSubject(audience: AuthOtpAudience, environment: "dev" | "production" = "production"): string {
  void audience
  return environment === "dev" ? AUTH_OTP_DEV_SUBJECT : AUTH_OTP_SUBJECT
}

export function renderAuthOtpEmail(input: {
  audience: AuthOtpAudience
  token: string
  environment?: "dev" | "production"
}): { subject: string; html: string; text: string } | null {
  const token = input.token.trim()
  if (!token || token.length > 80 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(token)) return null
  const rendered = renderCustomerEmail({
    title: "Your verification code",
    previewText: "Enter this one-time code to continue. ProfileRelaunch will never ask for your Google password.",
    brand: profilerelaunchCustomerEmailBrand(),
    blocks: [
      { type: "paragraph", text: "Hello," },
      {
        type: "paragraph",
        text: "Use this one-time code to sign in to ProfileRelaunch.",
      },
      { type: "preformatted", text: token, emphasis: "otp" },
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
  if (!rendered.html.includes(token) || !rendered.text.includes(token)) return null
  if (rendered.html.includes(">Your code<") || rendered.html.includes(">Sign-in code<")) return null
  return {
    subject: authOtpSubject(input.audience, input.environment ?? "production"),
    html: rendered.html,
    text: rendered.text,
  }
}

/**
 * Operator-paste HTML for the shared Auth project.
 *
 * Canonical DEV paste uses the [DEV] subject prefix. Production paste uses
 * AUTH_OTP_SUBJECT. HTML is identical. Do not modify hosted templates from
 * this module.
 */
export function supabaseAuthOtpTemplate(
  audience: AuthOtpAudience,
  environment: "dev" | "production" = "dev",
): { subject: string; html: string; text: string } | null {
  return renderAuthOtpEmail({ audience, token: AUTH_OTP_TOKEN_PLACEHOLDER, environment })
}
