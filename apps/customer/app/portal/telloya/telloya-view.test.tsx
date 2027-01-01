// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { devWorkspaceReviewOverview } from "@/lib/portal/telloya/dev-review"
import {
  telloyaCallsFixture,
  telloyaEnquiriesFixture,
  telloyaEnquiryDetailFixture,
  telloyaOverviewFixture,
  telloyaSettingsFixture,
  telloyaUsageFixture,
} from "@/lib/portal/telloya/fixtures"
import {
  TelloyaCallsView,
  TelloyaClosed,
  TelloyaEnquiriesView,
  TelloyaEnquiryDetailView,
  TelloyaOverviewView,
  TelloyaSettingsViewPanel,
  TelloyaUnavailable,
  TelloyaUsageSetupPanel,
  TelloyaUsageViewPanel,
} from "./telloya-view"
import { TelloyaNav } from "./telloya-nav"

vi.mock("next/image", () => ({
  default: (props: { alt?: string; src: string }) => <img alt={props.alt ?? ""} src={props.src} />,
}))

vi.mock("next/navigation", () => ({
  usePathname: () => "/portal/telloya",
  useSearchParams: () => new URLSearchParams(),
}))

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("Telloya workspace views", () => {
  it("renders overview metrics and account links from chrome nav", () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    render(
      <>
        <TelloyaNav />
        <TelloyaOverviewView data={telloyaOverviewFixture("active")} />
      </>,
    )
    expect(screen.getByRole("heading", { name: "ABC Plumbing" })).toBeTruthy()
    expect(screen.getByText("AI calls answered")).toBeTruthy()
    expect(screen.getByText("Authorised DEV operational testing. This is not an unrestricted production telephone service.")).toBeTruthy()
    expect(screen.getByText("2")).toBeTruthy()
    expect(screen.queryByText(/Daily totals are not available/)).toBeNull()
    expect(screen.queryByText(/No calls are recorded for this period/)).toBeNull()
    expect(screen.getAllByText("Enquiries").length).toBeGreaterThan(0)
    expect(screen.getByText("From recent enquiries, not the full list")).toBeTruthy()
    expect(screen.getByText("Awaiting follow-up")).toBeTruthy()
    expect(screen.getByRole("link", { name: /Awaiting follow-up/ })).toHaveAttribute("href", "/portal/telloya/enquiries")
    expect(screen.getByRole("link", { name: /Awaiting follow-up/ }).getAttribute("href")).not.toContain("followUp=")
    expect(screen.getByText("2 calls this period")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Usage & billing" })).toHaveAttribute("href", "/portal/telloya/usage")
    expect(screen.getAllByRole("link", { name: "Call history" }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole("link", { name: "Dashboard" }).length).toBeGreaterThan(0)
    expect(screen.queryByRole("link", { name: "Setup Centre" })).toBeNull()
    expect(screen.queryByRole("heading", { name: "Telephone setup help" })).toBeNull()
    expect(screen.getByText("Your account")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Messages" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.queryByRole("link", { name: "Billing" })).toBeNull()
    expect(screen.getByRole("navigation", { name: "Telloya workspace" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "View enquiries" })).toHaveAttribute("href", "/portal/telloya/enquiries")
    expect(document.querySelector(".telloya-cinematic-lockup")).toBeNull()
    expect(screen.getByLabelText("Location")).toBeTruthy()
    expect(screen.getAllByText(/subscription-wide/i).length).toBeGreaterThan(0)
    expect(screen.queryByText("Emergency leak")).toBeNull()
    expect(screen.getByText(/Sam Rivera/)).toBeTruthy()
    vi.unstubAllEnvs()
  })

  it("does not show DEV testing copy for a production-lane active service", () => {
    vi.stubEnv("VERCEL_ENV", "production")
    render(<TelloyaOverviewView data={telloyaOverviewFixture("active")} />)
    expect(screen.queryByText(/Authorised DEV operational testing/)).toBeNull()
    expect(screen.getByRole("heading", { name: "ABC Plumbing" })).toBeTruthy()
    vi.unstubAllEnvs()
  })

  it("shows structured usage and real recent calls, and a zero period without a chart", () => {
    const calls = telloyaCallsFixture("active", "loc-workshop")
    const { rerender } = render(
      <TelloyaOverviewView
        data={telloyaOverviewFixture("active", "loc-workshop")}
        recentCalls={calls}
        usage={telloyaUsageFixture("active")}
      />,
    )
    expect(screen.getByText("Used")).toBeTruthy()
    expect(screen.getByText("Allowance")).toBeTruthy()
    expect(screen.getByText("Remaining")).toBeTruthy()
    expect(screen.getByLabelText(/of included allowance used/)).toBeTruthy()
    expect(screen.getAllByText("26 min").length).toBeGreaterThan(0)
    expect(screen.getAllByText("120 min").length).toBeGreaterThan(0)
    expect(screen.getAllByText("94 min").length).toBeGreaterThan(0)
    expect(screen.getByText(/Completed/)).toBeTruthy()
    expect(screen.queryByText(/Open Calls for the list/)).toBeNull()

    rerender(
      <TelloyaOverviewView
        data={telloyaOverviewFixture("empty")}
        recentCalls={[]}
        usage={telloyaUsageFixture("empty")}
      />,
    )
    expect(screen.queryByText("No calls are recorded for this period.")).toBeNull()
    expect(screen.getByText("No calls to show for this period.")).toBeTruthy()
    expect(document.querySelector(".telloya-activity-chart")).toBeNull()

    rerender(
      <TelloyaOverviewView
        data={telloyaOverviewFixture("pending")}
        recentCalls={null}
        usage={null}
      />,
    )
    expect(screen.queryByText("Daily call counts are not available for this period.")).toBeNull()
    expect(screen.queryByText("Call history is not available for this view.")).toBeNull()
    expect(screen.getAllByText("Included minutes appear after activation")).toHaveLength(1)
    expect(screen.getByRole("link", { name: "View setup" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.queryByRole("heading", { name: "Telephone setup help" })).toBeNull()
  })

  it("sorts enquiry cards newest first", () => {
    const items = telloyaEnquiriesFixture("active", "loc-workshop")
    const older = items[0]
    const newer = { ...older, selector: "enq-newer", createdAt: "2026-12-23T12:00:00.000Z", callerName: "Newer caller" }
    const oldest = { ...older, selector: "enq-older", createdAt: "2026-12-01T12:00:00.000Z", callerName: "Older caller" }
    render(
      <TelloyaEnquiriesView
        page={{ items: [oldest, newer], total: 2, limit: 25, offset: 0, hasMore: false }}
        locations={telloyaOverviewFixture("active").locations}
        selected="loc-workshop"
      />,
    )
    expect(screen.getAllByText("Newer caller")[0].compareDocumentPosition(screen.getAllByText("Older caller")[0])
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("renders call, enquiry, usage and settings surfaces without inventing provider fields", () => {
    const workshopCalls = telloyaCallsFixture("active", "loc-workshop")
    const workshopEnquiries = telloyaEnquiriesFixture("active", "loc-workshop")
    const { rerender } = render(
      <TelloyaCallsView
        page={{ items: workshopCalls, total: workshopCalls.length, limit: 25, offset: 0, hasMore: false }}
        locations={telloyaOverviewFixture("active").locations}
        selected="loc-workshop"
      />,
    )
    expect(screen.getByRole("heading", { name: "Call history" })).toBeTruthy()
    expect(screen.getAllByText("Workshop").length).toBeGreaterThan(0)
    expect(screen.queryByText("Incomplete capture")).toBeNull()
    expect(screen.getByText(/call recordings are not included/i)).toBeTruthy()
    expect(screen.getByText(/Showing 1–2 of 2/i)).toBeTruthy()

    rerender(
      <TelloyaEnquiriesView
        page={{ items: workshopEnquiries, total: workshopEnquiries.length, limit: 25, offset: 0, hasMore: false }}
        locations={telloyaOverviewFixture("active").locations}
        selected="loc-workshop"
      />,
    )
    expect(screen.getByRole("heading", { name: "Enquiries" })).toBeTruthy()
    const newBadges = screen.getAllByText("Not reviewed")
    expect(newBadges.length).toBeGreaterThan(0)
    expect(newBadges[0]).toHaveAttribute("data-tone", "new")

    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    expect(enquiry).toBeTruthy()
    rerender(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    expect(screen.getAllByText("Not reviewed").length).toBeGreaterThan(0)
    expect(screen.getByRole("heading", { name: "Boiler service" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Callback details" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Caller request" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Summary" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Call back" })).toHaveAttribute("href", "tel:+447700900123")
    expect(screen.getByText("Requested")).toBeTruthy()
    expect(screen.getAllByText("Tomorrow morning").length).toBeGreaterThan(0)
    expect(screen.getByRole("heading", { name: "Additional captured answers" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "All enquiries" })).toHaveAttribute("href", "/portal/telloya/enquiries")
    expect(screen.getByRole("button", { name: "Mark reviewed" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Mark resolved" })).toBeTruthy()
    expect(document.querySelector(".telloya-summary-text")?.textContent).toContain("They left a morning callback window.")

    rerender(<TelloyaEnquiryDetailView enquiry={{ ...enquiry!, followUpRequested: false }} />)
    expect(screen.getByText("Follow-up not requested")).toBeTruthy()
    expect(screen.queryByText("Requested", { exact: true })).toBeNull()

    rerender(<TelloyaEnquiryDetailView enquiry={{ ...enquiry!, followUpRequested: null }} />)
    expect(screen.queryByText("Follow-up not requested")).toBeNull()
    expect(screen.queryByText("Requested", { exact: true })).toBeNull()

    rerender(<TelloyaUsageSetupPanel />)
    expect(screen.getByRole("heading", { name: "Usage & billing" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "View payments and receipts" })).toHaveAttribute("href", "/portal/payments?product=telloya")
    expect(screen.getByRole("link", { name: "Continue setup" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.queryByRole("link", { name: "Back to My Products" })).toBeNull()

    rerender(<TelloyaUsageViewPanel data={telloyaUsageFixture("active")} />)
    expect(screen.getByText("94 min")).toBeTruthy()
    expect(document.body.innerHTML).not.toMatch(/provider_call_ref|recording|transcript/i)
    expect(screen.getByRole("img", { name: /21% of included allowance used/i })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Additional usage" })).toBeTruthy()
    expect(screen.getByText("25p per minute")).toBeTruthy()
    expect(screen.getByText("£10.00")).toBeTruthy()
    expect(screen.getAllByText(/No payment is taken on this page/i).length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "Open billing" })).toHaveAttribute("href", "/portal/payments?product=telloya")

    rerender(
      <TelloyaUsageViewPanel
        data={{
          ...telloyaUsageFixture("active"),
          usedMinutes: 124,
          remainingMinutes: 0,
          usedSeconds: 7440,
          remainingSeconds: 0,
          overageOptIn: false,
          overageCapMinor: null,
          notes: ["Minutes recorded above the allowance are not charged."],
        }}
      />,
    )
    expect(screen.getByText(/124 min recorded, 4 min above the included allowance/i)).toBeTruthy()
    expect(screen.getByText(/Another call waits for a new allowance/i)).toBeTruthy()
    expect(screen.getByText(/A call already connected can finish/i)).toBeTruthy()
    expect(screen.getByText(/No charge is taken here/i)).toBeTruthy()
    expect(screen.getByText(/Additional AI minutes have not been authorised for this subscription/i)).toBeTruthy()
    expect(screen.getByText(/Minutes recorded above the AI receptionist allowance are not charged/i)).toBeTruthy()

    rerender(
      <TelloyaUsageViewPanel
        data={{
          ...telloyaUsageFixture("active"),
          overageOptIn: false,
          overageRateMinor: null,
          overageCapMinor: null,
        }}
      />,
    )
    expect(screen.getByText(/Additional AI minutes have not been authorised for this subscription/i)).toBeTruthy()
    expect(screen.queryByText(/not accepted on this plan/i)).toBeNull()

    rerender(
      <TelloyaUsageViewPanel
        data={{
          ...telloyaUsageFixture("active"),
          usedMinutes: 121,
          remainingMinutes: 0,
          usedSeconds: 7260,
          remainingSeconds: 0,
        }}
      />,
    )
    expect(screen.getByText(/still inside the accepted additional minutes/i)).toBeTruthy()
    expect(screen.getByText(/Another call can start/i)).toBeTruthy()
    expect(screen.queryByText(/waits for a new allowance/i)).toBeNull()
    expect(screen.getByText(/review of recorded minutes/i)).toBeTruthy()

    rerender(<TelloyaSettingsViewPanel data={telloyaSettingsFixture("active")} />)
    expect(screen.getByRole("heading", { name: "Subscription" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Business locations" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Telephone setup" })).toBeTruthy()
    expect(screen.getByText(/not marked verified here/i)).toBeTruthy()
    expect(screen.getByText(/Forwarding from your own number is still outstanding/i)).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Approved setup" })).toBeTruthy()
    expect(screen.getByText(/Suzzane speaking/)).toBeTruthy()
    expect(screen.getByRole("heading", { name: "AI receptionist" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Billing and receipts" })).toHaveAttribute("href", "/portal/payments?product=telloya")
    expect(screen.getByRole("link", { name: "Setup and connection history" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.getByRole("link", { name: "Email us about changes" })).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.getByRole("link", { name: "View messages" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.queryByRole("link", { name: "Contact support" })).toBeNull()
    expect(screen.getByText(/This page cannot change your plan or cancel the service/)).toBeTruthy()
    expect(screen.queryByText(/invent self-service/i)).toBeNull()
  })

  it("keeps telephone setup help off the dashboard", () => {
    render(<TelloyaOverviewView data={telloyaOverviewFixture("pending")} />)
    expect(screen.queryByRole("heading", { name: "Telephone setup help" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Open the Call Forwarding Help Centre" })).toBeNull()
    expect(screen.getAllByRole("link", { name: "View setup" })).toHaveLength(1)
  })

  it("shows a DEV review without live metrics or enquiry actions", () => {
    render(
      <TelloyaOverviewView
        data={devWorkspaceReviewOverview({
          businessName: "ABC Plumbing",
          planLabel: "Basic plan",
          asOf: "2026-12-14T09:00:00.000Z",
        })}
        review={{
          summaries: [{
            locationId: "a033a000-0000-4000-8000-000000000024",
            summary: "Controlled test. The caller asked about a leak.",
            label: "controlled_test",
            callerName: "Jamie",
            serviceRequested: "Leaking pipe",
          }],
        }}
      />,
    )
    expect(screen.getByText("DEV review · not active")).toBeTruthy()
    expect(screen.getByText("DEV review")).toBeTruthy()
    expect(screen.getByText(/Live activity and usage are unavailable until this service is activated/)).toBeTruthy()
    expect(screen.getByText("Controlled test")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Leaking pipe" })).toBeTruthy()
    expect(screen.getByText("Jamie")).toBeTruthy()
    expect(screen.queryByText(/not a live call, not billable usage/)).toBeNull()
    expect(screen.queryByText("—")).toBeNull()
    expect(screen.queryByRole("link", { name: "View enquiries" })).toBeNull()
    expect(screen.queryByRole("link", { name: "View calls" })).toBeNull()
    expect(screen.queryByRole("link", { name: "View usage" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Continue setup" })).toBeNull()
    expect(screen.getByRole("link", { name: "View setup" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.getAllByRole("link", { name: "View setup" })).toHaveLength(1)
  })

  it("gives unique headings to multiple controlled-test cards for the same location", () => {
    render(
      <TelloyaOverviewView
        data={devWorkspaceReviewOverview({
          businessName: "ABC Plumbing",
          planLabel: "Basic plan",
          asOf: "2026-12-14T09:00:00.000Z",
        })}
        review={{
          summaries: [
            {
              locationId: "a033a000-0000-4000-8000-000000000024",
              summaryId: "summary-one",
              summary: "First controlled test.",
              label: "controlled_test",
              callerName: "Jamie",
              serviceRequested: "Leaking pipe",
            },
            {
              locationId: "a033a000-0000-4000-8000-000000000024",
              summaryId: "summary-two",
              summary: "Second controlled test.",
              label: "controlled_test",
              callerName: "Sam",
              serviceRequested: "Boiler check",
            },
          ],
        }}
      />,
    )
    expect(document.getElementById("telloya-test-summary-one")).toBeTruthy()
    expect(document.getElementById("telloya-test-summary-two")).toBeTruthy()
    expect(document.querySelectorAll("[id='telloya-test-a033a000-0000-4000-8000-000000000024']")).toHaveLength(0)
  })

  it("says when a DEV review has no controlled-test summary", () => {
    render(
      <TelloyaOverviewView
        data={devWorkspaceReviewOverview({
          businessName: "ABC Plumbing",
          planLabel: "Basic plan",
          asOf: "2026-12-14T09:00:00.000Z",
        })}
        review={{ summaries: [] }}
      />,
    )
    expect(screen.getByText("No controlled test summary is available for this subscription.")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "View calls" })).toBeNull()
  })

  it("keeps historical records after DEV operational suspension and says new calls are paused", () => {
    render(
      <>
        <TelloyaOverviewView
          data={telloyaOverviewFixture("suspended")}
          recentCalls={telloyaCallsFixture("suspended")}
          usage={telloyaUsageFixture("suspended")}
        />
        <TelloyaCallsView
          page={{ items: telloyaCallsFixture("suspended"), total: 3, limit: 25, offset: 0, hasMore: false }}
          locations={telloyaOverviewFixture("suspended").locations}
          selected={telloyaOverviewFixture("suspended").selectedLocationSelector}
          paused
        />
      </>,
    )
    expect(screen.getByText("Suspended")).toBeTruthy()
    expect(screen.getAllByText(/New calls are paused/).length).toBeGreaterThan(0)
    expect(screen.getByText("2 calls this period")).toBeTruthy()
    expect(screen.getByText("26 min of 120 min")).toBeTruthy()
    expect(screen.queryByText(/still being set up/)).toBeNull()
    expect(screen.queryByRole("link", { name: "Continue in Setup Centre" })).toBeNull()
    expect(screen.queryByRole("link", { name: "View setup" })).toBeNull()
  })

  it("explains pre-activation Calls and Enquiries without a refresh error", () => {
    const { rerender } = render(
      <TelloyaUnavailable title="Call history will appear after activation" reason="service_not_active" />,
    )
    expect(screen.getByRole("heading", { name: "Call history will appear after activation" })).toBeTruthy()
    expect(screen.getByText(/still being set up/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Continue in Setup Centre" })).toHaveAttribute("href", "/portal/onboarding/setup")
    expect(screen.queryByText(/Refresh the page and try again/)).toBeNull()
    expect(screen.queryByText(/unavailable for this service state/)).toBeNull()

    rerender(<TelloyaUnavailable title="We couldn’t load call history" />)
    expect(screen.getByText(/Refresh the page and try again/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Back to My Products" })).toHaveAttribute("href", "/portal/products")
    expect(screen.queryByRole("link", { name: "Continue in Setup Centre" })).toBeNull()
  })

  it("shows the closed state without fake live controls", () => {
    render(<TelloyaClosed />)
    expect(screen.getByRole("heading", { name: /not available yet/i })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /cancel|upgrade/i })).toBeNull()
  })

  it("separates AI receptionist minutes from Managed Business Number routing during setup", () => {
    render(
      <TelloyaUsageViewPanel
        data={{
          asOf: "2026-12-22T10:00:00.000Z",
          periodLabel: "21 Dec 2026–21 Jan 2027",
          includedMinutes: 300,
          usedMinutes: null,
          remainingMinutes: null,
          metricState: "pending",
          overageOptIn: false,
          overageRateMinor: 25,
          overageCapMinor: null,
          notes: ["Usage totals appear after Telloya is live and eligible calls are recorded."],
          connectionMethod: "managed_business_number",
          routingIncludedMinutes: 1000,
          routingUsedMinutes: null,
          routingRemainingMinutes: null,
        }}
      />,
    )
    expect(screen.getByText("21 Dec 2026–21 Jan 2027")).toBeTruthy()
    expect(screen.getByText("AI receptionist allowance")).toBeTruthy()
    expect(screen.getByText("300 min")).toBeTruthy()
    expect(screen.getAllByText("Not recorded yet").length).toBeGreaterThan(0)
    expect(screen.getByRole("heading", { name: "Managed Business Number routing" })).toBeTruthy()
    expect(screen.getByText("Mobile routing allowance")).toBeTruthy()
    expect(screen.getByText("1000 min")).toBeTruthy()
    expect(screen.getByText(/separate from AI receptionist minutes/)).toBeTruthy()
  })

  it("shows leftover seconds on AI and mobile routing allowances", () => {
    render(
      <TelloyaUsageViewPanel
        data={{
          ...telloyaUsageFixture("active"),
          usedMinutes: 1,
          remainingMinutes: 118,
          includedSeconds: 7200,
          usedSeconds: 90,
          remainingSeconds: 7110,
          connectionMethod: "managed_business_number",
          routingIncludedMinutes: 1000,
          routingUsedMinutes: 0,
          routingRemainingMinutes: 999,
          routingIncludedSeconds: 60_000,
          routingUsedSeconds: 15,
          routingRemainingSeconds: 59_985,
        }}
      />,
    )
    expect(screen.getByText("120 min")).toBeTruthy()
    expect(screen.getAllByText("1 min 30 sec").length).toBeGreaterThan(0)
    expect(screen.getAllByText("118 min 30 sec").length).toBeGreaterThan(0)
    expect(screen.getByText("1000 min")).toBeTruthy()
    expect(screen.getByText("15 sec")).toBeTruthy()
    expect(screen.getByText("999 min 45 sec")).toBeTruthy()
    expect(screen.getByRole("img", { name: /1% of included allowance used/i })).toBeTruthy()
  })

  it("does not show 100 percent while one second of allowance remains", () => {
    render(
      <TelloyaUsageViewPanel
        data={{
          ...telloyaUsageFixture("active"),
          usedMinutes: 119,
          remainingMinutes: 0,
          includedSeconds: 7200,
          usedSeconds: 7199,
          remainingSeconds: 1,
        }}
      />,
    )
    expect(screen.getByRole("img", { name: /99% of included allowance used/i })).toBeTruthy()
    expect(screen.queryByRole("img", { name: /100% of included allowance used/i })).toBeNull()
    expect(screen.getByText("1 sec")).toBeTruthy()
  })

  it("does not claim exact exhaustion from minute-only usage", () => {
    render(
      <TelloyaUsageViewPanel
        data={{
          ...telloyaUsageFixture("active"),
          usedMinutes: 120,
          remainingMinutes: 0,
          includedSeconds: 7200,
          usedSeconds: null,
          remainingSeconds: null,
          overageOptIn: false,
          overageCapMinor: null,
        }}
      />,
    )
    expect(screen.getByRole("img", { name: /99% of included allowance used/i })).toBeTruthy()
    expect(screen.queryByRole("img", { name: /100% of included allowance used/i })).toBeNull()
    expect(screen.getByText(/cannot tell whether a few unused seconds remain/i)).toBeTruthy()
  })

  it("counts only new and reviewed recent enquiries as awaiting follow-up", () => {
    const overview = telloyaOverviewFixture("active")
    const sample = overview.recentEnquiries[0]
    expect(sample).toBeTruthy()
    render(
      <TelloyaOverviewView
        data={{
          ...overview,
          recentEnquiries: [
            { ...sample!, selector: "enq-new", reviewStatus: "new", incomplete: false },
            { ...sample!, selector: "enq-reviewed", reviewStatus: "reviewed", incomplete: false },
            { ...sample!, selector: "enq-resolved", reviewStatus: "resolved", incomplete: true },
          ],
        }}
      />,
    )
    expect(screen.getByRole("link", { name: /Awaiting follow-up/ })).toHaveTextContent("2")
    expect(screen.getByRole("link", { name: /Awaiting follow-up/ })).toHaveAttribute("href", "/portal/telloya/enquiries")
    expect(screen.getByText("From recent enquiries, not the full list")).toBeTruthy()
    expect(screen.getByRole("link", { name: "View enquiries" })).toHaveAttribute("href", "/portal/telloya/enquiries")
    expect(screen.queryByText("Needs attention")).toBeNull()
    expect(screen.getByText("Resolved")).toBeTruthy()
    expect(screen.getByText("Capture incomplete")).toBeTruthy()
    expect(screen.getAllByText("Not reviewed").length).toBeGreaterThan(0)
  })

  it("keeps the paginated enquiry list unfiltered when the first page is resolved", () => {
    const locations = telloyaOverviewFixture("active").locations
    const sample = telloyaEnquiriesFixture("active", "loc-workshop")[0]
    expect(sample).toBeTruthy()
    const firstPage = Array.from({ length: 25 }, (_, index) => ({
      ...sample!,
      selector: `enq-resolved-${String(index).padStart(2, "0")}`,
      callerName: `Resolved caller ${index + 1}`,
      reviewStatus: "resolved" as const,
      incomplete: index === 0,
      createdAt: `2026-12-24T12:${String(index).padStart(2, "0")}:00.000Z`,
    }))
    render(
      <TelloyaEnquiriesView
        page={{ items: firstPage, total: 26, limit: 25, offset: 0, hasMore: true }}
        locations={locations}
        selected="loc-workshop"
      />,
    )
    expect(screen.queryByText("No enquiries are awaiting follow-up for this location.")).toBeNull()
    expect(screen.getByText(/Showing 1–25 of 26/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/portal/telloya/enquiries?offset=25")
    expect(screen.getAllByText("Resolved").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Capture incomplete").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Resolved caller 1").length).toBeGreaterThan(0)
  })

  it("keeps AI capture and customer follow-up independent, including a missing review status", () => {
    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    expect(enquiry).toBeTruthy()
    const { rerender } = render(
      <TelloyaEnquiryDetailView
        enquiry={{ ...enquiry!, incomplete: true, captureComplete: false, reviewStatus: "resolved", followUpRequested: null }}
      />,
    )
    expect(screen.getByText("Capture incomplete")).toBeTruthy()
    expect(screen.getAllByText("Resolved").length).toBeGreaterThan(0)
    expect(screen.queryByText("Requested", { exact: true })).toBeNull()
    expect(screen.queryByText("Follow-up needed")).toBeNull()

    rerender(
      <TelloyaEnquiryDetailView
        enquiry={{ ...enquiry!, incomplete: false, reviewStatus: null, followUpRequested: null }}
      />,
    )
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThan(0)
    expect(screen.getByText("Follow-up status is not available for this enquiry yet.")).toBeTruthy()
    expect(screen.queryByText("Requested", { exact: true })).toBeNull()
    expect(screen.queryByText("Resolved")).toBeNull()
  })

  it("resets follow-up state when the enquiry selector changes", () => {
    const first = telloyaEnquiryDetailFixture("enq-1001")
    const second = telloyaEnquiryDetailFixture("enq-1002")
    expect(first && second).toBeTruthy()
    const { rerender } = render(
      <TelloyaEnquiryDetailView enquiry={{ ...first!, reviewStatus: "reviewed", reviewNote: "First note." }} />,
    )
    expect(screen.getAllByText("Reviewed").length).toBeGreaterThan(0)
    expect(screen.getByLabelText("Follow-up note, optional")).toHaveValue("First note.")
    rerender(<TelloyaEnquiryDetailView enquiry={second!} />)
    expect(screen.getAllByText("Not reviewed").length).toBeGreaterThan(0)
    expect(screen.queryByText("Reviewed")).toBeNull()
    expect(screen.getByLabelText("Follow-up note, optional")).toHaveValue("")
  })

  it("lets a refreshed resolved projection supersede previous local review state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
    }))
    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    const { rerender } = render(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked reviewed. This does not book a visit."))
    expect(screen.getAllByText("Reviewed").length).toBeGreaterThan(0)
    rerender(<TelloyaEnquiryDetailView enquiry={{ ...enquiry!, reviewStatus: "resolved", reviewNote: "Done." }} />)
    expect(screen.getAllByText("Resolved").length).toBeGreaterThan(0)
    expect(screen.queryByText("You marked this enquiry reviewed. Mark it resolved when the follow-up is finished.")).toBeNull()
    expect(screen.getByLabelText("Follow-up note, optional")).toHaveValue("Done.")
  })

  it("keeps a successful local review when the parent re-renders the same enquiry", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
    }))
    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    const { rerender } = render(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked reviewed. This does not book a visit."))
    rerender(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    expect(screen.getAllByText("Reviewed").length).toBeGreaterThan(0)
    expect(screen.queryByText("Not reviewed")).toBeNull()
  })

  it("does not discard a typed draft during an ordinary in-flight re-render", async () => {
    let release: (value: { ok: boolean; status: number; json: () => Promise<{ message: string; reviewStatus: string }> }) => void = () => {}
    vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => { release = resolve })))
    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    const { rerender } = render(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    fireEvent.change(screen.getByLabelText("Follow-up note, optional"), {
      target: { value: "Keep this typed draft." },
    })
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    expect(screen.getByRole("button", { name: "Saving reviewed…" })).toBeTruthy()
    rerender(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    expect(screen.getByLabelText("Follow-up note, optional")).toHaveValue("Keep this typed draft.")
    release({
      ok: true,
      status: 200,
      json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
    })
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked reviewed. This does not book a visit."))
  })

  it("updates the heading badge and Caller request follow-up as soon as Mark reviewed succeeds", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
    }))
    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    expect(enquiry?.reviewStatus).toBe("new")
    render(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    expect(screen.getAllByText("Not reviewed").length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Marked reviewed. This does not book a visit."))
    expect(screen.queryByText("Not reviewed")).toBeNull()
    expect(screen.getAllByText("Reviewed").length).toBeGreaterThan(1)
    expect(screen.getByText("You marked this enquiry reviewed. Mark it resolved when the follow-up is finished.")).toBeTruthy()
  })

  it("ignores a late review save after the enquiry selector changes", async () => {
    let release: (value: { ok: boolean; status: number; json: () => Promise<{ message: string; reviewStatus: string }> }) => void = () => {}
    vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => { release = resolve })))
    const first = telloyaEnquiryDetailFixture("enq-1001")
    const second = telloyaEnquiryDetailFixture("enq-1002")
    expect(first && second).toBeTruthy()
    const { rerender } = render(<TelloyaEnquiryDetailView enquiry={first!} />)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    expect(screen.getByRole("button", { name: "Saving reviewed…" })).toBeTruthy()
    rerender(<TelloyaEnquiryDetailView enquiry={second!} />)
    expect(screen.getByRole("heading", { name: "Emergency leak" })).toBeTruthy()
    await act(async () => {
      release({
        ok: true,
        status: 200,
        json: async () => ({ message: "Marked reviewed. This does not book a visit.", reviewStatus: "reviewed" }),
      })
    })
    expect(screen.getAllByText("Not reviewed").length).toBeGreaterThan(0)
    expect(screen.queryByText("Reviewed")).toBeNull()
    expect(screen.getByRole("heading", { name: "Emergency leak" })).toBeTruthy()
  })

  it("keeps Not reviewed on the heading and definition when Mark reviewed is denied", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ message: "This enquiry is not available for your account." }),
    }))
    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    render(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }))
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("This enquiry is not available for your account."))
    expect(screen.getAllByText("Not reviewed").length).toBeGreaterThan(0)
    expect(screen.queryByText("Reviewed")).toBeNull()
  })
})
