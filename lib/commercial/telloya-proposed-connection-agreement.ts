/**
 * Proposed redline of the hosted DEV agreement TELLOYA-REVIEW-2026-11-28-B.
 *
 * Baseline: lib/commercial/telloya-hosted-approved-agreement.ts, captured from
 * public.commercial_agreement_versions on profilerelaunch-dev on 2026-12-20.
 * Amend only sections 2, 3, 4, 5 and 8. Cancellation, refund, privacy,
 * liability and unrelated terms stay as hosted. Owner-approved wording. The
 * versioned migration inserts this as APPROVED for new offers only. Do not
 * apply that migration from this change. Do not change the live -B row. Do
 * not alter already issued or accepted offers.
 */

import {
  telloyaHostedApprovedAgreementBody,
  telloyaHostedApprovedAgreementCancellation,
  telloyaHostedApprovedAgreementConfirmations,
  telloyaHostedApprovedAgreementTitle,
} from "./telloya-hosted-approved-agreement"

export const telloyaProposedAgreementStatus = "APPROVED" as const
export const telloyaProposedAgreementVersionRef = "TELLOYA-REVIEW-2026-12-20-C"
export const telloyaProposedAgreementTitle = telloyaHostedApprovedAgreementTitle
export const telloyaProposedAgreementCancellation = telloyaHostedApprovedAgreementCancellation

export const telloyaProposedAgreementConfirmations = [
  telloyaHostedApprovedAgreementConfirmations[0],
  telloyaHostedApprovedAgreementConfirmations[1],
  {
    key: "connection_duty",
    label:
      "I will follow the telephone connection method named on this offer. If it keeps my existing number, I will forward calls only when Telloya asks. If it includes Managed Business Number, I will not configure call forwarding with my telephone provider.",
  },
] as const

function replaceOnce(source: string, from: string, to: string): string {
  const index = source.indexOf(from)
  if (index < 0) {
    throw new Error("Hosted Telloya agreement is missing an expected fragment for the proposed redline")
  }
  if (source.indexOf(from, index + from.length) >= 0) {
    throw new Error("Hosted Telloya agreement repeats a fragment the proposed redline must replace once")
  }
  return source.slice(0, index) + to + source.slice(index + from.length)
}

export const telloyaProposedAgreementReplacements = [
  [
    "2.1 Telloya is an AI receptionist configured for the named business. The standard Basic, Growth or Pro plan covers one operating location and one associated receptionist telephone number, subject to setup and number availability. A separately approved Custom quote may describe a different configuration.",
    "2.1 Telloya is an AI receptionist configured for the named business. The standard Basic, Growth or Pro plan covers one operating location and one associated receptionist telephone number, subject to setup and number availability. A separately approved Custom quote may describe a different configuration. The accepted offer names the telephone connection method: either your existing number using call forwarding, or a Telloya Managed Business Number.",
  ],
  [
    "2.3 A phone number reservation, a successful payment, or saved forwarding instructions do not make the receptionist live. We will communicate the setup steps and confirm readiness. You are responsible for enabling or disabling call forwarding through your own telephone provider when instructed.",
    "2.3 A phone number reservation, a successful payment, or saved forwarding or routing instructions do not make the receptionist live. We will communicate the setup steps and confirm readiness. If the accepted offer keeps your existing number, you are responsible for enabling or disabling call forwarding through your own telephone provider when instructed. If the accepted offer includes Managed Business Number, we arrange a dedicated UK business number connected to the mobile you already use, and you do not configure call forwarding with your telephone provider for that connection method. When Managed Business Number is included, calls to the dedicated business number ring your existing mobile first. If you cannot answer, Telloya answers, subject to the AI receptionist minutes named on the offer. Once the mobile routing allowance is exhausted, calls route directly to the AI receptionist, subject to that same AI receptionist allowance.",
  ],
  [
    "3.1 The monthly subscription price is the GBP amount displayed in your accepted offer. The standard published base prices are Basic £49 (120 minutes), Growth £79 (300 minutes) and Pro £120 (500 minutes) per monthly billing period. Custom prices and minutes exist only where agreed in a separate approved quotation.",
    "3.1 The monthly subscription price is the GBP amount displayed in your accepted offer. The standard published base prices are Basic £49 (120 AI receptionist minutes), Growth £79 (300 AI receptionist minutes) and Pro £120 (500 AI receptionist minutes) per monthly billing period. Custom prices and AI receptionist minutes exist only where agreed in a separate approved quotation. AI receptionist minutes are not mobile routing minutes.",
  ],
  [
    "3.2 Optional Relaunch Guard is charged at £9.99 each month for each confirmed Guard location listed in your accepted offer. A Guard-only location does not receive a Telloya receptionist or its own receptionist telephone number.",
    "3.2 Optional Relaunch Guard is charged at £9.99 each month for each confirmed Guard location listed in your accepted offer. A Guard-only location does not receive a Telloya receptionist or its own receptionist telephone number. Optional Managed Business Number is charged at £9.99 each month when named on the accepted offer. It includes 1,000 mobile routing minutes in each monthly billing period. Those mobile routing minutes are a separate allowance from the AI receptionist minutes in clause 3.1. Unused mobile routing minutes expire at the end of the period and do not roll over. Additional AI receptionist minutes do not increase the mobile routing allowance.",
  ],
  [
    "3.3 The accepted offer identifies your plan, location coverage, any Guard quantity and the total. Enquiry selections or expressions of interest do not constitute a purchase. Minutes left unused at the end of the period expire and do not roll over.",
    "3.3 The accepted offer identifies your plan, location coverage, any Guard quantity, whether Managed Business Number is included, and the total. Enquiry selections or expressions of interest do not constitute a purchase. Unused AI receptionist minutes expire at the end of the period and do not roll over.",
  ],
  [
    "4.1 Additional minutes are priced at £0.25 per minute, but we may charge for them only if you expressly opt in and accept a hard monetary spending cap for the relevant billing period. The cap is a maximum amount you authorise, not an amount automatically charged.",
    "4.1 Additional AI receptionist minutes are priced at £0.25 per minute, but we may charge for them only if you expressly opt in and accept a hard monetary spending cap for the relevant billing period. The cap is a maximum amount you authorise, not an amount automatically charged. Optional extra AI receptionist minutes do not purchase additional mobile routing minutes and do not increase the mobile routing allowance.",
  ],
  [
    "5.2 The subscription renews monthly until cancelled in accordance with section 6. We will not silently increase an accepted subscription amount or add Guard locations without the necessary accepted change.",
    "5.2 The subscription renews monthly until cancelled in accordance with section 6. We will not silently increase an accepted subscription amount, add Guard locations, or add or remove Managed Business Number without the necessary accepted change.",
  ],
  [
    "8.1 The person accepting confirms they are authorised to bind the business. You will provide accurate business information, confirm that your use and forwarding arrangements are lawful, and inform us promptly of material changes.",
    "8.1 The person accepting confirms they are authorised to bind the business. You will provide accurate business information, confirm that your use and telephone connection arrangements are lawful, and inform us promptly of material changes.",
  ],
  [
    "8.2 You are responsible for your own carrier subscription, outgoing call charges and decisions following a lead summary. Do not ask the receptionist to make misleading claims or collect unnecessary sensitive personal information.",
    "8.2 You are responsible for your own carrier subscription, outgoing call charges and decisions following a lead summary. If the accepted offer keeps your existing number, you remain responsible for that telephone service and for switching forwarding on or off at that provider when instructed. If the accepted offer includes Managed Business Number, you remain responsible for the mobile that rings first and you do not configure call forwarding for the dedicated business number. Do not ask the receptionist to make misleading claims or collect unnecessary sensitive personal information.",
  ],
] as const satisfies ReadonlyArray<readonly [string, string]>

export const telloyaProposedAgreementBody = telloyaProposedAgreementReplacements.reduce(
  (body, [from, to]) => replaceOnce(body, from, to),
  telloyaHostedApprovedAgreementBody,
)

if (!telloyaProposedAgreementBody.includes(telloyaProposedAgreementCancellation)) {
  throw new Error("Proposed connection agreement must embed hosted cancellation_text")
}
