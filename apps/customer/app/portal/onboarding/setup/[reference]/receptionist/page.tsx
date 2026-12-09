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
  const heading = stage === "accepted"
    ? "Telephone connection comes next"
    : stage === "changes_requested"
      ? "Changes are being made"
      : stage === "preparing"
        ? "Your receptionist is being prepared"
        : "Your receptionist is ready for review"
  const lead = stage === "accepted"
    ? `${loaded.businessName} has approved this receptionist. Configure call forwarding with your telephone provider, then Telloya checks the connection. It is not answering live calls.`
    : stage === "changes_requested"
      ? `${loaded.businessName} asked for changes. The receptionist stays as it is until a revised version is ready to review, and it is not answering calls.`
      : stage === "preparing"
        ? `${loaded.businessName} is still being prepared for review. It is not answering calls.`
        : `${loaded.businessName} has passed internal testing. This review does not turn the receptionist on, and it is not answering live calls.`
  return (
    <div className="setup-centre setup-centre-wide">
      <header className="setup-centre-plain-hero">
        <p className="setup-centre-kicker">{loaded.product}</p>
        <h1>{heading}</h1>
        <p className="lead">{lead}</p>
      </header>
      <ReceptionistReviewForm reference={loaded.reference} businessName={loaded.businessName} locations={loaded.locations} />
      <p className="setup-centre-back"><a href="/portal/onboarding/setup">Back to setup</a></p>
    </div>
  )
}
