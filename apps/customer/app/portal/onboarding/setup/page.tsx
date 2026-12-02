import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import {
  loadCommercialPaymentConfirmation,
  type CommercialPaymentConfirmation,
} from "@/lib/portal/payments/commercial-confirmation"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { HandoverUnavailable, HandoverView } from "./handover-view"

export const metadata = { title: "Setup Centre" }

export default async function SetupHandoverPage() {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  if (!commercialSetupHandoverReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const loaded = await loadSetupHandover()
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "unavailable") return <HandoverUnavailable />

  const confirmations: Record<string, CommercialPaymentConfirmation | null> = {}
  await Promise.all(loaded.subscriptions.map(async subscription => {
    if (subscription.financialStatus !== "verified") {
      confirmations[subscription.reference] = null
      return
    }
    const result = await loadCommercialPaymentConfirmation(subscription.reference, null)
    confirmations[subscription.reference] = result.status === "ready" ? result.confirmation : null
  }))

  return <HandoverView subscriptions={loaded.subscriptions} confirmations={confirmations} />
}
