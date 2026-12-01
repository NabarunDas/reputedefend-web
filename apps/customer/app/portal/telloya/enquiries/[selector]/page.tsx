import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { loadTelloyaEnquiryDetail } from "@/lib/portal/telloya/load"
import { TelloyaClosed, TelloyaEnquiryDetailView, TelloyaUnavailable } from "../../telloya-view"

export const metadata = { title: "Telloya enquiry" }

export default async function TelloyaEnquiryDetailPage({
  params,
}: {
  params: Promise<{ selector: string }>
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
  const { selector } = await params
  // Opaque production selectors only. Visual fixtures use /portal/telloya/visual.
  if (!/^te-[0-9a-f]{64}$/.test(selector)) redirect("/portal/telloya/enquiries")
  const loaded = await loadTelloyaEnquiryDetail(selector)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "closed") return <TelloyaClosed />
  if (loaded.status === "unauthorized") redirect("/portal/products")
  if (loaded.status === "unavailable") return <TelloyaUnavailable title="We couldn’t find that enquiry" />
  return <TelloyaEnquiryDetailView enquiry={loaded.data} />
}
