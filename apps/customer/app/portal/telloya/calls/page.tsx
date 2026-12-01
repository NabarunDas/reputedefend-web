import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaCalls, loadTelloyaOverview } from "@/lib/portal/telloya/load"
import { TelloyaCallsView, TelloyaClosed, TelloyaUnavailable } from "../telloya-view"

export const metadata = { title: "Telloya calls" }

export default async function TelloyaCallsPage({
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
  const [overview, calls] = await Promise.all([
    loadTelloyaOverview(location),
    loadTelloyaCalls(location),
  ])
  if (overview.status === "unauthenticated" || calls.status === "unauthenticated") redirect("/login")
  if (overview.status === "closed" || calls.status === "closed") return <TelloyaClosed />
  if (overview.status === "unauthorized" || calls.status === "unauthorized") redirect("/portal/products")
  if (overview.status !== "ready" || calls.status !== "ready") return <TelloyaUnavailable title="We couldn’t load call history" />
  return (
    <TelloyaCallsView
      calls={calls.data}
      locations={overview.data.locations}
      selected={overview.data.selectedLocationSelector}
    />
  )
}
