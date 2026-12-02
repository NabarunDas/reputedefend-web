// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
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

afterEach(() => cleanup())

describe("Telloya workspace views", () => {
  it("renders overview metrics and shared service links from chrome nav", () => {
    render(
      <>
        <TelloyaNav />
        <TelloyaOverviewView data={telloyaOverviewFixture("active")} />
      </>,
    )
    expect(screen.getByRole("heading", { name: "ABC Plumbing" })).toBeTruthy()
    expect(screen.getByText("3 calls this period")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/portal/payments")
    expect(screen.getByRole("navigation", { name: "Telloya workspace" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "View enquiries" })).toHaveAttribute("href", "/portal/telloya/enquiries")
  })

  it("renders call, enquiry, usage and settings surfaces without inventing provider fields", () => {
    const calls = telloyaCallsFixture("active")
    const enquiries = telloyaEnquiriesFixture("active")
    const { rerender } = render(
      <TelloyaCallsView
        page={{ items: calls, total: calls.length, limit: 25, offset: 0, hasMore: false }}
        locations={telloyaOverviewFixture("active").locations}
        selected="loc-workshop"
      />,
    )
    expect(screen.getByRole("heading", { name: "Call history" })).toBeTruthy()
    expect(screen.getAllByText("Incomplete capture").length).toBeGreaterThan(0)
    expect(screen.getByText(/recordings and transcripts are not available/i)).toBeTruthy()

    rerender(
      <TelloyaEnquiriesView
        page={{ items: enquiries, total: enquiries.length, limit: 25, offset: 0, hasMore: false }}
        locations={telloyaOverviewFixture("active").locations}
        selected="loc-workshop"
      />,
    )
    expect(screen.getByRole("heading", { name: "Captured enquiries" })).toBeTruthy()

    const enquiry = telloyaEnquiryDetailFixture("enq-1001")
    expect(enquiry).toBeTruthy()
    rerender(<TelloyaEnquiryDetailView enquiry={enquiry!} />)
    expect(screen.getByText("Boiler service")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Call back" })).toHaveAttribute("href", "tel:+447700900123")
    expect(screen.getByRole("link", { name: "All enquiries" })).toHaveAttribute("href", "/portal/telloya/enquiries")

    rerender(<TelloyaUsageViewPanel data={telloyaUsageFixture("active")} />)
    expect(screen.getByText("94")).toBeTruthy()
    expect(document.body.innerHTML).not.toMatch(/provider_call_ref|recording|transcript/i)
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "22")

    rerender(<TelloyaSettingsViewPanel data={telloyaSettingsFixture("active")} />)
    expect(screen.getByRole("heading", { name: "Supported capture capabilities" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Billing and receipts" })).toHaveAttribute("href", "/portal/payments")
  })

  it("shows the closed state without fake live controls", () => {
    render(<TelloyaClosed />)
    expect(screen.getByRole("heading", { name: /not available yet/i })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /cancel|upgrade/i })).toBeNull()
  })
})
