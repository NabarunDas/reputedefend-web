import "server-only"
import { backend, tokenHash } from "../auth/backend"
import type { Detail } from "../records/model"
import type { OnboardingView } from "./onboarding"
import {
  decideTelloyaLocationHandoff,
  isTelloyaDemoAuthorityEvidence,
  telloyaAuthorityEvidenceText,
  telloyaDemoDerivedRequestId,
  telloyaMembershipVersion,
  type TelloyaDemoHandoffInput,
} from "./telloya-demo-handoff"
import { reconcileTelloyaSalesContext } from "./telloya-sales-context-reconcile"

export type TelloyaDemoHandoffResult = {
  exception?: string
  message?: string
  nextStep?: string
  locationConfirmed?: boolean
  authorityStatus?: "verified" | "pending" | "skipped"
  authorityEvidencePersisted?: boolean
}

type MembershipResult = { status: string }

const BUSINESS_EXCEPTIONS = new Set([
  "resolve_business",
  "confirm_business_authority",
  "resolve_customer",
  "revoked_membership",
])

async function loadOnboarding(token: string, enquiryId: string): Promise<OnboardingView | null> {
  try {
    return await backend().rpc<OnboardingView | null>("admin_commercial_onboarding_v1", {
      p_token: tokenHash(token),
      p_enquiry: enquiryId,
    })
  } catch {
    return null
  }
}

function selectedLocationCount(onboarding: OnboardingView | null): number {
  if (!onboarding?.supported) return 0
  return onboarding.locations.filter(item => item.selected).length
}

function locationChooseMessage(reason: "ambiguous" | "country_mismatch" | "existing_unmatched"): string {
  if (reason === "ambiguous") {
    return "More than one existing location matches the demo confirmation. Choose the correct operating location in the offer workspace."
  }
  if (reason === "country_mismatch") {
    return "An existing location matches the name but not the confirmed country. Choose the correct location or add a new one in the offer workspace."
  }
  return "This business already has locations. Choose an existing operating location or add a new one in the offer workspace rather than creating a silent duplicate."
}

async function saveMembership(input: {
  token: string
  customerId: string
  businessId: string
  version: number
  status: "pending" | "verified"
  evidence: string
  requestId: string
}): Promise<MembershipResult> {
  return backend().rpc<MembershipResult>("admin_membership_save_v1", {
    p_token: tokenHash(input.token),
    p_customer: input.customerId,
    p_business: input.businessId,
    p_version: input.version,
    p_status: input.status,
    p_evidence: input.evidence,
    p_request: input.requestId,
  })
}

/**
 * After COMPLETED demo: bootstrap sales context, prefer confirming an existing voice
 * location over creating a duplicate, persist Admin-attested authority evidence as
 * pending when contact proof is absent, and verify only when contact proof exists.
 * locationConfirmed is true only when a selected location row is present.
 */
export async function completeTelloyaDemoHandoff(input: {
  token: string
  enquiryId: string
  idempotencyKey: string
  handoff?: TelloyaDemoHandoffInput
}): Promise<TelloyaDemoHandoffResult> {
  const bootstrap = await reconcileTelloyaSalesContext({
    token: input.token,
    enquiryId: input.enquiryId,
    operation: "bootstrap",
    idempotencyKey: input.idempotencyKey,
  })
  if (!bootstrap.ok && bootstrap.status !== 200) {
    return {
      exception: bootstrap.exception,
      message: bootstrap.message,
      locationConfirmed: false,
      authorityStatus: "skipped",
      authorityEvidencePersisted: false,
    }
  }

  let message = bootstrap.message
  let nextStep: string | undefined
  let authorityStatus: TelloyaDemoHandoffResult["authorityStatus"] = "skipped"
  let authorityEvidencePersisted = false
  let onboarding = await loadOnboarding(input.token, input.enquiryId)
  let locationConfirmed = selectedLocationCount(onboarding) > 0

  const handoff = input.handoff
  if (!handoff) {
    return {
      exception: locationConfirmed ? undefined : (bootstrap.exception ?? "confirm_operating_location"),
      message,
      locationConfirmed,
      authorityStatus: "skipped",
      authorityEvidencePersisted: false,
      nextStep: locationConfirmed
        ? undefined
        : "Confirm the operating location in the offer workspace before preparing an official offer.",
    }
  }

  if (BUSINESS_EXCEPTIONS.has(bootstrap.exception ?? "") || !onboarding?.supported || !onboarding.request?.customerId || !onboarding.request.businessId) {
    return {
      exception: bootstrap.exception ?? "resolve_customer",
      message,
      locationConfirmed: false,
      authorityStatus: "skipped",
      authorityEvidencePersisted: false,
      nextStep: "Finish linking the customer and business in the offer workspace before confirming location or authority.",
    }
  }

  if (!locationConfirmed) {
    const decision = decideTelloyaLocationHandoff(onboarding.locations, handoff)
    if (decision.action === "confirm") {
      const confirmed = await reconcileTelloyaSalesContext({
        token: input.token,
        enquiryId: input.enquiryId,
        operation: "confirm_location",
        locationId: decision.locationId,
        idempotencyKey: telloyaDemoDerivedRequestId(input.idempotencyKey, "confirm_location"),
      })
      if (!confirmed.ok) {
        return {
          exception: confirmed.exception ?? "confirm_operating_location",
          message: confirmed.message,
          locationConfirmed: false,
          authorityStatus: "skipped",
          authorityEvidencePersisted: false,
          nextStep: "Confirm the operating location in the offer workspace before preparing an official offer.",
        }
      }
      message = confirmed.message
      onboarding = await loadOnboarding(input.token, input.enquiryId)
      locationConfirmed = selectedLocationCount(onboarding) > 0
    } else if (decision.action === "create") {
      const created = await reconcileTelloyaSalesContext({
        token: input.token,
        enquiryId: input.enquiryId,
        operation: "create_location",
        locationName: handoff.locationName,
        country: handoff.country,
        idempotencyKey: telloyaDemoDerivedRequestId(input.idempotencyKey, "create_location"),
      })
      if (!created.ok) {
        return {
          exception: created.exception ?? "confirm_operating_location",
          message: created.message,
          locationConfirmed: false,
          authorityStatus: "skipped",
          authorityEvidencePersisted: false,
          nextStep: "Confirm the operating location in the offer workspace before preparing an official offer.",
        }
      }
      message = created.message
      onboarding = await loadOnboarding(input.token, input.enquiryId)
      locationConfirmed = selectedLocationCount(onboarding) > 0
    } else if (decision.action === "choose") {
      nextStep = locationChooseMessage(decision.reason)
    }
  }

  if (!onboarding?.supported || !onboarding.request?.customerId || !onboarding.request.businessId) {
    return {
      exception: locationConfirmed ? undefined : (bootstrap.exception ?? "confirm_operating_location"),
      message,
      locationConfirmed,
      authorityStatus: "skipped",
      authorityEvidencePersisted: false,
      nextStep: nextStep ?? "Finish linking the customer and business in the offer workspace before verifying authority.",
    }
  }

  const evidence = telloyaAuthorityEvidenceText(handoff)
  const membershipVersion = telloyaMembershipVersion(onboarding.businesses, onboarding.request.businessId)

  if (onboarding.membership === "verified") {
    authorityStatus = "verified"
  } else if (!handoff.authorityAttested) {
    authorityStatus = "pending"
    if (!nextStep) {
      nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
    }
  } else if (onboarding.membership === "revoked") {
    authorityStatus = "pending"
    if (!nextStep) nextStep = "Business authority has been withdrawn. Matching does not restore it."
  } else if (membershipVersion === null) {
    authorityStatus = "pending"
    if (!nextStep) {
      nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
    }
  } else if (onboarding.contactVerified) {
    try {
      const saved = await saveMembership({
        token: input.token,
        customerId: onboarding.request.customerId,
        businessId: onboarding.request.businessId,
        version: membershipVersion,
        status: "verified",
        evidence,
        requestId: telloyaDemoDerivedRequestId(input.idempotencyKey, "membership_verified"),
      })
      if (saved.status === "success" || saved.status === "replay") {
        authorityStatus = "verified"
        authorityEvidencePersisted = true
        message = "Saved. Demonstration completed and business authority recorded from verified contact evidence."
      } else if (saved.status === "denied") {
        authorityStatus = "pending"
        if (!nextStep) {
          nextStep = "Customer needs to verify their email or phone before official offer/acceptance. Attending a demonstration is not verified ownership."
        }
      } else if (saved.status === "reauth_required") {
        authorityStatus = "pending"
        if (!nextStep) nextStep = "Sign in again with a recent Admin session before confirming business authority."
      } else {
        authorityStatus = "pending"
        if (!nextStep) {
          nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
        }
      }
    } catch {
      authorityStatus = "pending"
      if (!nextStep) {
        nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
      }
    }
  } else {
    // Persist attestation as pending evidence for reuse after genuine contact verification.
    try {
      const saved = await saveMembership({
        token: input.token,
        customerId: onboarding.request.customerId,
        businessId: onboarding.request.businessId,
        version: membershipVersion,
        status: "pending",
        evidence,
        requestId: telloyaDemoDerivedRequestId(input.idempotencyKey, "membership_pending_evidence"),
      })
      if (saved.status === "success" || saved.status === "replay") {
        authorityStatus = "pending"
        authorityEvidencePersisted = true
        if (!nextStep) {
          nextStep = "Prepare and Approve & Send the personalised offer. The offer email includes Customer Portal access; mailbox proof happens when the customer signs in."
        }
      } else if (saved.status === "reauth_required") {
        authorityStatus = "pending"
        if (!nextStep) nextStep = "Sign in again with a recent Admin session before saving authority evidence."
      } else {
        authorityStatus = "pending"
        if (!nextStep) {
          nextStep = "Authority evidence could not be saved. Reload the enquiry and confirm offer details from the completed demonstration."
        }
      }
    } catch {
      authorityStatus = "pending"
      if (!nextStep) {
        nextStep = "Authority evidence could not be saved. Reload the enquiry and confirm offer details from the completed demonstration."
      }
    }
  }

  if (!locationConfirmed && !nextStep) {
    nextStep = "Confirm the operating location in the offer workspace before preparing an official offer."
  }

  return {
    exception: locationConfirmed ? undefined : (bootstrap.exception === "confirm_operating_location" || !bootstrap.exception
      ? "confirm_operating_location"
      : bootstrap.exception),
    message,
    locationConfirmed,
    authorityStatus,
    authorityEvidencePersisted,
    nextStep,
  }
}

/** Promote demo-attested pending membership to verified after genuine contact proof exists. */
export async function confirmTelloyaPendingAuthority(input: {
  token: string
  enquiryId: string
  idempotencyKey: string
}): Promise<{ ok: boolean; status: number; message: string }> {
  const onboarding = await loadOnboarding(input.token, input.enquiryId)
  if (!onboarding?.supported || !onboarding.request?.customerId || !onboarding.request.businessId) {
    return { ok: false, status: 409, message: "Link the customer and business before confirming authority from the demonstration." }
  }
  if (!onboarding.contactVerified) {
    return {
      ok: false,
      status: 403,
      message: "Customer needs to verify their email or phone before official offer/acceptance. Attending a demonstration is not verified ownership.",
    }
  }
  if (onboarding.membership === "verified") {
    return { ok: true, status: 200, message: "Business authority is already verified from the demonstration attestation." }
  }
  if (onboarding.membership === "revoked") {
    return { ok: false, status: 409, message: "Business authority has been withdrawn. Matching does not restore it." }
  }

  const membershipVersion = telloyaMembershipVersion(onboarding.businesses, onboarding.request.businessId)
  if (membershipVersion === null) {
    return { ok: false, status: 409, message: "Reload the enquiry before confirming business authority." }
  }

  let evidence: string | null = null
  try {
    const detail = await backend().rpc<Detail | { missing: true }>("admin_record_detail_v1", {
      p_token: tokenHash(input.token),
      p_entity: "business",
      p_id: onboarding.request.businessId,
    })
    if (detail && !("missing" in detail && detail.missing)) {
      const row = (detail as Detail).memberships.find(item =>
        item.customerId === onboarding.request!.customerId
        && item.businessId === onboarding.request!.businessId
      )
      evidence = row?.evidence ?? null
    }
  } catch {
    evidence = null
  }

  if (!isTelloyaDemoAuthorityEvidence(evidence)) {
    return {
      ok: false,
      status: 409,
      message: "No demo authority evidence is saved for this membership. Confirm authority from the membership record with fresh evidence.",
    }
  }

  try {
    const saved = await saveMembership({
      token: input.token,
      customerId: onboarding.request.customerId,
      businessId: onboarding.request.businessId,
      version: membershipVersion,
      status: "verified",
      evidence: evidence as string,
      requestId: input.idempotencyKey,
    })
    if (saved.status === "success" || saved.status === "replay") {
      return {
        ok: true,
        status: 200,
        message: "Business authority verified using the evidence saved at demo completion. No offer email was sent.",
      }
    }
    if (saved.status === "denied") {
      return {
        ok: false,
        status: 403,
        message: "Customer needs to verify their email or phone before official offer/acceptance. Attending a demonstration is not verified ownership.",
      }
    }
    if (saved.status === "reauth_required") {
      return { ok: false, status: 403, message: "Sign in again with a recent Admin session before confirming business authority." }
    }
    if (saved.status === "conflict") {
      return { ok: false, status: 409, message: "This membership has changed. Reload the enquiry before confirming authority." }
    }
    return { ok: false, status: 503, message: "We couldn’t confirm business authority. Reload the enquiry before trying again." }
  } catch {
    return { ok: false, status: 503, message: "We couldn’t confirm business authority. Reload the enquiry before trying again." }
  }
}
