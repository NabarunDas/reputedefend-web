import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadReceptionistReview } from "@/lib/portal/onboarding/receptionist-review"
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
  return (
    <div className="setup-centre">
      <header className="setup-centre-plain-hero">
        <p className="setup-centre-kicker">{loaded.product}</p>
        <h1>Your receptionist is ready for review</h1>
        <p className="lead">{loaded.businessName} has passed internal testing. This review does not turn the receptionist on, and it is not answering live calls.</p>
      </header>
      <ReceptionistReviewForm reference={loaded.reference} businessName={loaded.businessName} locations={loaded.locations} />
    </div>
  )
}
