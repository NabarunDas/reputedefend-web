import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled, onboardingStatusReadEnabled } from "@/lib/portal/onboarding/flag"
import { loadSetupHandover } from "@/lib/portal/onboarding/handover"
import { loadOnboardingStatus } from "@/lib/portal/onboarding/load"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { telloyaLegacyDestination } from "@/lib/portal/products/present"
import { getPortalSession } from "@/lib/portal/session"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { OnboardingUnavailable, OnboardingView } from "./onboarding-view"

export const metadata = { title: "Your Telloya journey" }

export default async function OnboardingPage() {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  if (!onboardingStatusReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const [loaded, handover] = await Promise.all([
    loadOnboardingStatus(),
    commercialSetupHandoverReadEnabled() ? loadSetupHandover() : Promise.resolve(null),
  ])
  if (loaded.status === "unauthenticated" || handover?.status === "unauthenticated") redirect("/login")
  if (loaded.status === "unavailable") return <OnboardingUnavailable />
  const destination = telloyaLegacyDestination({
    requests: loaded.requests,
    services: handover?.status === "ready"
      ? handover.subscriptions.map(subscription => ({
        reference: subscription.reference,
        businessName: subscription.businessName,
        plan: subscription.plan,
        financialStatus: subscription.financialStatus,
        operationalStatus: subscription.operationalStatus,
      }))
      : null,
    workspaceEnabled: telloyaWorkspaceEnabled(),
  })
  if (destination) redirect(destination)
  return <OnboardingView requests={loaded.requests} />
}
