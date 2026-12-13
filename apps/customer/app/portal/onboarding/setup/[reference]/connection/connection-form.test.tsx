/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@testing-library/jest-dom/vitest"
import { ConnectionForm } from "./connection-form"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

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
    expect(screen.getAllByRole("link", { name: "Contact Telloya support" })[0]).toHaveAttribute("href", "/portal/messages?product=telloya")
    expect(screen.queryByRole("link", { name: /enquire/i })).toBeNull()
    expect(screen.queryByText("+441632960441")).toBeNull()
    expect(screen.getByText(/Do not change your telephone settings/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "I've configured call forwarding" })).toBeNull()
    expect(screen.getByRole("heading", { name: "This connection needs help from Telloya." })).toBeTruthy()
    expect(screen.getByText("Ask Telloya for help")).toBeTruthy()
  })

  it("lets a shared guide be confirmed without showing the answering number", () => {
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
    expect(screen.getByRole("heading", { name: "Review your provider guide." })).toBeTruthy()
    expect(screen.getByText("Confirm your provider supports forwarding and you know how to restore settings")).toBeTruthy()
    expect(screen.getByText("Waiting for Telloya to arrange connection test")).toBeTruthy()
    expect(screen.queryByText("Configure call forwarding.")).toBeNull()
    expect(screen.queryByText("You have confirmed the configuration.")).toBeNull()
    expect(screen.queryByText(/\+44/)).toBeNull()
    const confirm = screen.getByRole("button", { name: "Confirm I can restore the original settings" })
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: "I have kept the original settings" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "I know how to restore them" }))
    expect(confirm).toBeEnabled()
    expect(screen.getByRole("link", { name: "Open the Vodafone guide" })).toHaveAttribute("target", "_blank")
    expect(screen.queryByRole("link", { name: /enquire/i })).toBeNull()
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
    expect(screen.getByRole("heading", { name: "Waiting for Telloya to arrange connection test." })).toBeTruthy()
    expect(screen.getByText(/Forwarding is not confirmed/)).toBeTruthy()
    expect(screen.queryByText(/\+44/)).toBeNull()
    expect(screen.queryByRole("button", { name: "I've configured call forwarding" })).toBeNull()
    expect(screen.getByRole("button", { name: "Withdraw this acknowledgement" })).toBeTruthy()
    expect(screen.queryByText("Await Telloya connection verification")).toBeNull()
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
    expect(screen.getByRole("heading", { name: "Configure call forwarding." })).toBeTruthy()
    expect(screen.getByText("Confirm the configuration")).toBeTruthy()
    expect(screen.getByText("Await Telloya connection verification")).toBeTruthy()
    const confirm = screen.getByRole("button", { name: "I've configured call forwarding" })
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
    expect(screen.getAllByText("Awaiting verification").length).toBeGreaterThan(0)
    expect(screen.getByRole("heading", { name: "Await Telloya connection verification." })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "I've configured call forwarding" })).toBeNull()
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
    expect(screen.getByRole("link", { name: "Contact Telloya support" })).toHaveAttribute("href", "/portal/messages?product=telloya")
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
    expect(screen.getByRole("heading", { name: "Waiting for Telloya." })).toBeTruthy()
    expect(screen.queryByText("+441632960441")).toBeNull()
  })
})
