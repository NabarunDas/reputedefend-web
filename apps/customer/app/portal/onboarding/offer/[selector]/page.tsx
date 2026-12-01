import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import {
  commercialCheckoutEnabled,
  commercialOfferAcceptEnabled,
  commercialOfferReadEnabled,
  telloyaAmendmentEnabled,
} from "@/lib/portal/onboarding/flag"
import { paymentLane, paymentsEnabled } from "../../../../../../../lib/payments/config"
import { loadCommercialOffer } from "@/lib/portal/onboarding/offer-load"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { OfferUnavailable, OfferView } from "./offer-view"

export const metadata = { title: "Commercial offer" }

export default async function CommercialOfferPage({ params }: { params: Promise<{ selector: string }> }) {
  if (!portalAvailable()) redirect("/")
  const { selector } = await params
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  if (!commercialOfferReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const loaded = await loadCommercialOffer(selector)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "unavailable" && !loaded.reason) return <OfferUnavailable />
  const paymentAction = loaded.status === "accepted"
    && commercialCheckoutEnabled()
    && (paymentsEnabled() || paymentLane() === "local")
    && loaded.cadence === "MONTH"
    && loaded.taxBehaviour === "NOT_APPLICABLE"
    && loaded.payment?.state === "preparing"
  return (
    <OfferView
      offer={loaded}
      acceptEnabled={commercialOfferAcceptEnabled()}
      paymentAction={paymentAction}
      amendmentEnabled={telloyaAmendmentEnabled()}
    />
  )
}
