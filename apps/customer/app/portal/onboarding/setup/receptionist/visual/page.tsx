import { notFound } from "next/navigation"
import type { ReceptionistReviewLocation } from "@/lib/portal/onboarding/receptionist-review"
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

export default async function ReceptionistVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const accepted = params.state === "accepted"
  const waiting = params.state === "waiting"
  return (
    <div className="setup-centre setup-centre-wide">
      <p className="telloya-synthetic-banner">Synthetic preview. This receptionist is not answering live calls.</p>
      <header className="ty-pagehead">
        <div>
          <p className="ty-crumb"><a href="/portal/onboarding/setup/visual?state=approval">Setup Centre</a> <span aria-hidden="true">/</span> Review</p>
          <p className="ty-eyebrow">Your personalised receptionist</p>
          <h1>{waiting ? "We're preparing your receptionist" : "Review your receptionist"}</h1>
          <p className="ty-sub">{waiting
            ? "Our team is configuring and testing your receptionist. You'll be able to review it once these checks are complete. It is not answering live calls."
            : "Check the configuration agreed during your demonstration."}</p>
        </div>
        {waiting ? <p className="ty-pill ty-wait">Not live yet</p> : <p className="ty-pill">Internal test passed</p>}
      </header>
      <ReceptionistReviewForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={waiting ? [] : [{
          ...location,
          acceptanceStatus: accepted ? "accepted" : "awaiting",
        }]}
      />
    </div>
  )
}
