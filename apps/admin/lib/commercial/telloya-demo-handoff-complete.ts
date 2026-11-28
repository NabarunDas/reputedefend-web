import "server-only"
import { backend, tokenHash } from "../auth/backend"
import type { OnboardingView } from "./onboarding"
import {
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
}

type MembershipResult = { status: string }

/**
 * After COMPLETED demo: bootstrap sales context, confirm one voice location from the
 * handoff form when still needed, and verify membership only when contact proof already
 * exists and Admin attested authority. Never treats demo attendance as ownership.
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
    return { exception: bootstrap.exception, message: bootstrap.message }
  }

  let locationConfirmed = bootstrap.exception !== "confirm_operating_location"
  let authorityStatus: TelloyaDemoHandoffResult["authorityStatus"] = "skipped"
  let nextStep: string | undefined
  let message = bootstrap.message

  const handoff = input.handoff
  if (handoff && bootstrap.exception === "confirm_operating_location") {
    const created = await reconcileTelloyaSalesContext({
      token: input.token,
      enquiryId: input.enquiryId,
      operation: "create_location",
      locationName: handoff.locationName,
      country: handoff.country,
      idempotencyKey: telloyaDemoDerivedRequestId(input.idempotencyKey, "create_location"),
    })
    if (created.ok) {
      locationConfirmed = true
      message = created.message
    } else {
      return {
        exception: created.exception ?? "confirm_operating_location",
        message: created.message,
        locationConfirmed: false,
        authorityStatus: "skipped",
        nextStep: "Confirm the operating location in the offer workspace before preparing an official offer.",
      }
    }
  }

  if (!handoff) {
    return {
      exception: bootstrap.exception,
      message,
      locationConfirmed,
      authorityStatus: "skipped",
      nextStep: locationConfirmed
        ? undefined
        : "Confirm the operating location in the offer workspace before preparing an official offer.",
    }
  }

  let onboarding: OnboardingView | null = null
  try {
    onboarding = await backend().rpc<OnboardingView | null>("admin_commercial_onboarding_v1", {
      p_token: tokenHash(input.token),
      p_enquiry: input.enquiryId,
    })
  } catch {
    onboarding = null
  }

  if (!onboarding?.supported || !onboarding.request?.customerId || !onboarding.request.businessId) {
    return {
      exception: bootstrap.exception,
      message,
      locationConfirmed,
      authorityStatus: "skipped",
      nextStep: "Finish linking the customer and business in the offer workspace before verifying authority.",
    }
  }

  const selected = onboarding.locations.filter(item => item.selected)
  locationConfirmed = selected.length > 0 || locationConfirmed

  if (onboarding.membership === "verified") {
    authorityStatus = "verified"
  } else if (!handoff.authorityAttested) {
    authorityStatus = "pending"
    nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
  } else if (!onboarding.contactVerified) {
    authorityStatus = "pending"
    nextStep = "Customer needs to verify their email or phone before official offer/acceptance. Attending a demonstration is not verified ownership."
  } else if (onboarding.membership === "revoked") {
    authorityStatus = "pending"
    nextStep = "Business authority has been withdrawn. Matching does not restore it."
  } else {
    const membershipVersion = telloyaMembershipVersion(onboarding.businesses, onboarding.request.businessId)
    if (membershipVersion === null) {
      authorityStatus = "pending"
      nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
    } else {
      try {
        const saved = await backend().rpc<MembershipResult>("admin_membership_save_v1", {
          p_token: tokenHash(input.token),
          p_customer: onboarding.request.customerId,
          p_business: onboarding.request.businessId,
          p_version: membershipVersion,
          p_status: "verified",
          p_evidence: telloyaAuthorityEvidenceText(handoff),
          p_request: telloyaDemoDerivedRequestId(input.idempotencyKey, "membership_verified"),
        })
        if (saved.status === "success" || saved.status === "replay") {
          authorityStatus = "verified"
          message = "Saved. Demonstration completed and business authority recorded from verified contact evidence."
        } else if (saved.status === "denied") {
          authorityStatus = "pending"
          nextStep = "Customer needs to verify their email or phone before official offer/acceptance. Attending a demonstration is not verified ownership."
        } else if (saved.status === "reauth_required") {
          authorityStatus = "pending"
          nextStep = "Sign in again with a recent Admin session before confirming business authority."
        } else {
          authorityStatus = "pending"
          nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
        }
      } catch {
        authorityStatus = "pending"
        nextStep = "Confirm business authority with verified customer contact evidence before Approve & Send."
      }
    }
  }

  return {
    exception: locationConfirmed ? undefined : (bootstrap.exception ?? "confirm_operating_location"),
    message,
    locationConfirmed,
    authorityStatus,
    nextStep,
  }
}
