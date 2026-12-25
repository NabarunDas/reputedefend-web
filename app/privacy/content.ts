import { brandName } from "@/lib/brand"

export const privacySeo = {
  titlePage: "Privacy notice",
  description:
    "How ProfileRelaunch handles information from enquiries, case submissions and Relaunch Guard setup requests, including storage, email delivery and optional analytics.",
} as const

export const privacyUpdated = "25 December 2026"

export const privacyHero = {
  eyebrow: "Privacy",
  title: "Privacy notice",
  lead: `This notice describes the information visitors may submit through ${brandName}, optional analytics if it is configured, and the limits of what this website collects.`,
} as const

export const privacyCovers = [
  "This notice covers information collected through our public website, enquiry forms, case submissions and Relaunch Guard setup requests, together with optional analytics, cookie preferences and, when enabled, a CAPTCHA challenge. Sending a form does not create a paid order or take payment.",
  "Submitting a form does not, by itself, create a client or paid-service relationship. Any later support, and any associated fees, are explained before you decide how to proceed.",
] as const

export const privacyHomepageFields = [
  "your name",
  "email address",
  "optional business name",
  "the type of help you select",
  "a description of what happened or what you need",
] as const

export const privacyContactFields = [
  "your name",
  "email address",
  "optional business name",
  "a subject, such as a general question, service question, partnership or media enquiry",
  "your message",
] as const

export const privacyCaseFields = [
  "the type of help needed",
  "your name and email address",
  "optional phone number",
  "business name and country",
  "optional website, Business Profile or review URLs",
  "an account of what happened, including dates, messages or steps already taken",
  "confirmation that the information is accurate to the best of your knowledge",
  "confirmation that you have read this privacy information",
] as const

export const privacyMonitoringFields = [
  "your name and email address",
  "an optional phone number",
  "business name and country",
  "an optional website address",
  "the Google Business Profile link for the main location",
  "the number of locations you would like monitored",
  "confirmation that you are authorised to request setup and that the information provided is accurate",
] as const

export const privacyUses = [
  "respond to an enquiry",
  "assess a case you have asked us to look at",
  "communicate about requested support",
  "ask for clarification where the information is incomplete",
  "maintain reasonable security and reduce automated or abusive submissions, including through a CAPTCHA check when that protection is enabled",
  "review a monitoring setup request and arrange the next setup steps",
  "keep a record of the request and related service communications",
] as const

export const privacyAnalytics = [
  "This website may use Google Analytics 4 if a measurement ID is configured. Analytics is optional. It stays off until you accept it through the cookie banner or Cookie settings. Continued browsing is not treated as consent.",
  "If you accept analytics, Google acts as the analytics provider and may process usage and technical information to measure how the public website is used. We use that to improve the site. ProfileRelaunch does not use analytics for advertising.",
  "We do not send names, emails, phone numbers, business names, form answers, Business Profile URLs, review URLs, evidence or other case contents to Google Analytics. Page measurement uses the page path, not query strings.",
  "Analytics information is not described here as anonymous. Google may process technical information, which can include IP address, as part of providing the service. We have not independently verified every Google-side processing detail.",
  "You can reject analytics or withdraw a previous acceptance through Cookie settings. Withdrawal stops future measurement from this website. It does not delete information Google may already have received.",
  "If analytics is not configured, no Google Analytics script is loaded and no analytics cookies are set.",
] as const

export const privacyMarketing =
  "We do not collect marketing email consent through these forms. The confirmations on our case and monitoring forms relate to your request; they do not subscribe you to marketing emails. Messages about a request you have submitted are service communications. There is no newsletter signup."

export const privacyNoUpload =
  "This website does not currently provide file or screenshot upload. Do not treat the enquiry forms as a document portal."

export const privacyNoPayment =
  "Submitting a form on this marketing website does not collect payment, create a paid order or open a customer account. A separate Customer Portal may be shown to existing customers after they have been invited; that portal is not created by sending an enquiry. This website does not take card details. We do not sell the information you submit. We do not use submitted enquiry or case information for advertising or profiling."

export const privacyCaptcha =
  "When CAPTCHA protection is enabled, Cloudflare Turnstile may run a short challenge so we can tell automated submissions from people. The browser receives only a public site key. We verify the resulting token on the server before storing an enquiry or sending notification email. Enquiry answers, case details, passwords and recovery codes are not sent to Cloudflare as part of that check. CAPTCHA can be switched off in a development environment."

export const privacyAccounts =
  "This marketing website does not offer public account registration. If a Customer login link is shown, it points to a separate Customer Portal host for invited customers. Case records, where persistence is enabled, are stored so we can review the request; they are not a self-serve dashboard on this website."

export const privacyMonitoringAvailability =
  "Relaunch Guard setup requests are described here because the forms and records exist. New online Guard purchases, Google API access and location monitoring jobs are not currently enabled. Direct links and the setup endpoint do not bypass that disabled state."
