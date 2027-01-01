/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { ConnectionForm } from "./connection-form"

const { markTestSummaryViewed } = vi.hoisted(() => ({
  markTestSummaryViewed: vi.fn(async () => undefined),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))
vi.mock("./mark-summary-viewed", () => ({ markTestSummaryViewed }))

afterEach(cleanup)

describe("Telephone connection help", () => {
  it("keeps a permanent provider guide link and in-portal support", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: "a033a000-0000-4000-8000-000000000044",
          stage: "ready",
          e164: "+441632960441",
          forwardingLabel: "Unanswered calls",
          carrierName: "O2",
          existingNumberMasked: "ending 4410",
          customerConfirmed: false,
          withdrawn: false,
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Need help forwarding your calls?" })).toBeTruthy()
    const guide = screen.getByRole("link", { name: "Open the O2 guide" })
    expect(guide.getAttribute("href")).toMatch(/\/call-forwarding\/o2$/)
    expect(guide).toHaveAttribute("target", "_blank")
    expect(screen.getAllByRole("link", { name: "Contact Telloya support" })[0]).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.getByText(/email Telloya rather than sending another sales enquiry/)).toBeTruthy()
    expect(screen.queryByText(/message Telloya from this portal/)).toBeNull()
    expect(screen.queryByRole("link", { name: /enquire/i })).toBeNull()
    expect(screen.queryByText("+441632960441")).toBeNull()
    expect(screen.getByText(/Do not change your telephone settings/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "I've configured call forwarding" })).toBeNull()
    expect(screen.getByRole("heading", { name: "This connection needs help from Telloya." })).toBeTruthy()
    expect(screen.getByText("Ask Telloya for help")).toBeTruthy()
  })

  it("keeps a shared guide with Telloya and does not ask the customer to forward calls", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: null,
          stage: "ready",
          e164: null,
          forwardingLabel: null,
          carrierName: "Vodafone",
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
          guideShared: true,
        }]}
      />,
    )
    expect(screen.getByText("Next step · Telloya")).toBeTruthy()
    expect(screen.queryByText("Next step · Your action")).toBeNull()
    expect(screen.getByRole("heading", { name: "Waiting for Telloya" })).toBeTruthy()
    expect(screen.getByText("Your receptionist is ready. We are preparing your telephone connection. You do not need to change any settings yet.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "I've set up call forwarding" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Confirm I can restore the original settings" })).toBeNull()
    expect(screen.queryByText(/\+44/)).toBeNull()
    expect(screen.getByRole("link", { name: "Open the Vodafone guide" })).toHaveAttribute("target", "_blank")
    expect(screen.getByRole("link", { name: "My provider does not support call forwarding" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.queryByRole("heading", { name: "Need help connecting?" })).toBeNull()
    expect(screen.queryByRole("link", { name: /enquire/i })).toBeNull()
    expect(screen.getByText("Correct the provider or business number")).toBeTruthy()
  })

  it("shows a guide acknowledgement as waiting for a connection test, without a forwarding confirmation", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: null,
          stage: "guide_acknowledged",
          e164: null,
          forwardingLabel: null,
          carrierName: "EE",
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
          guideShared: true,
          guideAcknowledged: true,
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Waiting for Telloya" })).toBeTruthy()
    expect(screen.getByText("Next step · Telloya")).toBeTruthy()
    expect(screen.queryByText("Next step · Your action")).toBeNull()
    expect(screen.queryByText(/\+44/)).toBeNull()
    expect(screen.queryByRole("button", { name: "I've set up call forwarding" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Withdraw this acknowledgement" })).toBeNull()
  })

  it("asks for the original settings before a confirmed provider can confirm configuration", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: "a033a000-0000-4000-8000-000000000044",
          stage: "ready",
          e164: "+441632960441",
          forwardingLabel: "Unanswered calls",
          carrierName: "EE",
          existingNumberMasked: "ending 4410",
          customerConfirmed: false,
          withdrawn: false,
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Set up call forwarding." })).toBeTruthy()
    const confirm = screen.getByRole("button", { name: "I've set up call forwarding" })
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: "I have kept the original settings" }))
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: "I know how to restore them" }))
    expect(confirm).toBeEnabled()
    expect(screen.getByRole("link", { name: "I need help with this" })).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.queryByRole("link", { name: /enquire/i })).toBeNull()
  })

  it("asks the customer to wait for verification after they confirm", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: "a033a000-0000-4000-8000-000000000044",
          stage: "confirmed",
          e164: "+441632960441",
          forwardingLabel: "Unanswered calls",
          carrierName: "EE",
          existingNumberMasked: "ending 4410",
          customerConfirmed: true,
          withdrawn: false,
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Telloya is checking the forwarded call." })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "I've set up call forwarding" })).toBeNull()
  })

  it("shows connection assistance for an unsupported provider and does not offer standard forwarding", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "High Street",
          configurationVersion: 1,
          releaseId: "a033a000-0000-4000-8000-000000000044",
          stage: "ready",
          e164: "+441632960441",
          forwardingLabel: null,
          carrierName: "giffgaff",
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
        }, {
          locationId: "a033a000-0000-4000-8000-000000000025",
          locationName: "Dock",
          configurationVersion: 1,
          releaseId: null,
          stage: "waiting_for_telloya",
          e164: null,
          forwardingLabel: null,
          carrierName: "EE",
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "This connection needs help from Telloya." })).toBeTruthy()
    expect(screen.getAllByRole("link", { name: "Contact Telloya support" })[0]).toHaveAttribute("href", "mailto:contact@profilerelaunch.com")
    expect(screen.getAllByText(/Email Telloya support/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Message Telloya support in this portal/)).toBeNull()
    expect(screen.getAllByText(/does not offer managed telephony/).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "I've configured call forwarding" })).toBeNull()
    expect(screen.getByRole("option", { name: "Dock" })).toBeTruthy()
  })

  it("switches the visible location when more than one is on the subscription", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "High Street",
          configurationVersion: 1,
          releaseId: "a033a000-0000-4000-8000-000000000044",
          stage: "ready",
          e164: "+441632960441",
          forwardingLabel: "Unanswered calls",
          carrierName: "EE",
          existingNumberMasked: "ending 4410",
          customerConfirmed: false,
          withdrawn: false,
        }, {
          locationId: "a033a000-0000-4000-8000-000000000025",
          locationName: "Dock",
          configurationVersion: 1,
          releaseId: null,
          stage: "waiting_for_telloya",
          e164: null,
          forwardingLabel: null,
          carrierName: "EE",
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
        }]}
      />,
    )
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "a033a000-0000-4000-8000-000000000025" } })
    expect(screen.getByRole("heading", { name: "Confirm your business number." })).toBeTruthy()
    expect(screen.queryByText("+441632960441")).toBeNull()
  })

  it("does not show forwarding instructions or a forwarding test for Managed Business Number", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        connectionMethod="managed_business_number"
        managedSetupStatus="verified"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: null,
          stage: "ready",
          e164: "+441632960888",
          forwardingLabel: null,
          carrierName: null,
          existingNumberMasked: "+447*******0123",
          customerConfirmed: false,
          withdrawn: false,
          checkStatus: "verified",
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Your dedicated business number" })).toBeTruthy()
    expect(screen.getByText("+441632960888")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "The connection is verified and awaiting service activation." })).toBeTruthy()
    expect(screen.getByText(/routing tests have passed/)).toBeTruthy()
    expect(screen.queryByText(/not the receptionist conversation-test number/)).toBeNull()
    expect(screen.getByText(/ring the registered mobile first/)).toBeTruthy()
    expect(screen.getByText(/Calls to the original mobile number are not intercepted/)).toBeTruthy()
    expect(screen.queryByText(/Advertise/)).toBeNull()
    expect(screen.queryByText("Connected")).toBeNull()
    expect(screen.queryByText(/is live/i)).toBeNull()
    expect(screen.queryByRole("heading", { name: "Need help forwarding your calls?" })).toBeNull()
    expect(screen.queryByRole("button", { name: /call forwarding/i })).toBeNull()
    expect(screen.queryByText(/Do not change your telephone settings/)).toBeNull()
  })

  it("shows a Managed Business Number waiting state when no number has been assigned", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Willowbrook Plumbing"
        connectionMethod="managed_business_number"
        managedSetupStatus="pending"
        locations={[]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Your dedicated business number" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Telloya is preparing your number." })).toBeTruthy()
    expect(screen.getByText(/not the receptionist conversation-test number/)).toBeTruthy()
    expect(screen.getByText(/You do not need to configure call forwarding/)).toBeTruthy()
    expect(screen.getByText(/Do not advertise or use a number until Telloya activates the service/)).toBeTruthy()
    expect(screen.getByText(/Calls to the original mobile number are not intercepted/)).toBeTruthy()
    expect(screen.getAllByText("Awaiting Telloya number assignment.").length).toBeGreaterThan(0)
    expect(screen.queryByText(/Advertise this number/)).toBeNull()
    expect(screen.queryByRole("heading", { name: "Need help forwarding your calls?" })).toBeNull()
    expect(screen.queryByRole("button", { name: /call forwarding/i })).toBeNull()
  })

  it("explains assigned, verifying and failed Managed Business Number states without forwarding", () => {
    const { rerender } = render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Willowbrook Plumbing"
        connectionMethod="managed_business_number"
        managedSetupStatus="pending"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "Willowbrook Plumbing",
          configurationVersion: 1,
          releaseId: null,
          stage: "ready",
          e164: "+441632960701",
          forwardingLabel: null,
          carrierName: null,
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Telloya is configuring your number." })).toBeTruthy()
    expect(screen.queryByText(/Advertise/)).toBeNull()
    rerender(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Willowbrook Plumbing"
        connectionMethod="managed_business_number"
        managedSetupStatus="configured"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "Willowbrook Plumbing",
          configurationVersion: 1,
          releaseId: null,
          stage: "ready",
          e164: "+441632960701",
          forwardingLabel: null,
          carrierName: null,
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
          checkStatus: "pending",
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Telloya is checking your connection." })).toBeTruthy()
    expect(screen.getByText(/Routing tests are still outstanding/)).toBeTruthy()
    expect(screen.queryByText(/Advertise/)).toBeNull()
    expect(screen.queryByText(/awaiting service activation/)).toBeNull()
    rerender(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Willowbrook Plumbing"
        connectionMethod="managed_business_number"
        managedSetupStatus="pending"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "Willowbrook Plumbing",
          configurationVersion: 1,
          releaseId: null,
          stage: "failed",
          e164: "+441632960701",
          forwardingLabel: null,
          carrierName: null,
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
          checkStatus: "failed",
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Telloya is resolving the connection issue." })).toBeTruthy()
    expect(screen.queryByText(/Advertise/)).toBeNull()
    expect(screen.queryByText(/awaiting service activation/)).toBeNull()
    expect(screen.queryByText(/is live/i)).toBeNull()
    expect(screen.queryByRole("button", { name: /call forwarding/i })).toBeNull()
  })

  it("shows the labelled controlled-test summary for a managed business number and records the view", () => {
    markTestSummaryViewed.mockClear()
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Oakfield Garage"
        connectionMethod="managed_business_number"
        managedSetupStatus="verified"
        recordView
        summaries={[{
          summaryId: "30495e68-c10f-4fe6-af38-1aa991f94a3e",
          locationId: "a033a000-0000-4000-8000-000000000024",
          createdAt: "2026-12-24T12:01:37.000Z",
          summary: "Caller booked an MOT.",
          label: "controlled_test",
        }]}
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "Oakfield Garage",
          configurationVersion: 1,
          releaseId: null,
          stage: "ready",
          e164: "+441632960987",
          forwardingLabel: null,
          carrierName: null,
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
          checkStatus: "verified",
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Controlled test summary" })).toBeTruthy()
    expect(screen.getByText("Caller booked an MOT.")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Need help forwarding your calls?" })).toBeNull()
    return waitFor(() => expect(markTestSummaryViewed).toHaveBeenCalledWith(
      "VC-26-W6WUPJ",
      "a033a000-0000-4000-8000-000000000024",
      "30495e68-c10f-4fe6-af38-1aa991f94a3e",
    ))
  })

  it("lets each managed-number location show its own controlled-test summary", async () => {
    markTestSummaryViewed.mockClear()
    const first = "a033a000-0000-4000-8000-000000000024"
    const second = "a033a000-0000-4000-8000-000000000025"
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Oakfield Garage"
        connectionMethod="managed_business_number"
        managedSetupStatus="verified"
        recordView
        summaries={[
          {
            summaryId: "30495e68-c10f-4fe6-af38-1aa991f94a3e",
            locationId: first,
            createdAt: "2026-12-24T12:01:37.000Z",
            summary: "High Street MOT booking.",
            label: "controlled_test",
          },
          {
            summaryId: "40495e68-c10f-4fe6-af38-1aa991f94a3e",
            locationId: second,
            createdAt: "2026-12-24T12:08:00.000Z",
            summary: "Second Street service booking.",
            label: "controlled_test",
          },
        ]}
        locations={[
          {
            locationId: first,
            locationName: "High Street",
            configurationVersion: 1,
            releaseId: null,
            stage: "ready",
            e164: "+441632960987",
            forwardingLabel: null,
            carrierName: null,
            existingNumberMasked: null,
            customerConfirmed: false,
            withdrawn: false,
            checkStatus: "verified",
          },
          {
            locationId: second,
            locationName: "Second Street",
            configurationVersion: 1,
            releaseId: null,
            stage: "ready",
            e164: "+441632960989",
            forwardingLabel: null,
            carrierName: null,
            existingNumberMasked: null,
            customerConfirmed: false,
            withdrawn: false,
            checkStatus: "verified",
          },
        ]}
      />,
    )
    expect(screen.getByText("High Street MOT booking.")).toBeTruthy()
    expect(screen.queryByText("Second Street service booking.")).toBeNull()
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: second } })
    expect(screen.getByText("Second Street service booking.")).toBeTruthy()
    expect(screen.queryByText("High Street MOT booking.")).toBeNull()
    await waitFor(() => expect(markTestSummaryViewed).toHaveBeenCalledWith(
      "VC-26-W6WUPJ",
      second,
      "40495e68-c10f-4fe6-af38-1aa991f94a3e",
    ))
  })

  it("does not record a managed-number summary view when none is displayed", async () => {
    markTestSummaryViewed.mockClear()
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Oakfield Garage"
        connectionMethod="managed_business_number"
        managedSetupStatus="verified"
        recordView
        summaries={[]}
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "Oakfield Garage",
          configurationVersion: 1,
          releaseId: null,
          stage: "ready",
          e164: "+441632960987",
          forwardingLabel: null,
          carrierName: null,
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
          checkStatus: "verified",
        }]}
      />,
    )
    expect(screen.queryByRole("heading", { name: "Controlled test summary" })).toBeNull()
    await waitFor(() => expect(markTestSummaryViewed).not.toHaveBeenCalled())
  })

  it("shows live Managed Business Number wording only when activation evidence exists", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="Willowbrook Plumbing"
        connectionMethod="managed_business_number"
        managedSetupStatus="live"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "Willowbrook Plumbing",
          configurationVersion: 1,
          releaseId: null,
          stage: "ready",
          e164: "+441632960701",
          forwardingLabel: null,
          carrierName: null,
          existingNumberMasked: null,
          customerConfirmed: false,
          withdrawn: false,
          checkStatus: "verified",
        }]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Your managed business number is live." })).toBeTruthy()
    expect(screen.getAllByText(/ring the registered mobile first/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Do not advertise/)).toBeNull()
    expect(screen.queryByText(/awaiting service activation/)).toBeNull()
  })

  it("does not guess call forwarding when the connection method is unknown", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        connectionMethod="unknown"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: "a033a000-0000-4000-8000-000000000044",
          stage: "ready",
          e164: "+441632960441",
          forwardingLabel: "Unanswered calls",
          carrierName: "EE",
          existingNumberMasked: "ending 4410",
          customerConfirmed: false,
          withdrawn: false,
        }]}
      />,
    )
    expect(screen.getByText(/Telloya will confirm the telephone connection next/)).toBeTruthy()
    expect(screen.queryByText(/Advertise/)).toBeNull()
    expect(screen.queryByRole("heading", { name: "Need help forwarding your calls?" })).toBeNull()
    expect(screen.queryByRole("button", { name: /call forwarding/i })).toBeNull()
    expect(screen.queryByText("+441632960441")).toBeNull()
  })

  it("shows a waiting state for standard forwarding when no location is ready yet", () => {
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[]}
      />,
    )
    expect(screen.getByRole("heading", { name: "Connect your business phone" })).toBeTruthy()
    expect(screen.getByText(/Telloya is preparing this telephone connection/)).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Need help forwarding your calls?" })).toBeNull()
  })

  it("marks confirmation busy while the save is in flight", async () => {
    let release: (value: { ok: boolean; status: number; json: () => Promise<{ message: string }> }) => void = () => {}
    vi.stubGlobal("fetch", vi.fn(() => new Promise(resolve => { release = resolve })))
    render(
      <ConnectionForm
        reference="VC-26-W6WUPJ"
        businessName="ABC Plumbing"
        locations={[{
          locationId: "a033a000-0000-4000-8000-000000000024",
          locationName: "ABC Plumbing",
          configurationVersion: 1,
          releaseId: "a033a000-0000-4000-8000-000000000044",
          stage: "ready",
          e164: "+441632960441",
          forwardingLabel: "Unanswered calls",
          carrierName: "EE",
          existingNumberMasked: "ending 4410",
          customerConfirmed: false,
          withdrawn: false,
        }]}
      />,
    )
    fireEvent.click(screen.getByRole("checkbox", { name: "I have kept the original settings" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "I know how to restore them" }))
    fireEvent.click(screen.getByRole("button", { name: "I've set up call forwarding" }))
    expect(screen.getByRole("button", { name: "Saving confirmation…" })).toHaveAttribute("aria-busy", "true")
    release({ ok: true, status: 200, json: async () => ({ message: "Saved." }) })
    await waitFor(() => expect(screen.getByRole("button", { name: "I've set up call forwarding" }).getAttribute("aria-busy")).toBeNull())
    vi.unstubAllGlobals()
  })
})
