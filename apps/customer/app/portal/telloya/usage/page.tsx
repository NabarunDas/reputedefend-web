import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { readSetupHandover } from "@/lib/portal/onboarding/handover"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaUsage } from "@/lib/portal/telloya/load"
import {
  parseTelloyaUsageLocationQuery,
  telloyaUsageUnauthorizedDecision,
} from "@/lib/portal/telloya/usage-authorization"
import { TelloyaClosed, TelloyaUnavailable, TelloyaUsageSetupPanel, TelloyaUsageViewPanel } from "../telloya-view"

export const metadata = { title: "Telloya usage" }

export default async function TelloyaUsagePage({
  searchParams,
}: {
  searchParams?: Promise<{ location?: string | string[] }>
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
  const locationQuery = parseTelloyaUsageLocationQuery(params.location)
  if (locationQuery.kind === "malformed") {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }
  const loaded = await loadTelloyaUsage(locationQuery.kind === "selector" ? locationQuery.value : null)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "closed") return <TelloyaClosed />
  if (loaded.status === "unavailable") return <TelloyaUnavailable title="We couldn’t load usage" />
  if (loaded.status === "unauthorized") {
    if (locationQuery.kind !== "absent") redirect("/portal/products")
    const decision = telloyaUsageUnauthorizedDecision({
      locationSelector: null,
      proof: await readSetupHandover(),
    })
    if (decision === "login") redirect("/login")
    if (decision === "unavailable") return <TelloyaUnavailable title="We couldn’t load usage" />
    if (decision === "setup") return <TelloyaUsageSetupPanel />
    redirect("/portal/products")
  }
  return <TelloyaUsageViewPanel data={loaded.data} />
}
