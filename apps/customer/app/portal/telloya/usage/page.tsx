import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaUsage } from "@/lib/portal/telloya/load"
import { TelloyaClosed, TelloyaUnavailable, TelloyaUsageSetupPanel, TelloyaUsageViewPanel } from "../telloya-view"

export const metadata = { title: "Telloya usage" }

export default async function TelloyaUsagePage({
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
  const loaded = await loadTelloyaUsage(params.location ?? null)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "closed") return <TelloyaClosed />
  if (loaded.status === "unauthorized") return <TelloyaUsageSetupPanel />
  if (loaded.status === "unavailable") return <TelloyaUnavailable title="We couldn’t load usage" />
  return <TelloyaUsageViewPanel data={loaded.data} />
}
