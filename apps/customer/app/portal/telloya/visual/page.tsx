import { notFound } from "next/navigation"
import {
  telloyaCallsFixture,
  telloyaEnquiriesFixture,
  telloyaEnquiryDetailFixture,
  telloyaOverviewFixture,
  telloyaSettingsFixture,
  telloyaUsageFixture,
  type TelloyaFixtureState,
} from "@/lib/portal/telloya/fixtures"
import {
  TelloyaCallsView,
  TelloyaEnquiriesView,
  TelloyaEnquiryDetailView,
  TelloyaOverviewView,
  TelloyaSettingsViewPanel,
  TelloyaUsageViewPanel,
} from "../telloya-view"

/**
 * Local visual QA for the Telloya operational workspace.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Telloya workspace visual" }

type Surface = "overview" | "calls" | "enquiries" | "enquiry" | "usage" | "settings"

function fixtureState(value: string | undefined): TelloyaFixtureState {
  if (value === "empty" || value === "pending" || value === "suspended" || value === "multi") return value
  return "active"
}

function surface(value: string | undefined): Surface {
  if (value === "calls" || value === "enquiries" || value === "enquiry" || value === "usage" || value === "settings") {
    return value
  }
  return "overview"
}

function locationSelector(value: string | undefined) {
  if (!value || !/^loc-[a-z0-9-]+$/.test(value)) return null
  return value
}

export default async function TelloyaVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string; surface?: string; selector?: string; location?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const state = fixtureState(params.state)
  const view = surface(params.surface)
  const selectedLocation = locationSelector(params.location)
  const overview = telloyaOverviewFixture(state, selectedLocation)

  if (view === "calls") {
    const items = telloyaCallsFixture(state, overview.selectedLocationSelector)
    const limit = items.length > 0 ? Math.min(2, items.length) : 25
    const pageItems = items.slice(0, limit)
    return (
      <TelloyaCallsView
        page={{
          items: pageItems,
          total: items.length,
          limit,
          offset: 0,
          hasMore: items.length > limit,
        }}
        locations={overview.locations}
        selected={overview.selectedLocationSelector}
      />
    )
  }
  if (view === "enquiries") {
    const items = telloyaEnquiriesFixture(state, overview.selectedLocationSelector)
    const limit = items.length > 0 ? Math.min(1, items.length) : 25
    const pageItems = items.slice(0, limit)
    return (
      <TelloyaEnquiriesView
        page={{
          items: pageItems,
          total: items.length,
          limit,
          offset: 0,
          hasMore: items.length > limit,
        }}
        locations={overview.locations}
        selected={overview.selectedLocationSelector}
      />
    )
  }
  if (view === "enquiry") {
    const enquiry = telloyaEnquiryDetailFixture(params.selector ?? "enq-1001")
      ?? telloyaEnquiryDetailFixture("enq-1001")
    if (!enquiry) notFound()
    return (
      <TelloyaEnquiryDetailView
        enquiry={enquiry}
        locationSelected={overview.selectedLocationSelector}
      />
    )
  }
  if (view === "usage") return <TelloyaUsageViewPanel data={telloyaUsageFixture(state)} />
  if (view === "settings") return <TelloyaSettingsViewPanel data={telloyaSettingsFixture(state)} />
  return <TelloyaOverviewView data={overview} />
}
