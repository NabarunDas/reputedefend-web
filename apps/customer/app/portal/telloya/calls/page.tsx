import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaCalls, loadTelloyaOverview } from "@/lib/portal/telloya/load"
import { TelloyaCallsView, TelloyaClosed, TelloyaUnavailable } from "../telloya-view"

export const metadata = { title: "Telloya calls" }

function pageOffset(value: string | undefined) {
  if (!value) return 0
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.min(parsed, 100_000)
}

export default async function TelloyaCallsPage({
  searchParams,
}: {
  searchParams?: Promise<{ location?: string; offset?: string }>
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
  const [overview, calls] = await Promise.all([
    loadTelloyaOverview(location),
    loadTelloyaCalls(location, { limit: 25, offset }),
  ])
  if (overview.status === "unauthenticated" || calls.status === "unauthenticated") redirect("/login")
  if (overview.status === "closed" || calls.status === "closed") return <TelloyaClosed />
  if (overview.status === "unauthorized" || calls.status === "unauthorized") redirect("/portal/products")
  if (overview.status !== "ready" || calls.status !== "ready") {
    const reason = calls.status === "unavailable" ? calls.reason : overview.status === "unavailable" ? overview.reason : undefined
    const title = reason === "service_not_active"
      ? "Call history will appear after activation"
      : "We couldn’t load call history"
    return <TelloyaUnavailable title={title} reason={reason} />
  }
  return (
    <TelloyaCallsView
      page={calls.data}
      locations={overview.data.locations}
      selected={overview.data.selectedLocationSelector}
      paused={overview.data.status === "suspended"}
    />
  )
}
