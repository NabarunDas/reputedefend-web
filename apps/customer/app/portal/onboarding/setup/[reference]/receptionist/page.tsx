import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadReceptionistReview, receptionistReviewState } from "@/lib/portal/onboarding/receptionist-review"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { ReceptionistReviewForm } from "./receptionist-review"

export const metadata = { title: "Review your receptionist" }

export default async function ReceptionistReviewPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled() || !commercialSetupHandoverReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const { reference } = await params
  const loaded = await loadReceptionistReview(decodeURIComponent(reference))
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status !== "ready") redirect("/portal/onboarding/setup")
  const stage = receptionistReviewState(loaded.locations)
  const testingPassed = loaded.locations.length > 0 && loaded.locations.every(location => location.internalQa === "passed")
  const readyForReview = testingPassed && (stage === "approval_requested" || stage === "accepted" || stage === "changes_requested")
  const lead = stage === "accepted" && testingPassed
    ? `${loaded.businessName} has approved this receptionist. Configure call forwarding with your telephone provider, then Telloya checks the connection. It is not answering live calls.`
    : stage === "changes_requested" && testingPassed
      ? `${loaded.businessName} asked for changes. The receptionist stays as it is until a revised version is ready to review, and it is not answering calls.`
      : stage === "approval_requested" && testingPassed
        ? `${loaded.businessName} has passed internal testing. This review does not turn the receptionist on, and it is not answering live calls.`
        : "Our team is configuring and testing your receptionist. You'll be able to review it once these checks are complete. It is not answering live calls."
  return (
    <div className="setup-centre setup-centre-wide">
      <header className="ty-pagehead">
        <div>
          <p className="ty-crumb"><a href="/portal/onboarding/setup">Setup Centre</a> <span aria-hidden="true">/</span> Review</p>
          <p className="ty-eyebrow">Your personalised receptionist</p>
          <h1>{readyForReview ? "Review your receptionist" : "We're preparing your receptionist"}</h1>
          <p className="ty-sub">{lead}</p>
        </div>
        {testingPassed && (stage === "approval_requested" || stage === "accepted") ? <p className="ty-pill">Internal test passed</p> : <p className="ty-pill ty-wait">Not live yet</p>}
      </header>
      <ReceptionistReviewForm reference={loaded.reference} businessName={loaded.businessName} locations={loaded.locations} />
    </div>
  )
}
