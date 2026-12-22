import type { ReceptionistReviewLocation } from "./receptionist-review"
import type { SetupReceptionistReviewInput } from "./setup-centre"

export function receptionistReviewState(locations: readonly ReceptionistReviewLocation[]): SetupReceptionistReviewInput["state"] {
  if (locations.some(location => location.acceptanceStatus === "awaiting" && location.demonstrationStatus === "approval_requested" && location.internalQa === "passed")) return "approval_requested"
  if (locations.some(location => location.acceptanceStatus === "changes_requested")) return "changes_requested"
  if (
    locations.length > 0
    && locations.every(location => location.acceptanceStatus === "accepted")
    && locations.every(location => location.internalQa === "passed")
  ) return "accepted"
  if (locations.some(location => location.internalQa === "passed")) return "preparing"
  return "none"
}

export type ReceptionistConnectionMethod = "existing_forwarding" | "managed_business_number" | "unknown"

export function receptionistTestingPassed(locations: readonly ReceptionistReviewLocation[]): boolean {
  return locations.length > 0 && locations.every(location => location.internalQa === "passed")
}

export function receptionistMixedQa(locations: readonly ReceptionistReviewLocation[]): boolean {
  return locations.some(location => location.internalQa === "passed")
    && locations.some(location => location.internalQa === "needed")
}

export function receptionistReadyForCustomerReview(locations: readonly ReceptionistReviewLocation[]): boolean {
  const stage = receptionistReviewState(locations)
  return locations.some(location => (
    location.internalQa === "passed"
    && location.demonstrationStatus === "approval_requested"
    && location.acceptanceStatus === "awaiting"
  )) || (receptionistTestingPassed(locations) && (stage === "accepted" || stage === "changes_requested"))
}

export function receptionistReviewLead(
  businessName: string,
  locations: readonly ReceptionistReviewLocation[],
  connectionMethod: ReceptionistConnectionMethod,
): string {
  const stage = receptionistReviewState(locations)
  const testingPassed = receptionistTestingPassed(locations)
  const mixed = receptionistMixedQa(locations)
  if (stage === "accepted" && testingPassed) {
    if (connectionMethod === "managed_business_number") {
      return `${businessName} has approved this receptionist. Telloya handles number configuration and connection verification. Approval does not activate the service. It is not answering live calls.`
    }
    if (connectionMethod === "existing_forwarding") {
      return `${businessName} has approved this receptionist. Configure call forwarding with your telephone provider, then Telloya checks the connection. It is not answering live calls.`
    }
    return `${businessName} has approved this receptionist. Telloya will confirm the telephone connection next. Approval does not activate the service. It is not answering live calls.`
  }
  if (stage === "changes_requested" && testingPassed) {
    return `${businessName} asked for changes. The receptionist stays as it is until a revised version is ready to review, and it is not answering calls.`
  }
  if (stage === "approval_requested" && testingPassed) {
    return `${businessName} has passed internal testing. This review does not turn the receptionist on, and it is not answering live calls.`
  }
  if (mixed) {
    return `Some locations have passed internal testing. Others are still being prepared. Approval of one location does not activate the service, and it is not answering live calls.`
  }
  return "Our team is configuring and testing your receptionist. You'll be able to review it once these checks are complete. It is not answering live calls."
}

export function receptionistAcceptedNextStep(connectionMethod: ReceptionistConnectionMethod): string {
  if (connectionMethod === "managed_business_number") {
    return "Your approval is recorded. Telloya handles number configuration and connection verification. Approval does not activate the service. This receptionist is not answering live calls."
  }
  if (connectionMethod === "existing_forwarding") {
    return "Your approval is recorded. Configure call forwarding with your telephone provider, then Telloya checks the connection. This receptionist is not answering live calls."
  }
  return "Your approval is recorded. Telloya will confirm the telephone connection next. Approval does not activate the service. This receptionist is not answering live calls."
}

export function receptionistInternalTestPill(
  locations: readonly ReceptionistReviewLocation[],
): "passed" | "waiting" {
  const stage = receptionistReviewState(locations)
  if (receptionistTestingPassed(locations) && (stage === "approval_requested" || stage === "accepted")) return "passed"
  return "waiting"
}
