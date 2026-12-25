import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaEnquiries, loadTelloyaOverview } from "@/lib/portal/telloya/load"
import { TelloyaClosed, TelloyaEnquiriesView, TelloyaUnavailable } from "../telloya-view"

export const metadata = { title: "Telloya enquiries" }

function pageOffset(value: string | undefined) {
  if (!value) return 0
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.min(parsed, 100_000)
}

export default async function TelloyaEnquiriesPage({
  searchParams,
}: {
  searchParams?: Promise<{ location?: string; offset?: string; followUp?: string }>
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
  const offset = pageOffset(params.offset)
  const followUp = params.followUp === "open" || params.followUp === "capture" ? params.followUp : null
  const [overview, enquiries] = await Promise.all([
    loadTelloyaOverview(location),
    loadTelloyaEnquiries(location, { limit: 25, offset }),
  ])
  if (overview.status === "unauthenticated" || enquiries.status === "unauthenticated") redirect("/login")
  if (overview.status === "closed" || enquiries.status === "closed") return <TelloyaClosed />
  if (overview.status === "unauthorized" || enquiries.status === "unauthorized") redirect("/portal/products")
  if (overview.status !== "ready" || enquiries.status !== "ready") {
    const reason = enquiries.status === "unavailable" ? enquiries.reason : overview.status === "unavailable" ? overview.reason : undefined
    const title = reason === "service_not_active"
      ? "Enquiries will appear after activation"
      : "We couldn’t load enquiries"
    return <TelloyaUnavailable title={title} reason={reason} />
  }
  return (
    <TelloyaEnquiriesView
      page={enquiries.data}
      locations={overview.data.locations}
      selected={overview.data.selectedLocationSelector}
      paused={overview.data.status === "suspended"}
      followUp={followUp}
    />
  )
}
