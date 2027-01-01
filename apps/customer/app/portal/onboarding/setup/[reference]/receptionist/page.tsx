import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import {
  receptionistInternalTestPill,
  receptionistReadyForCustomerReview,
  receptionistReviewLead,
} from "@/lib/portal/onboarding/receptionist-review-copy"
import { loadReceptionistReview } from "@/lib/portal/onboarding/receptionist-review"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { AccountUnavailableNotice } from "../../account-unavailable-notice"
import { accountDestinationFromLoadedStatus } from "@/lib/portal/onboarding/account-unavailable"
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
  const destination = accountDestinationFromLoadedStatus(loaded.status)
  if (destination === "login") redirect("/login")
  if (loaded.status !== "ready") return <AccountUnavailableNotice />
  const readyForReview = receptionistReadyForCustomerReview(loaded.locations)
  const lead = receptionistReviewLead(loaded.businessName, loaded.locations, loaded.connectionMethod)
  const pill = receptionistInternalTestPill(loaded.locations)
  return (
    <div className="setup-centre setup-centre-wide">
      <header className="ty-pagehead">
        <div>
          <p className="ty-crumb"><a href="/portal/onboarding/setup">Setup Centre</a> <span aria-hidden="true">/</span> Review</p>
          <p className="ty-eyebrow">Your personalised receptionist</p>
          <h1>{readyForReview ? "Review your receptionist" : "We're preparing your receptionist"}</h1>
          <p className="ty-sub">{lead}</p>
        </div>
        {pill === "passed" ? <p className="ty-pill">Internal test passed</p> : <p className="ty-pill ty-wait">Not live yet</p>}
      </header>
      <ReceptionistReviewForm
        reference={loaded.reference}
        businessName={loaded.businessName}
        locations={loaded.locations}
        connectionMethod={loaded.connectionMethod}
      />
    </div>
  )
}
