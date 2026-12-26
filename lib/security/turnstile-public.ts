/**
 * Client-safe Turnstile constants. No secrets. No environment reads.
 * The widget and the server helper share these names so a token field or
 * action string cannot drift between the browser and Siteverify.
 */

export const TURNSTILE_CHALLENGE_ORIGIN = "https://challenges.cloudflare.com"
export const TURNSTILE_SCRIPT_SRC = `${TURNSTILE_CHALLENGE_ORIGIN}/turnstile/v0/api.js?render=explicit`
export const TURNSTILE_SITEVERIFY_URL = `${TURNSTILE_CHALLENGE_ORIGIN}/turnstile/v0/siteverify`
export const TURNSTILE_TOKEN_FIELD = "turnstileToken"
export const TURNSTILE_MAX_TOKEN_LENGTH = 2048
export const TURNSTILE_VERIFY_TIMEOUT_MS = 8_000
export const TURNSTILE_SCRIPT_LOAD_TIMEOUT_MS = 12_000
export const TURNSTILE_SCRIPT_RETRY_LIMIT = 2
/** Safety net only. Interactive Managed challenges are not cut off at 15s. */
export const TURNSTILE_CHALLENGE_WAIT_MS = 120_000

export const TURNSTILE_ACTIONS = {
  telloyaEnquiry: "telloya_enquiry",
  telloyaDemo: "telloya_demo",
  adminLogin: "admin_login",
  customerLogin: "customer_login",
  customerLoginResend: "customer_login_resend",
  customerInvite: "customer_invite",
  customerInviteResend: "customer_invite_resend",
  marketingEnquiry: "marketing_enquiry",
  marketingContact: "marketing_contact",
  marketingCaseIntake: "marketing_case_intake",
} as const

export type TurnstileAction = (typeof TURNSTILE_ACTIONS)[keyof typeof TURNSTILE_ACTIONS]
export type TurnstileApp = "telloya" | "admin" | "customer" | "marketing"

export const TURNSTILE_ACTIONS_BY_APP: Record<TurnstileApp, readonly TurnstileAction[]> = {
  telloya: [TURNSTILE_ACTIONS.telloyaEnquiry, TURNSTILE_ACTIONS.telloyaDemo],
  admin: [TURNSTILE_ACTIONS.adminLogin],
  customer: [
    TURNSTILE_ACTIONS.customerLogin,
    TURNSTILE_ACTIONS.customerLoginResend,
    TURNSTILE_ACTIONS.customerInvite,
    TURNSTILE_ACTIONS.customerInviteResend,
  ],
  marketing: [
    TURNSTILE_ACTIONS.marketingEnquiry,
    TURNSTILE_ACTIONS.marketingContact,
    TURNSTILE_ACTIONS.marketingCaseIntake,
  ],
}

/** ProfileRelaunch public forms. Telloya, Admin and Customer keep their own actions. */
export function marketingTurnstileAction(source: "homepage" | "contact" | "get-help"): TurnstileAction {
  switch (source) {
    case "contact":
      return TURNSTILE_ACTIONS.marketingContact
    case "get-help":
      return TURNSTILE_ACTIONS.marketingCaseIntake
    case "homepage":
      return TURNSTILE_ACTIONS.marketingEnquiry
  }
}

/**
 * Official Cloudflare dummy sitekeys from
 * https://developers.cloudflare.com/turnstile/troubleshooting/testing/
 * Production and non-test runtimes must refuse them.
 */
export const TURNSTILE_DUMMY_SITE_KEYS = [
  "1x00000000000000000000AA",
  "2x00000000000000000000AB",
  "1x00000000000000000000BB",
  "2x00000000000000000000BB",
  "3x00000000000000000000FF",
] as const

/**
 * Official Cloudflare dummy secrets from the same testing document.
 * Production and non-test runtimes must refuse them.
 */
export const TURNSTILE_DUMMY_SECRETS = [
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
] as const

export const TURNSTILE_USER_MESSAGE = {
  checking: "Completing the security check.",
  retry: "Please complete the security check and try again.",
  expired: "The security check expired. Please try again.",
  unavailable: "We couldn't complete the security check. Please try again shortly.",
} as const

export function isTurnstileAction(app: TurnstileApp, action: string): action is TurnstileAction {
  return (TURNSTILE_ACTIONS_BY_APP[app] as readonly string[]).includes(action)
}
