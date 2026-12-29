/**
 * Explicit per-version, checksum-pinned DML allowlist for the Production
 * candidate. Unknown `manual_review` versions stay withheld. A matching
 * classification is not enough; the source SHA-256 must match.
 */

export const PRODUCTION_CANDIDATE_REVIEWED_DML = {
  "20261017145801": {
    filename: "20261017145801_admin_journey_03c_customer_templates_v2_draft_dev.sql",
    sha256: "27fd47e35aa3ffd514b1db495eda57c9459bf0ece5b7ed403f4599698cf8bb5d",
    rationale: "Inserts DRAFT customer communication templates only. Zero customer, case or tenant rows.",
  },
  "20261017210826": {
    filename: "20261017210826_comms_brand_evidence_request_v3_dev.sql",
    sha256: "0ad8b518b98836de804978c53f5beba90a8b12a9481787723ee8b9dd02b216a5",
    rationale: "Inserts evidence-request template version 3 as DRAFT. Does not approve or send mail.",
  },
  "20261022124813": {
    filename: "20261022124813_service_specific_agreements_v1.sql",
    sha256: "2e0679284f69ab7680030fce3aa791216f9900b604ab1329d67de72c55efff0d",
    rationale: "Service-specific agreement catalogue. Does not rewrite issued quotations or customer rows.",
  },
  "20261022172455": {
    filename: "20261022172455_quote_offer_email_v1.sql",
    sha256: "f0c1672a7093f58774ccb126003e503838c156fc1663a190ba3645082b81dc75",
    rationale: "Quote-offer email functions and DRAFT template. Required by later snapshot SQL. No customer rows.",
  },
  "20261031160000": {
    filename: "20261031160000_customer_portal_idle_timeout_v1.sql",
    sha256: "bdb533e18a4a947f2726c9007a59f90288985d4eeae1ca9afc5c5d0d4329db8f",
    rationale: "Portal idle-timeout configuration. Does not change customer, case, payment or session rows.",
  },
  "20261102110000": {
    filename: "20261102110000_customer_invitation_dispatch_v1.sql",
    sha256: "2576c03b855fbe7238d7cf8bae5e9eb0649a5fdf72de26ff87b08d86967fa44f",
    rationale: "Customer invitation dispatch functions plus one APPROVED template. Zero invitations seeded.",
  },
  "20261112120000": {
    filename: "20261112120000_telloya_admin_journey_v1.sql",
    sha256: "d8d83ec0766b42a4c69953bb374227fc2aa4c5cd610c16c435da8d7cdd1eb8a1",
    rationale: "Telloya admin journey proposal schema and DRAFT artefacts. Zero subscriptions or offer emails.",
  },
  "20261112223000": {
    filename: "20261112223000_telloya_approve_send_offer_v1.sql",
    sha256: "f5ba88fb55086cdbc409e53aa4d305864b729ebcf8a0905637c4f62c3fa8e6ea",
    rationale: "Approve-and-send offer orchestration. TELLOYA_OFFER template remains DRAFT. Zero mail controls.",
  },
  "20261201120000": {
    filename: "20261201120000_telloya_offer_premium_email_v2.sql",
    sha256: "d2f0346178ae488c0123d1667a777a745b3bdd156da5d17ac9137b4020fa7f94",
    rationale: "Premium offer composer V2 as DRAFT. Does not approve, resend or rewrite historical offers.",
  },
  "20261204200000": {
    filename: "20261204200000_commercial_setup_preference_review_v1.sql",
    sha256: "9e24175fb6e217fb0388f224eac90042ba52ebfcbf497e6526de0cd34cbd3a31",
    rationale: "Commercial setup preference-review schema. Templates stay DRAFT. No tenant rows.",
  },
  "20261205010000": {
    filename: "20261205010000_telloya_operational_call_integration_v1.sql",
    sha256: "fb92ef19f1137f2d8688697504c0f047be6369e77a2b7924998463368b487d93",
    rationale: "Operational call-integration schema. Template stays DRAFT. No customer or session rows.",
  },
  "20261208180000": {
    filename: "20261208180000_telloya_customer_demonstration_v1.sql",
    sha256: "5a77f327725ad51dc37a36e97b6b0bd5aed8dd11ed7137c4a3d787c8f747f31c",
    rationale: "Customer demonstration schema and DRAFT template. No demonstration or subscription rows.",
  },
  "20261220210000": {
    filename: "20261220210000_telloya_connection_agreement_v1.sql",
    sha256: "f7030da636abcd53e9681f5abbd571a09586226c2e42ce38bfb082e55cf28c69",
    rationale: "Connection-agreement catalogue. Issued offers keep snapshotted terms. No customer rewrite.",
  },
  "20261221180000": {
    filename: "20261221180000_telloya_post_payment_setup_v1.sql",
    sha256: "23448f694d30744fdf51b22606c00452a17f6936967fce0b02e0de75d52e701c",
    rationale: "Post-payment Setup Centre schema. Configuration only; no payment or tenant mutation beyond catalogue.",
  },
  "20261223200000": {
    filename: "20261223200000_telloya_operational_e2e_v1.sql",
    sha256: "3af68bc1bcf0ac5cdd87f8c35e67b610efc08c9b470080348fd7ac94364c67bd",
    rationale: "Operational E2E schema and email-brand artefacts. No customer or DEV test-number rows.",
  },
  "20261223210000": {
    filename: "20261223210000_telloya_activation_lifecycle_v1.sql",
    sha256: "d4a2b568084eda15d064efceb3f9931ccac668c7075b739b428b67076ef28ffa",
    rationale: "Paid entitlement lifecycle schema and DEV confirmation template v3 as DRAFT. No activations seeded.",
  },
  "20261224180000": {
    filename: "20261224180000_telloya_e2e_remediation_v1.sql",
    sha256: "2b78e37c9f745476030a81fefd38ea5bbcde5e7d01652613de93829970d04acb",
    rationale: "Twilio E2E remediation schema. No customer, payment or session rewrite.",
  },
  "20261226010000": {
    filename: "20261226010000_telloya_usage_seconds_metering_v1.sql",
    sha256: "8e9e70a2b45ca7e14ec7153df6d886413fefaec435ba703cfaf70bf4c3832517",
    rationale: "Usage-seconds columns plus reserved_seconds = reserved_minutes * 60 backfill. used_seconds stays nullable.",
  },
} as const

export type ReviewedDmlVersion = keyof typeof PRODUCTION_CANDIDATE_REVIEWED_DML

export function reviewedDmlEntry(version: string) {
  return PRODUCTION_CANDIDATE_REVIEWED_DML[version as ReviewedDmlVersion]
}

export function isReviewedRequiredDml(version: string, sha256: string): boolean {
  const entry = reviewedDmlEntry(version)
  return Boolean(entry && entry.sha256 === sha256)
}
