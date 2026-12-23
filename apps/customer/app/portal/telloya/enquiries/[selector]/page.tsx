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
  searchParams,
}: {
  params: Promise<{ selector: string }>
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
  const { selector } = await params
  const query = searchParams ? await searchParams : {}
  const location = query.location && /^tl-[0-9a-f]{64}$/.test(query.location) ? query.location : null
  // Opaque production selectors only. Visual fixtures use /portal/telloya/visual.
  if (!/^te-[0-9a-f]{64}$/.test(selector)) {
    redirect(location ? `/portal/telloya/enquiries?location=${encodeURIComponent(location)}` : "/portal/telloya/enquiries")
  }
  const loaded = await loadTelloyaEnquiryDetail(selector)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "closed") return <TelloyaClosed />
  if (loaded.status === "unauthorized") redirect("/portal/products")
  if (loaded.status === "unavailable") {
    const title = loaded.reason === "service_not_active"
      ? "Enquiry detail will appear after activation"
      : "We couldn’t find that enquiry"
    return <TelloyaUnavailable title={title} reason={loaded.reason} />
  }
  return <TelloyaEnquiryDetailView enquiry={loaded.data} locationSelected={location} />
}
