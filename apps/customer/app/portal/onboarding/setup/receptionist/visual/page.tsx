import { notFound } from "next/navigation"
import type { ReceptionistReviewLocation } from "@/lib/portal/onboarding/receptionist-review"
import {
  receptionistInternalTestPill,
  receptionistReadyForCustomerReview,
  receptionistReviewLead,
  type ReceptionistConnectionMethod,
} from "@/lib/portal/onboarding/receptionist-review-copy"
import { AccountUnavailableNotice } from "../../account-unavailable-notice"
import { ReceptionistReviewForm } from "../../[reference]/receptionist/receptionist-review"

export const metadata = { title: "Receptionist review visual" }

const location: ReceptionistReviewLocation = {
  locationId: "a033a000-0000-4000-8000-000000000024",
  locationName: "ABC Plumbing",
  configurationVersion: 1,
  internalQa: "passed",
  demonstrationStatus: "approval_requested",
  arrangedFor: null,
  acceptanceStatus: "awaiting",
  acceptanceComment: null,
  provisionState: "AWAITING_CONFIRMATION",
  snapshotAttestationId: "a033a000-0000-4000-8000-0000000000aa",
  approvalCycleSeq: 3,
  receptionistName: "Suzzane",
  snapshot: {
    greeting: "Good morning, ABC Plumbing, Suzzane speaking. How can I help?",
    voice: "Female",
    recordedVoice: "Harbour",
    personality: "Calm and direct",
    language: "English",
    accent: "British",
    hours: "Monday to Friday, 8am to 5pm.",
    hoursNote: "Closed on bank holidays.",
    outOfHours: "Take a message. Do not promise a visit time or a return call.",
    callerFields: ["Caller name", "Telephone number", "Job address"],
    services: ["Emergency callouts", "Boiler servicing"],
    faqs: [{ question: "What areas do you cover?", answer: "The local area agreed during setup." }],
    handling: "Take a message. Do not promise a visit time.",
    callback: "Ask for the caller’s name, number, and the job they need.",
    urgent: "For an active leak, take the address and mark the message urgent.",
    notifications: "Email to the business address on the account.",
    missing: [],
    complete: true,
  },
}

function connectionMethod(value: string | undefined): ReceptionistConnectionMethod {
  if (value === "managed_business_number" || value === "existing_forwarding" || value === "unknown") return value
  return "existing_forwarding"
}

export default async function ReceptionistVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string; method?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const accepted = params.state === "accepted"
  const waiting = params.state === "waiting"
  const mixed = params.state === "mixed"
  if (params.state === "unavailable") {
    return (
      <div>
        <p className="telloya-synthetic-banner">Synthetic preview. This is not a customer record.</p>
        <AccountUnavailableNotice />
      </div>
    )
  }
  const method = connectionMethod(params.method)
  const locations = waiting
    ? []
    : mixed
      ? [
        { ...location, locationName: "Main depot", acceptanceStatus: "accepted" as const },
        {
          ...location,
          locationId: "a033a000-0000-4000-8000-000000000025",
          locationName: "Showroom",
          internalQa: "needed" as const,
          demonstrationStatus: "not_arranged" as const,
          acceptanceStatus: "awaiting" as const,
          snapshot: null,
        },
      ]
      : [{
        ...location,
        acceptanceStatus: accepted ? "accepted" as const : "awaiting" as const,
      }]
  const readyForReview = receptionistReadyForCustomerReview(locations)
  const lead = waiting
    ? receptionistReviewLead("ABC Plumbing", [], method)
    : receptionistReviewLead("ABC Plumbing", locations, method)
  const pill = receptionistInternalTestPill(locations)
  return (
    <div className="setup-centre setup-centre-wide">
      <p className="telloya-synthetic-banner">Synthetic preview. This receptionist is not answering live calls.</p>
      <header className="ty-pagehead">
        <div>
          <p className="ty-crumb"><a href="/portal/onboarding/setup/visual?state=approval">Setup Centre</a> <span aria-hidden="true">/</span> Review</p>
          <p className="ty-eyebrow">Your personalised receptionist</p>
          <h1>{readyForReview ? "Review your receptionist" : "We're preparing your receptionist"}</h1>
          <p className="ty-sub">{lead}</p>
        </div>
        {pill === "passed" ? <p className="ty-pill">Internal test passed</p> : <p className="ty-pill ty-wait">Not live yet</p>}
      </header>
      <ReceptionistReviewForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={locations}
        connectionMethod={method}
      />
    </div>
  )
}
