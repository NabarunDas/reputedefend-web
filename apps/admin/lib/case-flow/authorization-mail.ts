/**
 * Whether the customer has actually been asked to accept an agreement.
 *
 * An OPEN customer action is not contact. Admin must review and send the
 * dedicated authorization request before the case can wait on the customer.
 */

import type { CaseFlowCommunicationFact, CaseFlowCustomerActionFact, CaseFlowFacts, CaseNextActionId } from "./model"

const FAILED_DELIVERY = new Set([
  "BOUNCED",
  "TRANSIENT_BOUNCE",
  "UNDETERMINED_BOUNCE",
  "COMPLAINED",
  "SUPPRESSED",
  "FAILED",
])

export type AuthorizationMailState =
  | "NOT_DRAFTED"
  | "DRAFTED"
  | "REVIEWED"
  | "AWAITING_PROVIDER"
  | "ACCEPTANCE_UNKNOWN"
  | "DELIVERED"
  | "FAILED"

export type AuthorizationNext = {
  id: CaseNextActionId
  reasonCodes: string[]
  description?: string
}

function newest(rows: CaseFlowCommunicationFact[]): CaseFlowCommunicationFact | null {
  if (rows.length === 0) return null
  return rows.reduce((latest, row) => (row.draftedAt > latest.draftedAt ? row : latest))
}

function authorizationMessages(
  facts: CaseFlowFacts,
  action: CaseFlowCustomerActionFact,
): CaseFlowCommunicationFact[] {
  const linked = facts.communications.filter(
    row => row.templateKey === "CASE_UPDATE" && row.customerActionId === action.id,
  )
  if (linked.length > 0) return linked
  const unscoped = facts.communications.filter(
    row => row.templateKey === "CASE_UPDATE" && (row.customerActionId == null || row.customerActionId === ""),
  )
  return unscoped
}

export function authorizationMailState(
  facts: CaseFlowFacts,
  action: CaseFlowCustomerActionFact,
): AuthorizationMailState {
  const latest = newest(authorizationMessages(facts, action))
  if (!latest) return "NOT_DRAFTED"
  const delivery = latest.deliveryStatus
  if (delivery && FAILED_DELIVERY.has(delivery)) return "FAILED"
  if (delivery === "DELIVERED") return "DELIVERED"
  if (delivery === "ACCEPTANCE_UNKNOWN") return "ACCEPTANCE_UNKNOWN"
  if (delivery === "PROVIDER_ACCEPTED" || latest.lifecycle === "QUEUED") return "AWAITING_PROVIDER"
  if (latest.lifecycle === "REVIEWED") return "REVIEWED"
  if (latest.lifecycle === "DRAFT") return "DRAFTED"
  if (latest.lifecycle === "CANCELLED") return "NOT_DRAFTED"
  return "NOT_DRAFTED"
}

export function authorizationDispatchAction(
  facts: CaseFlowFacts,
  kind: "SERVICE_AGREEMENT" | "CASE_MANAGEMENT_PERMISSION",
): AuthorizationNext {
  const action = facts.customerActions.find(
    row => row.kind === "AGREEMENT_ACCEPTANCE" && row.agreementKind === kind && row.status === "OPEN",
  )
  const waitId = kind === "SERVICE_AGREEMENT" ? "WAIT_FOR_SERVICE_AGREEMENT" : "WAIT_FOR_CASE_PERMISSION"
  const waitReason = kind === "SERVICE_AGREEMENT" ? "SERVICE_AGREEMENT_ISSUED" : "CASE_PERMISSION_ISSUED"
  const noun = kind === "SERVICE_AGREEMENT" ? "service agreement" : "case-management permission"
  if (!action) {
    return kind === "SERVICE_AGREEMENT"
      ? { id: "ISSUE_SERVICE_AGREEMENT", reasonCodes: ["SERVICE_AGREEMENT_NOT_ISSUED"] }
      : { id: "ISSUE_CASE_PERMISSION", reasonCodes: ["CASE_PERMISSION_NOT_ISSUED"] }
  }
  const state = authorizationMailState(facts, action)
  if (state === "NOT_DRAFTED" || state === "DRAFTED") {
    return {
      id: "REVIEW_AUTHORIZATION_REQUEST",
      reasonCodes: ["AUTHORIZATION_EMAIL_UNSENT"],
      description:
        `The ${noun} is ready, but the customer has not been emailed. Review the drafted request and send it. The portal action existing is not the same as delivery.`,
    }
  }
  if (state === "REVIEWED") {
    return {
      id: "SEND_AUTHORIZATION_REQUEST",
      reasonCodes: ["AUTHORIZATION_EMAIL_REVIEWED"],
      description:
        `The ${noun} request has been reviewed and is ready to queue. Sending it is what contacts the customer.`,
    }
  }
  if (state === "ACCEPTANCE_UNKNOWN") {
    return {
      id: "RECONCILE_EMAIL_DELIVERY",
      reasonCodes: ["AUTHORIZATION_EMAIL_ACCEPTANCE_UNKNOWN"],
      description:
        "The email provider was called but acceptance is unknown. Reconcile that outcome before treating the customer as contacted or sending again.",
    }
  }
  if (state === "AWAITING_PROVIDER") {
    return {
      id: "WAIT_FOR_EMAIL_DELIVERY",
      reasonCodes: ["AUTHORIZATION_EMAIL_QUEUED"],
      description:
        `The ${noun} request is with the email provider. Accepted by the provider is not delivery, so the customer cannot yet be treated as waiting.`,
    }
  }
  if (state === "FAILED") {
    return {
      id: "RECOVER_CUSTOMER_CONTACT",
      reasonCodes: ["AUTHORIZATION_EMAIL_FAILED"],
      description:
        `The ${noun} request did not reach the customer. Sending the same message to the same address again will not work.`,
    }
  }
  return {
    id: waitId,
    reasonCodes: [waitReason, "AUTHORIZATION_EMAIL_DELIVERED"],
    description:
      `The ${noun} request was delivered. The customer has not accepted it yet.`,
  }
}
