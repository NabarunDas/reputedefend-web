import { notFound } from "next/navigation"
import { devWorkspaceReviewOverview } from "@/lib/portal/telloya/dev-review"
import {
  telloyaCallsFixture,
  telloyaEnquiriesFixture,
  telloyaEnquiryDetailFixture,
  telloyaOverviewFixture,
  telloyaSettingsFixture,
  telloyaShowcaseFixture,
  telloyaUsageFixture,
  type TelloyaFixtureState,
} from "@/lib/portal/telloya/fixtures"
import {
  TelloyaCallsView,
  TelloyaEnquiriesView,
  TelloyaEnquiryDetailView,
  TelloyaOverviewView,
  TelloyaSettingsViewPanel,
  TelloyaUnavailable,
  TelloyaUsageViewPanel,
} from "../telloya-view"

/**
 * Local visual QA for the Telloya operational workspace.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Telloya workspace visual" }

type Surface = "overview" | "calls" | "enquiries" | "enquiry" | "usage" | "settings"

function fixtureState(value: string | undefined): TelloyaFixtureState | "showcase" {
  if (value === "empty" || value === "pending" || value === "suspended" || value === "multi" || value === "showcase") return value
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
  searchParams?: Promise<{ state?: string; surface?: string; selector?: string; location?: string; meter?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const banner = <p className="telloya-synthetic-banner">Synthetic preview. These figures are not a customer’s records.</p>
  if (params.state === "review") {
    return (
      <>
        {banner}
        <TelloyaOverviewView
          data={devWorkspaceReviewOverview({
            businessName: "ABC Plumbing",
            planLabel: "Basic plan",
            asOf: "2026-12-14T09:00:00.000Z",
          })}
          review={{
            summaries: [{
              locationId: "a033a000-0000-4000-8000-000000000024",
              createdAt: "2026-12-14T09:00:00.000Z",
              summary: "Synthetic fixture. The caller asked about a leak under the kitchen sink. This is not a customer record.",
              label: "controlled_test",
              callerName: "Jamie Example",
              serviceRequested: "Leaking pipe",
              jobLocation: "12 Fixture Street",
              callbackWindow: "Tomorrow morning",
              callbackNumber: "07700 900123",
            }],
          }}
        />
      </>
    )
  }
  const state = fixtureState(params.state)
  const view = surface(params.surface)
  const selectedLocation = locationSelector(params.location)
  const fixture = state === "showcase" ? "active" : state
  const overview = state === "showcase"
    ? telloyaShowcaseFixture()
    : telloyaOverviewFixture(fixture, selectedLocation)

  if (params.state === "setup" && (view === "calls" || view === "enquiries")) {
    return (
      <>
        {banner}
        <TelloyaUnavailable
          title={view === "calls" ? "Call history will appear after activation" : "Enquiries will appear after activation"}
          reason="service_not_active"
        />
      </>
    )
  }
  if (view === "calls") {
    const items = telloyaCallsFixture(fixture, overview.selectedLocationSelector)
    const limit = items.length > 0 ? Math.min(2, items.length) : 25
    const pageItems = items.slice(0, limit)
    return (
      <>
      {banner}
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
        paused={overview.status === "suspended"}
      />
      </>
    )
  }
  if (view === "enquiries") {
    const items = telloyaEnquiriesFixture(fixture, overview.selectedLocationSelector)
    const limit = items.length > 0 ? Math.min(1, items.length) : 25
    const pageItems = items.slice(0, limit)
    return (
      <>
      {banner}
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
        paused={overview.status === "suspended"}
      />
      </>
    )
  }
  if (view === "enquiry") {
    const enquiry = telloyaEnquiryDetailFixture(params.selector ?? "enq-1001")
      ?? telloyaEnquiryDetailFixture("enq-1001")
    if (!enquiry) notFound()
    return (
      <>
        {banner}
        <TelloyaEnquiryDetailView
          enquiry={enquiry}
          locationSelected={overview.selectedLocationSelector}
        />
      </>
    )
  }
  const usage = params.meter === "setup-mbn"
    ? {
        asOf: "2026-12-22T10:00:00.000Z",
        periodLabel: "21 Dec 2026–21 Jan 2027",
        includedMinutes: 300,
        usedMinutes: null,
        remainingMinutes: null,
        metricState: "pending" as const,
        overageOptIn: false,
        overageRateMinor: 25,
        overageCapMinor: null,
        notes: [
          "Included minutes come from your accepted offer.",
          "Usage totals appear after Telloya is live and eligible calls are recorded.",
        ],
        connectionMethod: "managed_business_number" as const,
        routingIncludedMinutes: 1000,
        routingUsedMinutes: null,
        routingRemainingMinutes: null,
      }
    : params.meter === "exhausted"
    ? {
        ...telloyaUsageFixture("active"),
        usedMinutes: 124,
        remainingMinutes: 0,
        usedSeconds: 7440,
        remainingSeconds: 0,
        overageOptIn: false,
        overageCapMinor: null,
        notes: [
          "Used minutes reflect eligible customer calls after recorded corrections.",
          "Minutes recorded above the allowance are not charged from this page.",
        ],
      }
    : params.meter === "extra"
      ? {
          ...telloyaUsageFixture("active"),
          usedMinutes: 121,
          remainingMinutes: 0,
          usedSeconds: 7260,
          remainingSeconds: 0,
          notes: [
            "Used minutes reflect eligible customer calls after recorded corrections.",
            "Accepted additional minutes may still allow another call. This page does not take a payment.",
          ],
        }
      : params.meter === "seconds"
        ? {
            ...telloyaUsageFixture("active"),
            usedMinutes: 1,
            remainingMinutes: 118,
            includedSeconds: 7200,
            usedSeconds: 90,
            remainingSeconds: 7110,
            connectionMethod: "managed_business_number" as const,
            routingIncludedMinutes: 1000,
            routingUsedMinutes: 0,
            routingRemainingMinutes: 999,
            routingIncludedSeconds: 60_000,
            routingUsedSeconds: 15,
            routingRemainingSeconds: 59_985,
            notes: [
              "AI receptionist used 1 min 30 sec of 120 min. Remaining 118 min 30 sec.",
              "Mobile routing used 15 sec of 1000 min. Remaining 999 min 45 sec.",
            ],
          }
      : telloyaUsageFixture(fixture)
  if (view === "usage") return <>{banner}<TelloyaUsageViewPanel data={usage} /></>
  if (view === "settings") return <>{banner}<TelloyaSettingsViewPanel data={telloyaSettingsFixture(fixture)} /></>
  const recentCalls = state === "showcase" || fixture === "active" || fixture === "multi"
    ? telloyaCallsFixture(fixture === "multi" ? "active" : fixture, overview.selectedLocationSelector).slice(0, 3)
    : telloyaCallsFixture(fixture, overview.selectedLocationSelector)
  return <>{banner}<TelloyaOverviewView data={overview} recentCalls={recentCalls} usage={usage} /></>
}
