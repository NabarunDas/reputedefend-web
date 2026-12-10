import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { loadConnection } from "@/lib/portal/onboarding/connection"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { ConnectionForm } from "./connection-form"

export const metadata = { title: "Telephone connection" }

export default async function ConnectionPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled() || !commercialSetupHandoverReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const { reference } = await params
  const loaded = await loadConnection(decodeURIComponent(reference))
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status !== "ready") redirect("/portal/onboarding/setup")
  return (
    <div className="setup-centre setup-centre-wide">
      <ConnectionForm
        reference={loaded.reference}
        businessName={loaded.businessName}
        locations={loaded.locations}
        summaries={loaded.summaries}
        recordView
      />
      <p className="setup-centre-back"><a href="/portal/onboarding/setup">Back to setup</a></p>
    </div>
  )
}
