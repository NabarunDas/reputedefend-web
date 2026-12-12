/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react"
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
    expect(screen.getByText(/\+441632960441/)).toBeTruthy()
    expect(screen.getByRole("button", { name: "I've configured call forwarding" })).toBeTruthy()
  })
})
