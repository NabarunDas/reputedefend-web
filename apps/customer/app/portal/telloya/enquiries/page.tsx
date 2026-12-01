import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaEnquiries, loadTelloyaOverview } from "@/lib/portal/telloya/load"
import { TelloyaClosed, TelloyaEnquiriesView, TelloyaUnavailable } from "../telloya-view"

export const metadata = { title: "Telloya enquiries" }

export default async function TelloyaEnquiriesPage({
  searchParams,
}: {
  searchParams?: Promise<{ location?: string }>
}) {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  if (!telloyaWorkspaceEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    return <TelloyaClosed />
  }
  const params = searchParams ? await searchParams : {}
  const location = params.location ?? null
  const [overview, enquiries] = await Promise.all([
    loadTelloyaOverview(location),
    loadTelloyaEnquiries(location),
  ])
  if (overview.status === "unauthenticated" || enquiries.status === "unauthenticated") redirect("/login")
  if (overview.status === "closed" || enquiries.status === "closed") return <TelloyaClosed />
  if (overview.status === "unauthorized" || enquiries.status === "unauthorized") redirect("/portal/products")
  if (overview.status !== "ready" || enquiries.status !== "ready") {
    return <TelloyaUnavailable title="We couldn’t load enquiries" />
  }
  return (
    <TelloyaEnquiriesView
      enquiries={enquiries.data}
      locations={overview.data.locations}
      selected={overview.data.selectedLocationSelector}
    />
  )
}
