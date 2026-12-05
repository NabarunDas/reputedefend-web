import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { loadPreferenceReview } from "@/lib/portal/onboarding/preference-review-load"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { StateBanner, SupportLinks } from "@/components/portal-ui"
import { PreferenceReviewPage } from "./preference-review-page"

export const metadata = { title: "Your AI receptionist, ready for your review" }

export default async function SetupPreferenceReviewRoute({
  params,
}: {
  params: Promise<{ reference: string }>
}) {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  if (!commercialSetupHandoverReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const { reference } = await params
  if (!OFFER_REF.test(reference)) redirect("/portal/onboarding/setup")
  const loaded = await loadPreferenceReview(reference)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "active") redirect("/portal/telloya")
  if (loaded.status !== "ready") {
    return (
      <div className="setup-pref">
        <h1>Your AI receptionist, ready for your review</h1>
        <StateBanner tone="pending">
          We couldn&apos;t open this preference review just now. This does not change your payment status or turn a receptionist on.
        </StateBanner>
        <SupportLinks backHref="/portal/onboarding/setup" backLabel="Back to Setup Centre" />
      </div>
    )
  }
  return (
    <PreferenceReviewPage
      reference={loaded.reference}
      businessName={loaded.businessName}
      product={loaded.product}
      customerState={loaded.customerState}
      review={loaded.review}
      openChangeRequest={loaded.openChangeRequest}
    />
  )
}
