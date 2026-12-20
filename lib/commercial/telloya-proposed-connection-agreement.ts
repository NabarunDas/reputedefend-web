/**
 * Minimal redline of the approved hosted agreement
 * TELLOYA-REVIEW-2026-11-28-B, represented in-repo by
 * telloya-approved-agreement-fixture.ts.
 *
 * Compare the redline against the hosted commercial_agreement_versions row
 * for TELLOYA-REVIEW-2026-11-28-B before owner approval. This is not an
 * approved agreement. Do not insert it as APPROVED, do not change the live
 * -B version, and do not alter already accepted agreements.
 */

import {
  telloyaApprovedAgreementBody,
  telloyaApprovedAgreementCancellation,
  telloyaApprovedAgreementConfirmations,
} from "./telloya-approved-agreement-fixture"

export const telloyaProposedAgreementStatus = "PROPOSED_FOR_OWNER_APPROVAL" as const

export const telloyaProposedExistingNumberVersionRef = "TELLOYA-REVIEW-2026-12-20-EXISTING-PROPOSED"
export const telloyaProposedManagedNumberVersionRef = "TELLOYA-REVIEW-2026-12-20-MBN-PROPOSED"

export const telloyaProposedAgreementTitle = "Telloya — Paid Service Agreement"

export const telloyaProposedAgreementCancellation = telloyaApprovedAgreementCancellation

export const telloyaProposedExistingNumberConfirmations = telloyaApprovedAgreementConfirmations

export const telloyaProposedManagedNumberConfirmations = [
  telloyaApprovedAgreementConfirmations[0],
  telloyaApprovedAgreementConfirmations[1],
  {
    key: "managed_number_duty",
    label: "I understand Telloya will provide a dedicated business number and I do not configure call forwarding with my telephone provider.",
  },
] as const

function replaceOnce(source: string, from: string, to: string): string {
  const index = source.indexOf(from)
  if (index < 0) {
    throw new Error("Approved Telloya agreement fixture is missing an expected fragment for the proposed redline")
  }
  if (source.indexOf(from, index + from.length) >= 0) {
    throw new Error("Approved Telloya agreement fixture repeats a fragment the proposed redline must replace once")
  }
  return source.slice(0, index) + to + source.slice(index + from.length)
}

function redline(source: string, replacements: ReadonlyArray<readonly [string, string]>): string {
  return replacements.reduce((body, [from, to]) => replaceOnce(body, from, to), source)
}

const proposedVersionLine = (versionRef: string) =>
  `12.1 Agreement version ${versionRef}. This version is proposed for owner approval and is not in force until it is approved and named on an issued offer.`

export const telloyaProposedExistingNumberBody = redline(telloyaApprovedAgreementBody, [
  [
    "4.1 Telloya may record one receptionist number and forwarding instructions for the subscribed location.",
    "4.1 This offer keeps the customer's existing telephone number. Telloya may record one receptionist number and forwarding instructions for the subscribed location.",
  ],
  [
    "12.1 Agreement version TELLOYA-REVIEW-2026-11-28-B.",
    proposedVersionLine(telloyaProposedExistingNumberVersionRef),
  ],
])

export const telloyaProposedManagedNumberBody = redline(telloyaApprovedAgreementBody, [
  [
    " It handles calls only within the configuration an administrator has recorded for that location. The standard subscription includes one receptionist telephone number for that location.",
    " It handles calls only within the configuration an administrator has recorded for that location.",
  ],
  [
    " Activation follows the recorded setup sequence for the subscription. The customer enables telephone forwarding at the customer's own telephone provider only when Telloya asks. Recording a number or forwarding instructions does not enable forwarding and does not make the service live.",
    " Activation follows the recorded setup sequence for the subscription. The customer does not configure call forwarding with their telephone provider for this connection method.",
  ],
  [
    " For a standard plan that amount is the plan price plus £9.99 for each confirmed Guard location on that offer.",
    " For a standard plan that amount is the plan price, plus £9.99 for each confirmed Guard location on that offer, plus £9.99 when Managed Business Number is named on that offer.",
  ],
  [
    "2.2 Basic includes 120 minutes, Growth includes 300 minutes, and Pro includes 500 minutes in each monthly billing period. Custom included minutes are only those stated on the approved quotation.",
    "2.2 Basic includes 120 AI receptionist minutes, Growth includes 300 AI receptionist minutes, and Pro includes 500 AI receptionist minutes in each monthly billing period. Custom included minutes are only those stated on the approved quotation. AI receptionist minutes are not mobile routing minutes.",
  ],
  [
    "2.3 Included minutes that are not used in a monthly billing period expire at the end of that period and do not roll over.",
    "2.3 Included AI receptionist minutes that are not used in a monthly billing period expire at the end of that period and do not roll over.",
  ],
  [
    "3.1 Additional minutes are charged at £0.25 per minute only when the customer has explicitly opted in on that offer and has accepted a hard spending cap for the period.",
    "3.1 Additional AI receptionist minutes are charged at £0.25 per minute only when the customer has explicitly opted in on that offer and has accepted a hard spending cap for the period. Optional extra AI receptionist minutes do not purchase additional mobile routing minutes.",
  ],
  [
    `**4. Numbers and forwarding**
4.1 Telloya may record one receptionist number and forwarding instructions for the subscribed location. The customer remains responsible for the customer's existing telephone service and for switching forwarding on or off at that provider.
4.2 The number-owner record may reserve a number for the business. Correction or release of a reserved number follows ProfileRelaunch's recorded process and is not automatic by this agreement alone.`,
    `**4. Numbers and connection — Managed Business Number**
4.1 This offer includes Managed Business Number at £9.99 per month. Telloya arranges a dedicated UK business number and connects it to the mobile the customer already uses. The customer does not configure call forwarding with their telephone provider for this connection method.
4.2 Managed Business Number includes 1,000 mobile routing minutes in each monthly billing period. Those minutes are a separate allowance from the AI receptionist minutes named in clause 2.2. Unused mobile routing minutes expire at the end of the period and do not roll over.
4.3 Calls to the dedicated business number ring the customer's existing mobile first. If the customer cannot answer, Telloya answers, subject to the AI receptionist minutes named on the offer. Once the mobile routing allowance is exhausted, calls route directly to the AI receptionist, subject to that same AI receptionist allowance.
4.4 Optional extra AI receptionist minutes authorised under clause 3 do not add mobile routing minutes.
4.5 The number-owner record may reserve a number for the business. Correction or release of a reserved number follows ProfileRelaunch's recorded process and is not automatic by this agreement alone.`,
  ],
  [
    " Changing Guard locations or plan after acceptance requires a new offer.",
    " Changing Guard locations, Managed Business Number, or plan after acceptance requires a new offer.",
  ],
  [
    "8.3 The customer agrees to the monthly GBP price shown on the offer and to forward calls only when Telloya asks.",
    "8.3 The customer agrees to the monthly GBP price shown on the offer. The customer does not configure call forwarding for a Managed Business Number.",
  ],
  [
    "12.1 Agreement version TELLOYA-REVIEW-2026-11-28-B.",
    proposedVersionLine(telloyaProposedManagedNumberVersionRef),
  ],
])

if (!telloyaProposedExistingNumberBody.includes(telloyaProposedAgreementCancellation)) {
  throw new Error("Proposed existing-number agreement must embed cancellation_text")
}
if (!telloyaProposedManagedNumberBody.includes(telloyaProposedAgreementCancellation)) {
  throw new Error("Proposed Managed Business Number agreement must embed cancellation_text")
}
