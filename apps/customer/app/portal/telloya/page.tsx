import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { loadDevWorkspaceReview } from "@/lib/portal/telloya/dev-review-load"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaCalls, loadTelloyaOverview, loadTelloyaUsage } from "@/lib/portal/telloya/load"
import { TelloyaClosed, TelloyaOverviewView, TelloyaUnavailable } from "./telloya-view"

export const metadata = { title: "Telloya" }

export default async function TelloyaOverviewPage({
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
    const review = await loadDevWorkspaceReview()
    if (review) return <TelloyaOverviewView data={review.overview} review={{ summaries: review.summaries }} />
    return <TelloyaClosed />
  }
  const params = searchParams ? await searchParams : {}
  const location = params.location ?? null
  const [loaded, calls, usage] = await Promise.all([
    loadTelloyaOverview(location),
    loadTelloyaCalls(location, { limit: 3, offset: 0 }),
    loadTelloyaUsage(location),
  ])
  if (loaded.status === "unauthenticated" || calls.status === "unauthenticated" || usage.status === "unauthenticated") redirect("/login")
  if (loaded.status === "closed") return <TelloyaClosed />
  if (loaded.status === "unauthorized") {
    const review = await loadDevWorkspaceReview()
    if (review) return <TelloyaOverviewView data={review.overview} review={{ summaries: review.summaries }} />
    redirect("/portal/products")
  }
  if (loaded.status === "unavailable") return <TelloyaUnavailable />
  return (
    <TelloyaOverviewView
      data={loaded.data}
      recentCalls={calls.status === "ready" ? calls.data.items : null}
      usage={usage.status === "ready" ? usage.data : null}
    />
  )
}
