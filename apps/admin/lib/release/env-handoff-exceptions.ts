/**
 * The only places production source may hand a whole environment object to
 * another function.
 *
 * `source-scan.ts` rejects whole-environment hand-off by default, because a
 * call tells the reader nothing about what the receiving function does with
 * the object: it could read a name under any spelling, copy it, or forward it
 * again. Nothing about a call site proves otherwise, so nothing is inferred
 * from one.
 *
 * What remains is this table. Every entry was read and accepted by hand, and
 * the scanner refuses any hand-off that is not listed here by exact callee
 * name and exact file. Adding a hand-off means adding a line to this file,
 * which is the point: it turns an invisible decision into a reviewed one.
 *
 * These are all internal compositions of the configuration gates. They exist
 * because a gate is assembled from smaller gates — outgoing mail asks the
 * provider-mode resolver, the from-address check and the worker cadence — and
 * because `gates.test.ts` proves the Step 24 safety property by driving the
 * outermost gate with a synthetic environment and requiring the innermost one
 * to see it. Giving each helper its own `process.env` default instead would
 * leave the inner gates reading the real environment and make that proof say
 * nothing. Every receiving function is in this repository and is scanned by
 * the same sweep, so the reads inside it are classified like any other.
 *
 * `process.env` itself is never passed, under any exception. Only the
 * injected `env` parameter travels, and only along these edges.
 */

export type EnvHandoffException = {
  /** The callee exactly as written at the call site. */
  helper: string
  /** The files, repository-relative, where that call is accepted. */
  files: string[]
  /** Why this composition exists and why it cannot simply be narrowed. */
  reason: string
}

export const envHandoffExceptions: readonly EnvHandoffException[] = [
  // The job-configuration core. Every provider gate resolves its mode here,
  // so this is the one helper nearly every other composition reaches.
  {
    helper: "resolveProviderMode",
    files: [
      "apps/admin/lib/communications/gate.ts",
      "apps/admin/lib/communications/mail.ts",
      "apps/admin/lib/conversations/gate.ts",
      "apps/admin/lib/jobs/adapters.ts",
      "apps/admin/lib/jobs/config.ts",
    ],
    reason:
      "Resolves JOB_PROVIDER_MODE together with the production guard, which needs VERCEL_ENV as well. Two values, read as one decision.",
  },
  {
    helper: "productionProviderAllowed",
    files: ["apps/admin/lib/jobs/config.ts"],
    reason: "The production guard behind every provider mode. Kept injectable so a synthetic environment can exercise it.",
  },
  {
    helper: "parseWorkerCadenceSeconds",
    files: ["apps/admin/lib/communications/gate.ts", "apps/admin/lib/jobs/config.ts"],
    reason: "Reads JOB_WORKER_CADENCE_SECONDS and is part of the live-mail gate, which must be drivable from a synthetic environment.",
  },
  {
    helper: "jobWorkerConfig",
    files: ["apps/admin/lib/jobs/dev-mail-dispatch.ts"],
    reason: "The develop mail dispatcher refuses to run when the production worker is already enabled, using the same enabled, environment and secret decision.",
  },
  {
    helper: "canRegisterLiveProvider",
    files: ["apps/admin/lib/communications/mail.ts", "apps/admin/lib/jobs/adapters.ts"],
    reason: "Combines an already-resolved mode with the production guard, so it needs the environment the guard reads.",
  },

  // Outgoing and inbound mail.
  {
    helper: "communicationsSendEnabled",
    files: [
      "apps/admin/lib/communications/gate.ts",
      "apps/admin/lib/communications/handler.ts",
      "apps/admin/lib/communications/mail.ts",
      "apps/admin/lib/jobs/dev-mail-dispatch.ts",
      "apps/admin/lib/jobs/dev-mail-pack-retry.ts",
      "apps/admin/lib/payments/handlers.ts",
      "apps/admin/lib/release/gates.ts",
      "apps/admin/lib/settings/system-status.ts",
    ],
    reason: "The outgoing-mail capability gate. Reads the production conditions and the develop DEV lane, and is the gate gates.test.ts drives with synthetic configurations.",
  },
  {
    helper: "devPreviewMailConfigured",
    files: ["apps/admin/lib/communications/gate.ts", "apps/admin/lib/jobs/dev-mail-dispatch.ts", "apps/admin/lib/jobs/dev-mail-pack-retry.ts"],
    reason: "The develop DEV mail lane reads the branch host, DEV database, customer portal origin and evidence bucket together. The synthetic gate tests must drive that whole check.",
  },
  {
    helper: "devAdminOutgoingMailLane",
    files: ["apps/admin/lib/communications/gate.ts", "apps/admin/lib/jobs/dev-mail-dispatch.ts", "apps/admin/lib/jobs/dev-mail-pack-retry.ts"],
    reason: "Selects the develop DEV preview so the disabled-mail message can name that lane. It reads the same identity values as the send gate.",
  },
  {
    helper: "devEvidenceUploadOriginAllowed",
    files: ["apps/admin/lib/communications/handler.ts"],
    reason: "An evidence-request send on the develop DEV lane must keep the DEV customer portal origin already stored in the approved snapshot.",
  },
  {
    helper: "communicationsInboundEnabled",
    files: [
      "apps/admin/lib/conversations/attachment.ts",
      "apps/admin/lib/conversations/import.ts",
      "apps/admin/lib/release/gates.ts",
      "apps/admin/lib/settings/system-status.ts",
    ],
    reason: "The inbound-mail capability gate, composed from the provider mode, the worker flag and the inbound domain check.",
  },
  {
    helper: "inboundMailDomain",
    files: ["apps/admin/lib/conversations/gate.ts", "apps/admin/lib/conversations/import.ts"],
    reason: "Reads INBOUND_MAIL_DOMAIN and refuses the apex domain, which is a code-level block the gate test must be able to drive.",
  },
  {
    helper: "inboundOwnedAddresses",
    files: ["apps/admin/lib/conversations/import.ts"],
    reason: "Reads the inbound domain through inboundMailDomain and derives the addresses this deployment owns.",
  },
  {
    helper: "resolveInboundProvider",
    files: ["apps/admin/lib/conversations/import.ts"],
    reason: "Selects the inbound provider from the resolved mode, so it reaches the same job configuration the mode comes from.",
  },
  {
    helper: "resolveInboundAttachmentProvider",
    files: ["apps/admin/lib/conversations/attachment.ts"],
    reason: "Selects the attachment store from the resolved mode and the storage configuration together.",
  },
  {
    helper: "inboundStorageConfig",
    files: ["apps/admin/lib/conversations/attachment.ts"],
    reason: "Reads the four S3 settings as one configuration; splitting them across arguments would hide which combination is valid.",
  },
  {
    helper: "createInboundObjectStore",
    files: ["apps/admin/lib/conversations/attachment.ts"],
    reason: "Builds the object store from the storage configuration it reads, including the credential-absence rule.",
  },
  {
    helper: "resolveMailProvider",
    files: ["apps/admin/lib/communications/handler.ts"],
    reason: "Selects the mail provider from the resolved mode and the sending gate, both of which read the environment.",
  },
  {
    helper: "mailFromAddress",
    files: ["apps/admin/lib/communications/mail.ts"],
    reason: "Reads COMMUNICATIONS_FROM_EMAIL inside the provider construction, where the environment is already in hand.",
  },
  {
    helper: "outgoingFromAddress",
    files: ["apps/admin/lib/payments/handlers.ts"],
    reason: "The payment-confirmation email snapshots the same From address the outgoing gate already validated. The webhook handler is driven by the worker environment.",
  },
  {
    helper: "confirmedReplyMailbox",
    files: ["apps/admin/lib/payments/handlers.ts"],
    reason: "The payment-confirmation email snapshots a monitored Reply-To from the same injected worker environment. A missing mailbox withholds the email and must not fail the settled webhook.",
  },
  {
    helper: "queueGuidedPaymentConfirmation",
    files: ["apps/admin/lib/payments/handlers.ts"],
    reason: "The webhook queues the payment-confirmation email only when the injected worker environment has outgoing mail enabled. The handler tests drive that with a synthetic environment, and the helper reads the same send gate and From address.",
  },
  {
    helper: "webhookSecret",
    files: ["apps/admin/lib/communications/webhook.ts"],
    reason: "Reads RESEND_WEBHOOK_SECRET in a handler whose environment is injected so the signature path can be tested.",
  },
  {
    helper: "inboundWebhookSecret",
    files: ["apps/admin/lib/conversations/receive.ts"],
    reason: "Reads RESEND_INBOUND_WEBHOOK_SECRET in a handler whose environment is injected so the signature path can be tested.",
  },
  {
    helper: "linkSecret",
    files: ["apps/admin/lib/communications/link.ts"],
    reason: "Resolves the versioned link secret, the one computed name family in the contract, which needs the whole map to index.",
  },
  {
    helper: "linkSecretForVersion",
    files: ["apps/admin/lib/communications/handler.ts", "apps/admin/lib/communications/link.ts"],
    reason: "Same versioned family, asked for a specific version when verifying a link issued under an earlier key.",
  },
  {
    helper: "currentLinkKeyVersion",
    files: ["apps/admin/lib/communications/link.ts"],
    reason: "Chooses the newest declared link-secret version, which means looking for the family rather than one name.",
  },
  {
    helper: "prepareCommunicationAccessLink",
    files: ["apps/admin/lib/communications/handler.ts"],
    reason: "Issues an access link under the current key version, so it carries the environment the secret family lives in.",
  },
  {
    helper: "prepareQuoteAcceptanceLink",
    files: ["apps/admin/lib/communications/handler.ts"],
    reason: "Issues the quotation acceptance link under the same versioned secret family, with a distinct purpose from communication access.",
  },
  {
    helper: "prepareCustomerInvitationLink",
    files: ["apps/admin/lib/communications/handler.ts"],
    reason: "Issues the customer invitation link under the same versioned secret family. The handler receives the injected environment so a test can prove the token never enters the stored body.",
  },
  {
    helper: "configuredCustomerPortalOrigin",
    files: ["apps/admin/lib/communications/handler.ts"],
    reason:
      "Authorization CASE_UPDATE dispatch compares the locked portal destination with the same CUSTOMER_ORIGIN and production VERCEL_ENV pin the worker already holds. Handler tests inject env so a mismatched origin cannot reach the provider.",
  },

  // Payments.
  {
    helper: "resolvePaymentProviderMode",
    files: [
      "apps/admin/lib/settings/system-status.ts",
      "lib/payments/config.ts",
      "lib/payments/lane-agreement.ts",
      "lib/payments/stripe.ts",
    ],
    reason: "Resolves PAYMENTS_PROVIDER_MODE against the Vercel lane. Preview accepts only stripe_test and Production accepts only an explicitly activated stripe_live.",
  },
  {
    helper: "paymentLane",
    files: ["lib/payments/config.ts", "lib/payments/stripe.ts"],
    reason: "Confirms the Vercel lane before a Stripe client can be constructed.",
  },
  {
    helper: "expectedLivemode",
    files: ["apps/admin/lib/payments/handlers.ts", "apps/admin/lib/payments/webhook.ts", "lib/payments/lane-agreement.ts"],
    reason: "Compares an event livemode with the resolved lane before a database write.",
  },
  {
    helper: "paymentsEnabled",
    files: ["apps/admin/lib/jobs/dev-stripe-one-shot.ts", "apps/admin/lib/payments/webhook.ts", "apps/admin/lib/release/gates.ts", "lib/payments/index.ts", "lib/payments/lane-agreement.ts"],
    reason: "The Stripe capability gate. gates.test.ts drives it with synthetic configurations to prove defaults cannot enable it.",
  },
  {
    helper: "paymentProvider",
    files: ["apps/admin/lib/guard/reconcile.ts", "apps/admin/lib/jobs/dev-stripe-one-shot.ts", "apps/admin/lib/payments/handlers.ts", "lib/payments/index.ts"],
    reason: "Constructs the payment provider from the resolved mode and the key, which are read together or not at all.",
  },
  {
    helper: "createStripePaymentProvider",
    files: ["lib/payments/index.ts"],
    reason: "Builds the Stripe client only after the lane, mode and key prefix agree. A live key on Preview throws before the client is constructed.",
  },
  {
    helper: "paymentDataLaneMatches",
    files: ["lib/payments/config.ts"],
    reason: "Refuses Stripe when the Supabase project or evidence bucket belongs to the other lane.",
  },
  {
    helper: "databaseLaneAgrees",
    files: ["lib/payments/index.ts", "lib/payments/lane-agreement.ts", "lib/payments/stripe.ts"],
    reason: "Compares the resolved Stripe lane with the database lane before a client can be constructed.",
  },
  {
    helper: "guardExternalPayment",
    files: ["apps/admin/lib/guard/reconcile.ts", "apps/admin/lib/jobs/dev-stripe-one-shot.ts", "apps/admin/lib/payments/handlers.ts"],
    reason: "Reads the database lane with the worker environment before a queued payment job or the DEV one-shot preflight calls Stripe.",
  },
  {
    helper: "stripeSecret",
    files: ["lib/payments/config.ts"],
    reason: "Reads STRIPE_SECRET_KEY and returns it only when the prefix matches the resolved lane.",
  },
  {
    helper: "rawSecret",
    files: ["lib/payments/stripe.ts"],
    reason: "Reads the Stripe key for the client factory, alongside the mode that decides whether a client may exist at all.",
  },
  {
    helper: "client",
    files: ["lib/payments/stripe.ts"],
    reason: "Lazily builds the Stripe client, which needs both the key and the resolved mode.",
  },
  {
    helper: "stripeWebhookSecret",
    files: ["apps/admin/lib/payments/webhook.ts", "lib/payments/config.ts"],
    reason: "Reads STRIPE_WEBHOOK_SECRET in a handler whose environment is injected so the signature path can be tested.",
  },
  {
    helper: "devPaymentEventWorkerBlock",
    files: ["apps/admin/lib/payments/webhook.ts"],
    reason: "The Stripe webhook drains the DEV payment worker only when the injected webhook environment passes the same preview, develop and DEV-project gate. Synthetic webhook tests drive that gate; the worker reads the classified variables itself.",
  },

  // Guard.
  {
    helper: "guardChecksEnabled",
    files: ["apps/admin/lib/guard/maintain-checks.ts", "apps/admin/lib/release/gates.ts", "apps/admin/lib/settings/system-status.ts"],
    reason: "One of the three Guard automation flags the capability gate combines; driven from synthetic configurations.",
  },
  {
    helper: "guardAlertsEnabled",
    files: ["apps/admin/lib/guard/maintain-alerts.ts", "apps/admin/lib/release/gates.ts", "apps/admin/lib/settings/system-status.ts"],
    reason: "One of the three Guard automation flags the capability gate combines; driven from synthetic configurations.",
  },
  {
    helper: "guardAlertNotificationsEnabled",
    files: ["apps/admin/lib/release/gates.ts", "apps/admin/lib/settings/system-status.ts"],
    reason: "One of the three Guard automation flags the capability gate combines; driven from synthetic configurations.",
  },
  {
    helper: "guardActivationEnabled",
    files: ["apps/admin/lib/settings/system-status.ts"],
    reason: "Reported on the system-status surface beside the other Guard flags, from the same injected environment.",
  },
  {
    helper: "guardRefundsEnabled",
    files: ["apps/admin/lib/settings/system-status.ts"],
    reason: "Reported on the system-status surface beside the other Guard flags, from the same injected environment.",
  },
  {
    helper: "guardSubscriptionsEnabled",
    files: ["apps/admin/lib/settings/system-status.ts"],
    reason: "Reported on the system-status surface beside the other Guard flags, from the same injected environment.",
  },

  // Google Business Profile. Every one of these is behind googleLiveStack,
  // which is null in this build, so they decide configuration only.
  {
    helper: "googleBusinessProfileApiEnabled",
    files: ["lib/google-business-profile/config.ts", "lib/google-business-profile/resolve.ts"],
    reason: "The Google capability flag, read beside the provider selector so the two cannot disagree.",
  },
  {
    helper: "googleBusinessProfileMode",
    files: ["lib/google-business-profile/config.ts", "lib/google-business-profile/resolve.ts"],
    reason: "Selects the Google provider from the flag and the provider name together.",
  },
  {
    helper: "googleOAuthConfig",
    files: ["lib/google-business-profile/config.ts"],
    reason: "Reads client id, client secret and redirect URI as one configuration; each is useless without the others.",
  },
  {
    helper: "googleTokenEncryptionKey",
    files: ["lib/google-business-profile/config.ts"],
    reason: "Reads GOOGLE_BUSINESS_PROFILE_TOKEN_KEY within the configuration builder that already holds the environment.",
  },
  {
    helper: "googleLiveConfiguration",
    files: [
      "lib/google-business-profile/live-acceptance.ts",
      "lib/google-business-profile/live-stack.ts",
      "lib/google-business-profile/resolve.ts",
    ],
    reason: "Assembles the whole Google live configuration from the flag, the mode, the OAuth settings and the token key.",
  },
  {
    helper: "googleLiveAcceptanceEnabled",
    files: ["lib/google-business-profile/live-acceptance.ts"],
    reason: "The acceptance-run flag, read beside the live configuration it would apply to.",
  },
  {
    helper: "googleConnectExecution",
    files: ["apps/admin/lib/integrations/command.ts", "apps/admin/lib/release/gates.ts"],
    reason: "The Google capability gate. gates.test.ts drives it with synthetic configurations; it reports not-implemented regardless.",
  },
  {
    helper: "googleCallbackOutcome",
    files: ["apps/admin/lib/integrations/command.ts"],
    reason: "The OAuth callback half of the same gate, which needs the same configuration to decide it is not implemented.",
  },

  // Remaining single call sites.
  {
    helper: "privacyDeletionEnabled",
    files: ["apps/admin/lib/release/gates.ts", "apps/admin/lib/settings/system-status.ts"],
    reason: "The physical-deletion capability gate, driven from synthetic configurations by gates.test.ts.",
  },
  {
    helper: "readSupabaseConfig",
    files: ["lib/supabase/config.ts"],
    reason: "Reads the URL and both keys as one configuration and decides which key a caller is allowed to have.",
  },
  {
    helper: "configuredStatusLabel",
    files: ["apps/admin/lib/settings/system-status.ts"],
    reason: "Turns one named variable into a presence label, called once per row from the injected environment.",
  },
  {
    helper: "entry.live",
    files: ["apps/admin/lib/release/gates.ts"],
    reason:
      "The capability table stores each gate as a function so the release check calls the gate the runtime calls rather than a copy of it. The functions it stores are the exported gates listed above.",
  },

  // Job handlers. Each is registered by the worker and receives the worker's
  // environment so the provider it builds matches the resolved mode.
  {
    helper: "collectPaymentHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },
  {
    helper: "importInboundAttachmentHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },
  {
    helper: "importInboundEmailHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },
  {
    helper: "maintainGuardAlertsHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },
  {
    helper: "maintainGuardChecksHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },
  {
    helper: "processStripeEventHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },
  {
    helper: "reconcileGuardBillingHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },
  {
    helper: "sendEmailHandler",
    files: ["apps/admin/lib/jobs/adapters.ts"],
    reason: "A worker handler that builds its provider from the resolved mode in the environment it was registered with.",
  },

  // Case-receipt email confirmation. The same injected map has to reach the
  // lane check, the exact DEV mailbox and the versioned HMAC secret together.
  {
    helper: "runtimeEnvironment",
    files: ["lib/cases/email-confirmation.ts"],
    reason: "Selects the confirmation lane from VERCEL_ENV and NODE_ENV. A missing VERCEL_ENV is not development when NODE_ENV is production.",
  },
  {
    helper: "currentVersion",
    files: ["lib/cases/email-confirmation.ts"],
    reason: "Reads COMMUNICATIONS_LINK_KEY_VERSION so a confirmation stamp uses the current key, not a leftover one.",
  },
  {
    helper: "secretFor",
    files: ["lib/cases/email-confirmation.ts"],
    reason: "Resolves the current or versioned link secret, including the computed COMMUNICATIONS_LINK_SECRET_V family.",
  },
  {
    helper: "confirmationOrigin",
    files: ["lib/cases/email-confirmation.ts"],
    reason: "Builds a preview origin from VERCEL_URL or a loopback origin for local development, and refuses a production host.",
  },
  {
    helper: "emailConfirmationAllowed",
    files: ["lib/cases/email-confirmation.ts"],
    reason: "Combines the lane, the DEV database host and the single exact mailbox before a challenge is planned.",
  },
  {
    helper: "confirmationRuntime",
    files: ["lib/cases/email-confirmation.ts"],
    reason: "Reuses the lane decision when a replacement confirmation link is materialised for the same environment.",
  },
  {
    helper: "planFor",
    files: ["lib/cases/email-confirmation.ts"],
    reason: "Assembles the challenge id, HMAC and delivery URL from the lane, secret and origin already in hand.",
  },
  {
    helper: "telloyaManagedBusinessNumberEnabled",
    files: ["apps/telloya/lib/enquiry-contract.ts"],
    reason:
      "Enquiry capabilities reuse the Managed Business Number fail-closed flag so the form can hide the connection questions without a second process.env read. The helper is scanned for TELLOYA_MANAGED_BUSINESS_NUMBER_ENABLED.",
  },
  {
    helper: "devCustomerPortalOrigin",
    files: [
      "apps/admin/lib/commercial/retell-webhook.ts",
      "apps/admin/lib/jobs/worker.ts",
    ],
    reason:
      "Enquiry mail links must use the same-team develop Customer origin the existing mail lane already derives. The webhook injects env so tests can drive that derivation without reading CUSTOMER_ORIGIN here. The job worker start reuses the same origin when recovering pending enquiry mail that never received a duplicate webhook. Production injects env without a develop branch URL and does not queue.",
  },
  {
    helper: "turnstileProtection",
    files: ["lib/security/turnstile.ts"],
    reason:
      "Browser config and Siteverify both apply the same enabled, key, hostname and production-dummy-key decision. Tests inject env so they can drive that decision without a second process.env read.",
  },
]

/** Whether this exact callee, in this exact file, is a reviewed exception. */
export function isReviewedHandoff(callee: string, path: string | undefined): boolean {
  if (!path) return false
  return envHandoffExceptions.some(entry => entry.helper === callee && entry.files.includes(path))
}
