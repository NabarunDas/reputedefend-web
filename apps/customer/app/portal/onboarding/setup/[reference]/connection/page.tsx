import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { loadConnection } from "@/lib/portal/onboarding/connection"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { AccountUnavailableNotice } from "../../account-unavailable-notice"
import { accountDestinationFromLoadedStatus } from "@/lib/portal/onboarding/account-unavailable"
import { ConnectionForm } from "./connection-form"
import { PortalLink } from "@/components/portal-link"

export const metadata = { title: "Telephone connection" }

export default async function ConnectionPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled() || !commercialSetupHandoverReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const { reference } = await params
  const loaded = await loadConnection(decodeURIComponent(reference))
  const destination = accountDestinationFromLoadedStatus(loaded.status)
  if (destination === "login") redirect("/login")
  if (loaded.status !== "ready") return <AccountUnavailableNotice />
  return (
    <div className="setup-centre setup-centre-wide">
      <ConnectionForm
        reference={loaded.reference}
        businessName={loaded.businessName}
        locations={loaded.locations}
        summaries={loaded.summaries}
        recordView
        connectionMethod={loaded.connectionMethod}
        managedSetupStatus={loaded.managedSetupStatus}
      />
      <p className="setup-centre-back"><PortalLink href="/portal/onboarding/setup">Back to setup</PortalLink></p>
    </div>
  )
}
